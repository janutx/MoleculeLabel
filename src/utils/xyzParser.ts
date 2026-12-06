import type {
  AtomRecord,
  CommentMetadataToken,
  LatticeVectors,
  ParsedXYZComment,
  PropertySchemaEntry,
  PropertyValueType,
  Vec3Tuple,
  XYZDataset,
} from '../types/molecule';

export class XYZParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XYZParseError';
  }
}

/**
 * Deterministic FNV-1a 64-bit style hex fingerprint over atom count, elements, coordinates, and lattice.
 * Independent of molecule IDs so progress files from the same geometry always match.
 */
export function computeDatasetFingerprint(
  atomCount: number,
  atoms: Pick<AtomRecord, 'element' | 'x' | 'y' | 'z'>[],
  lattice: LatticeVectors | null,
): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const mix = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
  };

  mix(`N=${atomCount};`);
  if (lattice) {
    mix(
      `L=${lattice.a.join(',')},${lattice.b.join(',')},${lattice.c.join(',')};`,
    );
  }
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i];
    mix(`${i + 1}:${a.element}:${a.x.toFixed(6)},${a.y.toFixed(6)},${a.z.toFixed(6)};`);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Tokenizes an extended XYZ comment line into key=value raw tokens, preserving quoted values.
 */
export function tokenizeCommentLine(commentLine: string): CommentMetadataToken[] {
  const tokens: CommentMetadataToken[] = [];
  const src = commentLine.trim();
  let i = 0;

  while (i < src.length) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (i >= src.length) break;

    const start = i;
    while (i < src.length && !/\s/.test(src[i]) && src[i] !== '=') {
      i++;
    }

    if (i < src.length && src[i] === '=') {
      const key = src.slice(start, i);
      i++; // consume '='
      if (i < src.length && (src[i] === '"' || src[i] === "'")) {
        const quote = src[i];
        i++;
        while (i < src.length && src[i] !== quote) {
          i++;
        }
        if (i < src.length && src[i] === quote) {
          i++;
        }
      } else {
        while (i < src.length && !/\s/.test(src[i])) {
          i++;
        }
      }
      tokens.push({ key, rawToken: src.slice(start, i) });
    } else {
      // Standalone word in plain XYZ comment
      const rawToken = src.slice(start, i);
      tokens.push({ key: '', rawToken });
    }
  }

  return tokens;
}

function unquoteValue(rawToken: string): string {
  const eqIdx = rawToken.indexOf('=');
  if (eqIdx === -1) return rawToken;
  let val = rawToken.slice(eqIdx + 1).trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1);
  }
  return val;
}

export function parseLatticeString(latticeText: string): LatticeVectors {
  const nums = latticeText
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(Number);
  if (nums.length !== 9 || nums.some((n) => !Number.isFinite(n))) {
    throw new XYZParseError(
      `Invalid Lattice specification: expected 9 finite numbers (ax ay az bx by bz cx cy cz), got "${latticeText}".`,
    );
  }
  const a: Vec3Tuple = [nums[0], nums[1], nums[2]];
  const b: Vec3Tuple = [nums[3], nums[4], nums[5]];
  const c: Vec3Tuple = [nums[6], nums[7], nums[8]];

  // Check non-degenerate cell volume
  const vol =
    a[0] * (b[1] * c[2] - b[2] * c[1]) -
    a[1] * (b[0] * c[2] - b[2] * c[0]) +
    a[2] * (b[0] * c[1] - b[1] * c[0]);
  if (Math.abs(vol) < 1e-8) {
    throw new XYZParseError(
      'Invalid Lattice: the three lattice vectors are coplanar or zero-length (zero cell volume).',
    );
  }

  return { a, b, c };
}

export function formatLatticeToken(lattice: LatticeVectors): string {
  const vals = [...lattice.a, ...lattice.b, ...lattice.c];
  return `Lattice="${vals.join(' ')}"`;
}

