import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrivacyVaultAndRedact } from './privacyVault';
import { buildPrivacyReceipt, receiptLeaks } from './privacyReceipt';

test('privacy receipt records what left the device without containing any vaulted value', () => {
  const doc = 'Tenant: Marcus Chen (marcus.chen92@gmail.com, SSN: 451-88-2910). Rent $3,400.00.';
  const r = buildPrivacyVaultAndRedact(doc);
  const receipt = buildPrivacyReceipt({
    receiptId: 'test',
    issuedAt: '2026-11-28T00:00:00.000Z',
    documentLabel: 'Marcus Chen lease.pdf',
    documentLength: doc.length,
    documentSha256: 'abc',
    detectedLanguage: 'English',
    vault: r.vault,
    egressRequests: [
      { at: 'x', host: 'firebasevertexai.googleapis.com', model: 'gemini-3.6-flash', bytes: 900, sha256: 'f00', allowed: true },
      { at: 'y', host: 'firebasevertexai.googleapis.com', model: 'gemini-3.6-flash', bytes: 50, sha256: 'bad', allowed: false, reason: 'secret' },
    ],
    stages: [{ label: 'On-Device PII Vault', requestedMode: 'ONLY_ON_DEVICE', actualSource: 'local_engine', latencyMs: 3 }],
    appCheck: 'active (recaptcha-enterprise)',
    consent: 'approved',
    nanoSecondPassAdded: 0,
    residualWarnings: 0,
    cloudModelUsed: 'gemini-3.6-flash',
  });
  assert.deepEqual(receiptLeaks(receipt, r.vault), []);
  assert.equal(receipt.leftTheDevice.aiRequests, 1);
  assert.equal(receipt.leftTheDevice.blockedByEgressFirewall, 1);
  assert.equal(receipt.leftTheDevice.totalBytes, 900);
  assert.equal(receipt.stayedOnDevice.vaultedValues, r.vault.length);
  assert.match(receipt.document.label, /withheld/);
});
