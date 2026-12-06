import type { AtomRecord, MoleculeTemplate } from '../types/molecule';

export interface ParsedFormulaResult {
  formula: string;
  totalAtoms: number;
  elements: Record<string, number>;
}

/**
 * Parses a chemical formula such as "N2H4CO", "CH4N2O", "CO(NH2)2", "C5H14NO", or "Cl"
 * into element counts and total atom count.
 */
export function parseMoleculeFormula(input: string): ParsedFormulaResult {
  const cleaned = input.replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Enter a chemical formula (for example N2H4CO).');
  }

  const stack: Array<Record<string, number>> = [{}];
  let idx = 0;

  while (idx < cleaned.length) {
    const ch = cleaned[idx];
    if (ch === '(') {
      stack.push({});
      idx++;
    } else if (ch === ')') {
      if (stack.length <= 1) {
        throw new Error('Unmatched closing parenthesis in formula.');
      }
      idx++;
      const numMatch = /^\d+/.exec(cleaned.slice(idx));
      const mult = numMatch ? Number.parseInt(numMatch[0], 10) : 1;
      if (numMatch) {
        if (mult <= 0) {
          throw new Error('Group multiplier in formula must be at least 1.');
        }
        idx += numMatch[0].length;
      }
      const popped = stack.pop()!;
      const top = stack[stack.length - 1];
      for (const [el, count] of Object.entries(popped)) {
        top[el] = (top[el] ?? 0) + count * mult;
      }
    } else if (/[A-Z]/.test(ch)) {
      const match = /^([A-Z][a-z]?)(\d*)/.exec(cleaned.slice(idx));
      if (!match) {
        throw new Error(`Invalid token near "${cleaned.slice(idx)}".`);
      }
      const symbol = match[1];
      const countStr = match[2];
      const count = countStr ? Number.parseInt(countStr, 10) : 1;
      if (!Number.isInteger(count) || count <= 0) {
        throw new Error(`Invalid atom count for element "${symbol}".`);
      }
      const top = stack[stack.length - 1];
      top[symbol] = (top[symbol] ?? 0) + count;
      idx += match[0].length;
    } else {
      throw new Error(
        `Unexpected character "${ch}" in formula. Use standard element symbols such as N2H4CO, C5H14NO, or Cl.`,
      );
    }
  }

  if (stack.length !== 1) {
    throw new Error('Unclosed parenthesis in formula.');
  }

  const elements = stack[0];
  const entries = Object.entries(elements);
  if (entries.length === 0) {
    throw new Error('Formula must contain at least one element.');
  }

  const totalAtoms = entries.reduce((sum, [, count]) => sum + count, 0);
  return {
    formula: cleaned,
    totalAtoms,
    elements,
  };
}