export function parsePropertiesSchema(propString: string): PropertySchemaEntry[] {
  const parts = propString.split(':').filter((p) => p.length > 0);
  if (parts.length === 0 || parts.length % 3 !== 0) {
    throw new XYZParseError(
      `Malformed Properties header "${propString}". Expected colon-separated triplets name:type:count (e.g. species:S:1:pos:R:3).`,
    );
  }

  const entries: PropertySchemaEntry[] = [];
  const validTypes = new Set<PropertyValueType>(['S', 'R', 'I', 'L']);

  for (let i = 0; i < parts.length; i += 3) {
    const name = parts[i];
    const type = parts[i + 1] as PropertyValueType;
    const count = Number(parts[i + 2]);
    if (!validTypes.has(type)) {
      throw new XYZParseError(
        `Unsupported property type "${parts[i + 1]}" for "${name}" in Properties header. Expected S, R, I, or L.`,
      );
    }
    if (!Number.isInteger(count) || count <= 0) {
      throw new XYZParseError(
        `Invalid column count "${parts[i + 2]}" for property "${name}". Must be a positive integer.`,
      );
    }
    entries.push({ name, type, count });
  }

  return entries;
}

export function parseCommentLine(commentLine: string): ParsedXYZComment {
  const tokens = tokenizeCommentLine(commentLine);
  let lattice: LatticeVectors | null = null;
  let latticeRaw: string | null = null;
  let properties: PropertySchemaEntry[] = [
    { name: 'species', type: 'S', count: 1 },
    { name: 'pos', type: 'R', count: 3 },
  ];
  let hasExplicitProperties = false;

  for (const tok of tokens) {
    const keyLower = tok.key.toLowerCase();
    if (keyLower === 'lattice') {
      latticeRaw = unquoteValue(tok.rawToken);
      lattice = parseLatticeString(latticeRaw);
    } else if (keyLower === 'properties') {
      const propVal = unquoteValue(tok.rawToken);
      properties = parsePropertiesSchema(propVal);
      hasExplicitProperties = true;
    }
  }

  return {
    rawComment: commentLine,
    lattice,
    latticeRaw,
    properties,
    hasExplicitProperties,
    metadataTokens: tokens,
  };
}

