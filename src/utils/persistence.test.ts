import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProgressBackupJSON,
  normalizeRestoredPreferences,
  parseProgressBackupJSON,
} from './persistence';
import { parseXYZFile } from './xyzParser';
import { generateSample512UreaXYZ } from './sampleUrea';
import type { UIPreferences } from '../types/molecule';

const DEFAULT_PREFS: UIPreferences = {
  showAssignedMolecules: false,
  showPeriodicImages: false,
  periodicRange: 'face',
  showAtomIds: false,
  showSimulationBox: true,
  atomSizeScale: 1.2,
  atomSizeDefaultVersion: 2,
  projectionDefaultVersion: 2,
  validationMode: 'urea',
  checkDistances: false,
  isolatedMoleculeId: null,
};

test('Progress JSON backup verifies dataset fingerprint and restores assignments', () => {
  const ds1 = parseXYZFile(generateSample512UreaXYZ(), 'urea_512.xyz');
  for (let i = 0; i < 8; i++) ds1.atoms[i].mol = 11;

  const json = createProgressBackupJSON(ds1, DEFAULT_PREFS, null);

  // Restoring onto matching dataset applies assignments cleanly
  const ds1Fresh = parseXYZFile(generateSample512UreaXYZ(), 'urea_512.xyz');
  const applyRes = parseProgressBackupJSON(json, ds1Fresh);
  assert.equal(applyRes.mode, 'apply-to-current');
  if (applyRes.mode === 'apply-to-current') {
    assert.deepEqual(applyRes.molAssignments.slice(0, 8), [11, 11, 11, 11, 11, 11, 11, 11]);
    assert.equal(applyRes.molAssignments[8], 0);
  }

  // Restoring when no dataset is open restores full embedded project
  const fullRes = parseProgressBackupJSON(json, null);
  assert.equal(fullRes.mode, 'load-full-project');
  if (fullRes.mode === 'load-full-project') {
    assert.equal(fullRes.dataset.atomCount, 512);
    assert.equal(fullRes.dataset.atoms[0].mol, 11);
  }

  // Restoring onto a DIFFERENT dataset must reject with mismatch error
  const differentXYZ = parseXYZFile('2\n\nH 0 0 0\nH 0.74 0 0\n', 'h2.xyz');
  assert.throws(
    () => parseProgressBackupJSON(json, differentXYZ),
    /Dataset mismatch/i,
  );
});

test('normalizeRestoredPreferences defaults legacy projects to orthographic and preserves v2 toggle', () => {
  const legacyRes = normalizeRestoredPreferences(
    { atomSizeScale: 1.0, showAssignedMolecules: true },
    { position: [10, 10, 10], target: [8, 8, 8], projection: 'perspective' },
  );
  assert.equal(legacyRes.projection, 'orthographic');
  assert.equal(legacyRes.cameraState?.projection, 'orthographic');
  assert.equal(legacyRes.prefs.atomSizeScale, 1.2);
  assert.equal(legacyRes.prefs.showAssignedMolecules, false);
  assert.equal(legacyRes.prefs.projectionDefaultVersion, 2);

  const v2PerspectiveRes = normalizeRestoredPreferences(
    { projectionDefaultVersion: 2, atomSizeDefaultVersion: 2, atomSizeScale: 1.0 },
    { position: [10, 10, 10], target: [8, 8, 8], projection: 'perspective' },
  );
  assert.equal(v2PerspectiveRes.projection, 'perspective');
  assert.equal(v2PerspectiveRes.cameraState?.projection, 'perspective');
  assert.equal(v2PerspectiveRes.prefs.atomSizeScale, 1.0);
});