export function formatTemplateFormula(elements: Record<string, number>): string {
  const priority = ['C', 'H', 'N', 'O', 'Cl'];
  const keys = Object.keys(elements)
    .filter((k) => (elements[k] ?? 0) > 0)
    .sort((a, b) => {
      const ia = priority.indexOf(a);
      const ib = priority.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  return keys.map((k) => `${k}${elements[k] > 1 ? elements[k] : ''}`).join('');
}

export function normalizeTemplateElements(
  rawElements: Record<string, number>,
): Record<string, number> {
  const normalized: Record<string, number> = {};
  for (const [rawKey, rawVal] of Object.entries(rawElements)) {
    const key = rawKey.trim();
    if (!key) continue;
    if (!Number.isInteger(rawVal) || rawVal < 0) {
      throw new Error(`Count for element "${key}" must be a non-negative integer.`);
    }
    if (rawVal > 0) {
      normalized[key] = (normalized[key] ?? 0) + rawVal;
    }
  }
  return normalized;
}

export function buildMoleculeTemplate(
  totalAtoms: number,
  rawElements: Record<string, number>,
  name?: string,
  id?: string,
): MoleculeTemplate {
  if (!Number.isInteger(totalAtoms) || totalAtoms <= 0) {
    throw new Error('Total number of atoms in the molecule must be a positive integer (≥ 1).');
  }
  const elements = normalizeTemplateElements(rawElements);
  const elementEntries = Object.entries(elements);
  if (elementEntries.length === 0) {
    throw new Error('Specify at least one element count (≥ 1).');
  }
  const elementSum = elementEntries.reduce((sum, [, c]) => sum + c, 0);
  if (elementSum !== totalAtoms) {
    throw new Error(
      `Element counts sum to ${elementSum}, which does not match the specified total atom count (${totalAtoms}).`,
    );
  }

  const trimmedName = (name ?? '').trim();
  const displayName = trimmedName || formatTemplateFormula(elements);
  return {
    id:
      id ??
      `mol_rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: displayName,
    totalAtoms,
    elements,
  };
}

export function areTemplatesEquivalent(
  a: Pick<MoleculeTemplate, 'totalAtoms' | 'elements'>,
  b: Pick<MoleculeTemplate, 'totalAtoms' | 'elements'>,
): boolean {
  if (a.totalAtoms !== b.totalAtoms) return false;
  const keysA = Object.keys(a.elements).filter((k) => a.elements[k] > 0);
  const keysB = Object.keys(b.elements).filter((k) => b.elements[k] > 0);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if ((a.elements[k] ?? 0) !== (b.elements[k] ?? 0)) return false;
  }
  return true;
}

export function countAtomComposition(atoms: Pick<AtomRecord, 'element'>[]): Record<string, number> {
  const comp: Record<string, number> = {};
  for (let i = 0; i < atoms.length; i++) {
    const el = atoms[i].element;
    comp[el] = (comp[el] ?? 0) + 1;
  }
  return comp;
}

export function matchesTemplate(
  atomCount: number,
  composition: Record<string, number>,
  template: MoleculeTemplate,
): boolean {
  if (atomCount !== template.totalAtoms) return false;
  const allKeys = new Set([
    ...Object.keys(composition),
    ...Object.keys(template.elements),
  ]);
  for (const k of allKeys) {
    if ((composition[k] ?? 0) !== (template.elements[k] ?? 0)) {
      return false;
    }
  }
  return true;
}

export function describeTemplateMismatch(
  atomCount: number,
  composition: Record<string, number>,
  template: MoleculeTemplate,
): { diffScore: number; summary: string } {
  let diffScore = Math.abs(atomCount - template.totalAtoms);
  const parts: string[] = [];
  const allElems = new Set([
    ...Object.keys(template.elements),
    ...Object.keys(composition),
  ]);
  for (const el of allElems) {
    const actual = composition[el] ?? 0;
    const expected = template.elements[el] ?? 0;
    if (actual < expected) {
      const missing = expected - actual;
      diffScore += missing;
      parts.push(`missing ${missing} ${el}`);
    } else if (actual > expected) {
      const extra = actual - expected;
      diffScore += extra;
      parts.push(`+${extra} extra ${el}`);
    }
  }
  const countPart = `${atomCount}/${template.totalAtoms} atoms`;
  const summary =
    parts.length > 0 ? `${countPart} (${parts.join(', ')})` : countPart;
  return { diffScore, summary };
}

export interface SelectionRuleCheckResult {
  gated: boolean;
  allowed: boolean;
  matchedTemplate: MoleculeTemplate | null;
  nearestTemplate: MoleculeTemplate | null;
  nearestSummary: string | null;
  reason: string | null;
}

/**
 * Checks whether the current selection matches at least one user-defined required molecule.
 * When `templates` is empty, assignment is unrestricted (`gated: false, allowed: true`).
 */
export function matchSelectionToTemplates(
  selectedAtoms: Pick<AtomRecord, 'element'>[],
  templates: MoleculeTemplate[] | undefined,
): SelectionRuleCheckResult {
  const rules = templates ?? [];
  if (rules.length === 0) {
    return {
      gated: false,
      allowed: true,
      matchedTemplate: null,
      nearestTemplate: null,
      nearestSummary: null,
      reason: null,
    };
  }

  if (selectedAtoms.length === 0) {
    return {
      gated: true,
      allowed: false,
      matchedTemplate: null,
      nearestTemplate: null,
      nearestSummary: null,
      reason: 'Select atoms matching one of the required molecules.',
    };
  }

  const composition = countAtomComposition(selectedAtoms);
  for (const tpl of rules) {
    if (matchesTemplate(selectedAtoms.length, composition, tpl)) {
      return {
        gated: true,
        allowed: true,
        matchedTemplate: tpl,
        nearestTemplate: tpl,
        nearestSummary: null,
        reason: null,
      };
    }
  }

  let bestTpl = rules[0];
  let bestInfo = describeTemplateMismatch(
    selectedAtoms.length,
    composition,
    rules[0],
  );
  for (let i = 1; i < rules.length; i++) {
    const info = describeTemplateMismatch(
      selectedAtoms.length,
      composition,
      rules[i],
    );
    if (info.diffScore < bestInfo.diffScore) {
      bestInfo = info;
      bestTpl = rules[i];
    }
  }

  return {
    gated: true,
    allowed: false,
    matchedTemplate: null,
    nearestTemplate: bestTpl,
    nearestSummary: bestInfo.summary,
    reason: `Selection (${selectedAtoms.length} atoms) does not match any required molecule. Nearest: ${bestTpl.name} — ${bestInfo.summary}.`,
  };
}