export function parseXYZFile(content: string, fileName: string): XYZDataset {
  if (!content || !content.trim()) {
    throw new XYZParseError('The selected XYZ file is empty.');
  }

  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');

  // Trim only trailing blank lines
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }

  if (lines.length < 2) {
    throw new XYZParseError(
      'Malformed XYZ file: expected at least an atom count line and a comment line.',
    );
  }

  const atomCountRaw = lines[0].trim();
  if (!/^\d+$/.test(atomCountRaw)) {
    throw new XYZParseError(
      `Invalid atom count on line 1: "${lines[0]}". Expected a positive integer.`,
    );
  }
  const atomCount = Number.parseInt(atomCountRaw, 10);
  if (atomCount <= 0) {
    throw new XYZParseError(`Atom count must be at least 1, got ${atomCount}.`);
  }

  // Check multi-frame or truncated files
  const expectedMinLines = atomCount + 2;
  if (lines.length < expectedMinLines) {
    throw new XYZParseError(
      `Truncated XYZ file: header declares ${atomCount} atoms (requires ${expectedMinLines} lines), but file only has ${lines.length} non-empty lines.`,
    );
  }
  if (lines.length > expectedMinLines) {
    // Check whether extra lines are another frame or trailing garbage
    const extraNonEmpty = lines.slice(expectedMinLines).filter((l) => l.trim() !== '');
    if (extraNonEmpty.length > 0) {
      throw new XYZParseError(
        `Multi-frame XYZ files are not supported in this version (${lines.length} lines found for ${atomCount}-atom frame 1). Please split the trajectory into single-frame XYZ files so no frames are discarded.`,
      );
    }
  }

  const commentLine = lines[1];
  const commentMeta = parseCommentLine(commentLine);

  // Compute column offsets from Properties schema
  let offset = 0;
  let speciesIdx = -1;
  let posIdx = -1;
  let forcesIdx = -1;
  let idRange: { start: number; count: number } | null = null;
  let molRange: { start: number; count: number } | null = null;

  for (const prop of commentMeta.properties) {
    const nameLower = prop.name.toLowerCase();
    if (nameLower === 'species' || nameLower === 'element' || nameLower === 'atom') {
      speciesIdx = offset;
    } else if (nameLower === 'pos' || nameLower === 'positions') {
      if (prop.count !== 3) {
        throw new XYZParseError(`Property "${prop.name}" must have 3 columns, got ${prop.count}.`);
      }
      posIdx = offset;
    } else if (nameLower === 'forces_dft' || nameLower === 'forces' || nameLower === 'force') {
      if (prop.count === 3) {
        forcesIdx = offset;
      }
    } else if (nameLower === 'id' || nameLower === 'atom_id') {
      if (prop.count !== 1) {
        throw new XYZParseError(`Property "${prop.name}" must have 1 column, got ${prop.count}.`);
      }
      idRange = { start: offset, count: prop.count };
    } else if (nameLower === 'mol' || nameLower === 'mol_id' || nameLower === 'molecule_id') {
      if (prop.count !== 1) {
        throw new XYZParseError(`Property "${prop.name}" must have 1 column, got ${prop.count}.`);
      }
      molRange = { start: offset, count: prop.count };
    }
    offset += prop.count;
  }

  if (speciesIdx === -1 || posIdx === -1) {
    throw new XYZParseError(
      'Properties schema must include both "species" (or element) and "pos" (3 coordinates).',
    );
  }

  const minExpectedColumns = offset;
  const atoms: AtomRecord[] = [];
  let idsMatchRowOrder = idRange !== null;
  const notices: string[] = [];

  for (let i = 0; i < atomCount; i++) {
    const lineNum = i + 3;
    const rawLine = lines[i + 2].trim();
    if (!rawLine) {
      throw new XYZParseError(`Blank atom row at line ${lineNum} (expected ${atomCount} atoms).`);
    }
    const tokens = rawLine.split(/\s+/);

    if (commentMeta.hasExplicitProperties) {
      if (tokens.length < minExpectedColumns) {
        throw new XYZParseError(
          `Line ${lineNum} has ${tokens.length} columns, but Properties schema requires ${minExpectedColumns}.`,
        );
      }
    } else if (tokens.length < 4) {
      throw new XYZParseError(
        `Line ${lineNum} has only ${tokens.length} columns; expected at least element, x, y, z.`,
      );
    }

    const element = tokens[speciesIdx];
    const x = Number(tokens[posIdx]);
    const y = Number(tokens[posIdx + 1]);
    const z = Number(tokens[posIdx + 2]);

    if (!element || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      throw new XYZParseError(
        `Invalid element or coordinates on line ${lineNum}: "${rawLine}".`,
      );
    }

    let fx: number | undefined;
    let fy: number | undefined;
    let fz: number | undefined;
    if (forcesIdx !== -1 && tokens.length >= forcesIdx + 3) {
      fx = Number(tokens[forcesIdx]);
      fy = Number(tokens[forcesIdx + 1]);
      fz = Number(tokens[forcesIdx + 2]);
      if (!Number.isFinite(fx) || !Number.isFinite(fy) || !Number.isFinite(fz)) {
        throw new XYZParseError(`Invalid force values on line ${lineNum}: "${rawLine}".`);
      }
    }

    const expectedId = i + 1;
    if (idRange !== null) {
      const parsedId = Number(tokens[idRange.start]);
      if (!Number.isInteger(parsedId) || parsedId !== expectedId) {
        idsMatchRowOrder = false;
      }
    }

    let mol = 0;
    if (molRange !== null) {
      const molStr = tokens[molRange.start];
      const parsedMol = Number(molStr);
      if (!Number.isInteger(parsedMol) || parsedMol < 0) {
        throw new XYZParseError(
          `Invalid molecule ID "${molStr}" on line ${lineNum}. Molecule IDs must be non-negative integers.`,
        );
      }
      mol = parsedMol;
    }

    atoms.push({
      id: expectedId,
      element,
      x,
      y,
      z,
      fx,
      fy,
      fz,
      rawTokens: tokens,
      mol,
    });
  }

  // If plain XYZ had extra unlabelled columns beyond 4, preserve them as generic extra columns in Properties during export
  if (!commentMeta.hasExplicitProperties && atoms[0].rawTokens.length > 4) {
    const extraCount = atoms[0].rawTokens.length - 4;
    if (extraCount === 3) {
      // Common plain-XYZ forces format
      commentMeta.properties.push({ name: 'extra', type: 'R', count: 3 });
    } else {
      commentMeta.properties.push({ name: 'extra', type: 'S', count: extraCount });
    }
  }

  if (idRange !== null && !idsMatchRowOrder) {
    notices.push(
      'Existing atom IDs did not match strict sequential 1..N row order. Sequential IDs (1..N) were regenerated automatically.',
    );
  }

  const fingerprint = computeDatasetFingerprint(atomCount, atoms, commentMeta.lattice);

  return {
    id: `${fingerprint}-${Date.now().toString(36)}`,
    fingerprint,
    fileName,
    atomCount,
    atoms,
    commentMeta,
    hasForces: forcesIdx !== -1,
    notices,
    originalIdRange: idRange,
    originalMolRange: molRange,
  };
}

