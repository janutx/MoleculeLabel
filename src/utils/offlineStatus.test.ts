import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTriggerManualSwReload,
  getOfflineBadgeSummary,
  shouldShowUpdatePrompt,
  type OfflineStatusInput,
} from './offlineStatus';

const baseInput: OfflineStatusInput = {
  isOnline: true,
  offlineReady: false,
  needRefresh: false,
  swSupported: true,
  swActive: false,
  storageSupported: true,
  storagePersisted: true,
  saveStatus: 'saved',
};

test('reports offline state cleanly even when an update is pending', () => {
  const summary = getOfflineBadgeSummary({
    ...baseInput,
    isOnline: false,
    needRefresh: true,
    swActive: true,
  });

  assert.equal(summary.state, 'offline');
  assert.equal(summary.label, 'Offline');
  assert.equal(summary.headline, 'Running Offline');
  assert.match(summary.detail, /local offline cache/i);
  assert.match(summary.storageSummary, /Protected persistent IndexedDB/i);
});

test('reports update-ready when online and a waiting service worker is available', () => {
  const summary = getOfflineBadgeSummary({
    ...baseInput,
    isOnline: true,
    needRefresh: true,
    swActive: true,
  });

  assert.equal(summary.state, 'update-ready');
  assert.equal(summary.label, 'Update ready');
  assert.match(summary.detail, /Reload when convenient/i);
});

test('reports offline-ready when service worker is active or offlineReady fired', () => {
  const activeSummary = getOfflineBadgeSummary({
    ...baseInput,
    swActive: true,
  });
  assert.equal(activeSummary.state, 'offline-ready');
  assert.equal(activeSummary.label, 'Offline Ready');

  const readySummary = getOfflineBadgeSummary({
    ...baseInput,
    offlineReady: true,
  });
  assert.equal(readySummary.state, 'offline-ready');
  assert.equal(readySummary.headline, 'Ready for Offline Use');
});

test('reports online preparing state before service worker activates and handles unsupported storage', () => {
  const summary = getOfflineBadgeSummary({
    ...baseInput,
    swSupported: false,
    storageSupported: false,
    storagePersisted: false,
    saveStatus: 'error',
  });

  assert.equal(summary.state, 'online');
  assert.equal(summary.headline, 'Local Workstation Storage');
  assert.match(summary.storageSummary, /unavailable/i);
  assert.match(summary.saveSummary, /export JSON backup/i);
});

test('update prompt visibility and manual reload guard respect dismissal and in-flight updates', () => {
  assert.equal(shouldShowUpdatePrompt(false, false), false);
  assert.equal(shouldShowUpdatePrompt(true, false), true);
  assert.equal(shouldShowUpdatePrompt(true, true), false);

  assert.equal(canTriggerManualSwReload(false, false), false);
  assert.equal(canTriggerManualSwReload(true, false), true);
  assert.equal(canTriggerManualSwReload(true, true), false);
});
