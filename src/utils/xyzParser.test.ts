import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportLabelledXYZ,
  parseAtomIdListInput,
  parseXYZFile,
  suggestExportFileName,
  XYZParseError,
} from './xyzParser';
import { generateSample512UreaXYZ } from './sampleUrea';

test('Test A & F & G: parses 512-atom unlabelled urea, exports with id & mol, and reimports identically', () => {
  const sampleText = generateSample512UreaXYZ();
  const parsed = parseXYZFile(sampleText, 'urea_512.xyz');

  assert.equal(parsed.atomCount, 512);
  assert.equal(parsed.atoms.length, 512);
  assert.equal(parsed.hasForces, true);
  assert.equal(parsed.notices.length, 0);
  assert.ok(parsed.commentMeta.lattice !== null);
  assert.deepEqual(parsed.commentMeta.lattice.a, [17.2, 0, 0]);

  for (let i = 0; i < 512; i++) {
    assert.equal(parsed.atoms[i].id, i + 1);
    assert.equal(parsed.atoms[i].mol, 0);
  }

  // Assign first 8 atoms to mol = 25
  for (let i = 0; i < 8; i++) {
    parsed.atoms[i].mol = 25;
  }

  const exported = exportLabelledXYZ(parsed);
  const lines = exported.trim().split('\n');
  assert.equal(lines.length, 514); // 1 count + 1 comment + 512 atoms
  assert.equal(lines[0], '512');
  assert.ok(
    lines[1].includes(
      'Properties=species:S:1:pos:R:3:forces_dft:R:3:id:I:1:mol:I:1',
    ),
  );
  assert.ok(lines[1].includes('energy=-12345.678912'));
  assert.ok(lines[1].includes('pbc="T T T"'));
  assert.ok(lines[1].includes('config_type="liquid_urea_512"'));

  // Exact coordinate & force text preservation on atom 1
  const firstOrigTokens = parsed.atoms[0].rawTokens;
  const firstExportTokens = lines[2].split(/\s+/);
  assert.deepEqual(firstExportTokens.slice(0, 7), firstOrigTokens.slice(0, 7));
  assert.equal(firstExportTokens[7], '1');
  assert.equal(firstExportTokens[8], '25');

  // Reimport exported file
  const reimported = parseXYZFile(exported, 'urea_512-labelled.xyz');
  assert.equal(reimported.atomCount, 512);
  assert.equal(reimported.notices.length, 0);
  for (let i = 0; i < 8; i++) {
    assert.equal(reimported.atoms[i].mol, 25);
    assert.equal(reimported.atoms[i].id, i + 1);
  }
  for (let i = 8; i < 512; i++) {
    assert.equal(reimported.atoms[i].mol, 0);
  }

  // Re-exporting an already-labelled file must NOT duplicate id or mol columns
  const exportedTwice = exportLabelledXYZ(reimported);
  const twiceLines = exportedTwice.trim().split('\n');
  assert.equal(
    (twiceLines[1].match(/\bid:I:1\b/g) ?? []).length,
    1,
  );
  assert.equal(
    (twiceLines[1].match(/\bmol:I:1\b/g) ?? []).length,
    1,
  );
  assert.equal(twiceLines[2].split(/\s+/).length, 9);
});

test('Regenerates non-sequential atom IDs with user notice and preserves custom columns', () => {
  const xyz = [
    '3',
    'Lattice="10 0 0 0 10 0 0 0 10" Properties=species:S:1:pos:R:3:id:I:1:charge:R:1:mol:I:1 custom_tag=alpha',
    'C 1.00000001 2.00000002 3.00000003 10 -0.42 4',
    'O 1.00000001 3.24000002 3.00000003 99 -0.55 4',
    'H 0.10000000 1.50000000 3.00000003 5 0.25 0',
  ].join('\n');

  const parsed = parseXYZFile(xyz, 'custom.xyz');
  assert.equal(parsed.notices.length, 1);
  assert.match(parsed.notices[0], /regenerated/i);
  assert.deepEqual(
    parsed.atoms.map((a) => a.id),
    [1, 2, 3],
  );
  assert.deepEqual(
    parsed.atoms.map((a) => a.mol),
    [4, 4, 0],
  );
  assert.equal(parsed.hasForces, false);

  const exported = exportLabelledXYZ(parsed);
  const lines = exported.trim().split('\n');
  assert.ok(lines[1].includes('Properties=species:S:1:pos:R:3:charge:R:1:id:I:1:mol:I:1'));
  assert.ok(lines[1].includes('custom_tag=alpha'));
  assert.equal(lines[2], 'C 1.00000001 2.00000002 3.00000003 -0.42 1 4');
  assert.equal(lines[3], 'O 1.00000001 3.24000002 3.00000003 -0.55 2 4');
  assert.equal(lines[4], 'H 0.10000000 1.50000000 3.00000003 0.25 3 0');
});

test('Rejects multi-frame XYZ files cleanly without discarding frames', () => {
  const multiFrame = [
    '2',
    'frame 1',
    'H 0.0 0.0 0.0',
    'H 0.74 0.0 0.0',
    '2',
    'frame 2',
    'H 0.1 0.0 0.0',
    'H 0.84 0.0 0.0',
  ].join('\n');

  assert.throws(() => parseXYZFile(multiFrame, 'traj.xyz'), (err: unknown) => {
    return err instanceof XYZParseError && /multi-frame/i.test(err.message);
  });
});

test('Parses manual atom ID lists and suggests export filenames', () => {
  assert.deepEqual(parseAtomIdListInput('73, 1-3, 2, 999', 512), [1, 2, 3, 73]);
  assert.equal(suggestExportFileName('urea_frame1.xyz'), 'urea_frame1-labelled.xyz');
  assert.equal(suggestExportFileName('urea_frame1-labelled.xyz'), 'urea_frame1-labelled.xyz');
});