/**
 * Exports the dataset as a valid Extended XYZ string.
 * Preserves original atom order, element symbols, exact numeric coordinate/force/extra tokens,
 * lattice vectors, and comment-line metadata. Appends id:I:1:mol:I:1 at the end without duplication.
 */
export function exportLabelledXYZ(
  dataset: XYZDataset,
  overrideLattice?: LatticeVectors | null,
): string {
  const lines: string[] = [];
  lines.push(String(dataset.atomCount));

  // Build Properties schema without duplicate id or mol, placing id and mol at the end
  const baseProps = dataset.commentMeta.properties.filter((p) => {
    const lower = p.name.toLowerCase();
    return lower !== 'id' && lower !== 'atom_id' && lower !== 'mol' && lower !== 'mol_id' && lower !== 'molecule_id';
  });

  const exportProps: PropertySchemaEntry[] = [
    ...baseProps,
    { name: 'id', type: 'I', count: 1 },
    { name: 'mol', type: 'I', count: 1 },
  ];

  const propertiesString = `Properties=${exportProps
    .map((p) => `${p.name}:${p.type}:${p.count}`)
    .join(':')}`;

  const activeLattice = overrideLattice !== undefined ? overrideLattice : dataset.commentMeta.lattice;

  // Rebuild comment tokens preserving order and existing metadata
  const outTokens: string[] = [];
  let wroteLattice = false;
  let wroteProperties = false;

  for (const tok of dataset.commentMeta.metadataTokens) {
    const lower = tok.key.toLowerCase();
    if (lower === 'lattice') {
      if (activeLattice) {
        outTokens.push(formatLatticeToken(activeLattice));
        wroteLattice = true;
      }
    } else if (lower === 'properties') {
      outTokens.push(propertiesString);
      wroteProperties = true;
    } else if (tok.rawToken) {
      outTokens.push(tok.rawToken);
    }
  }

  if (activeLattice && !wroteLattice) {
    outTokens.unshift(formatLatticeToken(activeLattice));
  }
  if (!wroteProperties) {
    // Insert right after Lattice if present, else at beginning
    const latIdx = outTokens.findIndex((t) => t.toLowerCase().startsWith('lattice='));
    if (latIdx !== -1) {
      outTokens.splice(latIdx + 1, 0, propertiesString);
    } else {
      outTokens.unshift(propertiesString);
    }
  }

  lines.push(outTokens.join(' '));

  // Precompute ranges to strip from original rawTokens (if input already had id or mol)
  const rangesToRemove: { start: number; count: number }[] = [];
  if (dataset.originalIdRange) rangesToRemove.push(dataset.originalIdRange);
  if (dataset.originalMolRange) rangesToRemove.push(dataset.originalMolRange);
  rangesToRemove.sort((a, b) => b.start - a.start); // remove from right to left to keep indices stable

  for (let i = 0; i < dataset.atoms.length; i++) {
    const atom = dataset.atoms[i];
    const rowTokens = [...atom.rawTokens];
    for (const r of rangesToRemove) {
      if (r.start >= 0 && r.start + r.count <= rowTokens.length) {
        rowTokens.splice(r.start, r.count);
      }
    }
    // Always export sequential 1..N atom ID and integer molecule ID
    rowTokens.push(String(i + 1), String(atom.mol));
    lines.push(rowTokens.join(' '));
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Parses manual atom ID input like "1, 2, 5-8, 73" into sorted unique valid atom IDs.
 */
export function parseAtomIdListInput(input: string, maxId: number): number[] {
  const result = new Set<number>();
  const parts = input.split(/[\s,;]+/).filter(Boolean);
  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1], 10);
      const end = Number.parseInt(rangeMatch[2], 10);
      const lo = Math.max(1, Math.min(start, end));
      const hi = Math.min(maxId, Math.max(start, end));
      for (let id = lo; id <= hi; id++) {
        result.add(id);
      }
    } else if (/^\d+$/.test(part)) {
      const id = Number.parseInt(part, 10);
      if (id >= 1 && id <= maxId) {
        result.add(id);
      }
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

export function suggestExportFileName(originalName: string): string {
  const trimmed = originalName.trim() || 'structure.xyz';
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx > 0) {
    const base = trimmed.slice(0, dotIdx);
    const ext = trimmed.slice(dotIdx);
    if (base.endsWith('-labelled')) return trimmed;
    return `${base}-labelled${ext}`;
  }
  return `${trimmed}-labelled.xyz`;
}
