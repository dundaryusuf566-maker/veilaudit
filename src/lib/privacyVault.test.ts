import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrivacyVaultAndRedact,
  isValidTckn,
  chunkDocumentForOnDeviceScan,
  detectDocumentLanguage,
  formatAmountSemanticBand,
  parseNanoEntityResponse,
  rehydrateWithVault,
  verifyZeroLeakage,
} from './privacyVault';

test('buildPrivacyVaultAndRedact masks PII deterministically and passes zero-leakage verification', () => {
  const sample = `
Client: Northstar FinTech Holdings LLC
Contractor: Elena Rostova (elena.rostova@designcraft.io, +1 (415) 555-0192, Tax ID: 123-45-6789)
Address: 1450 Market Street, Suite 900, San Francisco, CA 94102
IBAN: DE89 3704 0044 0532 0130 00
Fee: $18,500.00
`;

  const result = buildPrivacyVaultAndRedact(sample);

  assert.equal(result.zeroLeakageVerified, true);
  assert.equal(result.leakedValues.length, 0);
  assert.ok(!result.redactedText.includes('elena.rostova@designcraft.io'));
  assert.ok(!result.redactedText.includes('123-45-6789'));
  assert.ok(!result.redactedText.includes('DE89 3704 0044 0532 0130 00'));
  assert.ok(!result.redactedText.includes('$18,500.00'));
  assert.ok(!result.redactedText.includes('Northstar FinTech Holdings LLC'));
  assert.ok(result.vault.length >= 6);
});

test('merges on-device Gemini Nano semantic entities and re-hydrates cloud findings locally', () => {
  const raw = 'Between Helios BioLabs and Dr. Aris Thorne regarding payment of $12,000.00.';
  const nanoJson = '```json\n{"entities":[{"value":"Helios BioLabs","category":"PARTY"},{"value":"Dr. Aris Thorne","category":"PARTY"}]}\n```';
  const candidates = parseNanoEntityResponse(nanoJson);
  assert.equal(candidates.length, 2);

  const redaction = buildPrivacyVaultAndRedact(raw, candidates);
  assert.equal(redaction.zeroLeakageVerified, true);
  assert.ok(!redaction.redactedText.includes('Helios BioLabs'));
  assert.ok(!redaction.redactedText.includes('Dr. Aris Thorne'));

  const party1 = redaction.vault.find((v) => v.originalValue === 'Helios BioLabs')!.placeholder;
  const amount1 = redaction.vault.find((v) => v.originalValue === '$12,000.00')!.placeholder;

  const cloudFinding = `Clause exposes signer to liability owed to ${party1} exceeding the ${amount1} contract cap.`;
  const rehydrated = rehydrateWithVault(cloudFinding, redaction.vault);

  assert.match(rehydrated, /Helios BioLabs/);
  assert.match(rehydrated, /\$12,000\.00/);
});

test('supports custom user secrets, unmask exclusions, semantic amount bands, and Turkish PII', () => {
  const raw = `
Müşteri: Anadolu Teknoloji A.Ş.
TCKN: 12345678901
Kod Adı: Project Apollo
Ücret: ₺18.500,00 ve ek ilaç ücreti $185.00
`;

  const result = buildPrivacyVaultAndRedact(raw, [], {
    customMaskTerms: ['Project Apollo'],
    unmaskedValues: ['Anadolu Teknoloji A.Ş.'],
    amountMode: 'semantic-band',
  });

  assert.equal(result.zeroLeakageVerified, true);
  assert.ok(!result.redactedText.includes('Project Apollo'));
  assert.ok(!result.redactedText.includes('12345678901'));
  assert.ok(result.redactedText.includes('Anadolu Teknoloji A.Ş.'));
  assert.ok(result.redactedText.includes('~₺10k-₺25k'));
  assert.ok(result.redactedText.includes('~$100-$250'));
  assert.ok(!result.redactedText.includes('$185.00'));

  assert.equal(formatAmountSemanticBand('$18,500.00'), '~$10k-$25k');
  assert.equal(formatAmountSemanticBand('$185.00'), '~$100-$250');

  // Re-hydration restores both full semantic-band placeholder and bare placeholder
  const restored = rehydrateWithVault('Overcharge detected at [AMOUNT_2 (~$100-$250)] and [CUSTOM_1].', result.vault);
  assert.match(restored, /\$185\.00/);
  assert.match(restored, /Project Apollo/);
});

test('verifyZeroLeakage flags any unredacted secret if present in outbound payload', () => {
  const leaks = verifyZeroLeakage('Outbound text still contains 123-45-6789!', [
    {
      placeholder: '[SSN_ID_1]',
      originalValue: '123-45-6789',
      category: 'SSN_ID',
      source: 'deterministic',
      occurrences: 1,
    },
  ]);
  assert.deepEqual(leaks, ['123-45-6789']);
});

test('chunkDocumentForOnDeviceScan splits long agreements cleanly with overlap and max cap', () => {
  const shortDoc = 'Short contract with Elena Rostova.';
  assert.deepEqual(chunkDocumentForOnDeviceScan(shortDoc, 1000, 100), [shortDoc]);

  const paragraphs = Array.from(
    { length: 20 },
    (_, i) => `Section ${i + 1}: Party A agrees to deliver milestone ${i + 1} for Northstar Holdings LLC under strict confidentiality terms.`
  ).join('\n\n');

  const chunks = chunkDocumentForOnDeviceScan(paragraphs, 600, 80, 12);
  assert.ok(chunks.length >= 4 && chunks.length <= 12);
  assert.ok(chunks[0].includes('Section 1:'));
  assert.ok(chunks[chunks.length - 1].includes('Section 20:'));
});

test('detectDocumentLanguage identifies Turkish, German, French, Spanish, and English accurately', () => {
  assert.equal(
    detectDocumentLanguage('KİRA SÖZLEŞMESİ: Kiracı Ahmet Yılmaz aylık bedel ödemesini yapar.').code,
    'tr'
  );
  assert.equal(
    detectDocumentLanguage('Mietvertrag zwischen Vermieter und Mieter über die Kündigung und Zahlung.').code,
    'de'
  );
  assert.equal(
    detectDocumentLanguage('Contrat entre le locataire et le bailleur pour le paiement des frais.').code,
    'fr'
  );
  assert.equal(
    detectDocumentLanguage('Contrato entre arrendador y arrendatario para el pago de la factura.').code,
    'es'
  );
  assert.equal(
    detectDocumentLanguage('Independent Contractor Services Agreement between Northstar and Elena.').code,
    'en'
  );
});


test('short custom secrets never corrupt already-inserted placeholders', () => {
  const doc = 'Tax ID: 12-3456789 and ID card. Contact jane@acme.io';
  const r = buildPrivacyVaultAndRedact(doc, [], { customMaskTerms: ['ID'] });
  assert.ok(r.redactedText.includes('[SSN_ID_1]'), r.redactedText);
  assert.ok(!r.redactedText.includes('[SSN_[CUSTOM'), r.redactedText);
  assert.equal(r.zeroLeakageVerified, true);
  assert.equal(rehydrateWithVault(r.redactedText, r.vault), doc);
});

test('case variants of a vaulted name are masked instead of halting the audit', () => {
  const doc = 'Agreement with John Carter. JOHN CARTER signs below.';
  const r = buildPrivacyVaultAndRedact(doc, [{ value: 'John Carter', category: 'PARTY' }]);
  assert.equal(r.zeroLeakageVerified, true);
  assert.ok(!/john carter/i.test(r.redactedText), r.redactedText);
  assert.equal(r.vault[0].occurrences, 2);
});

test('unlabeled Turkish TCKN is vaulted only when its checksum is valid', () => {
  assert.equal(isValidTckn('10000000146'), true);
  assert.equal(isValidTckn('12345678901'), false);
  const doc = 'Ayşe Yılmaz (10000000146) kiracıdır, fatura no 12345678901.';
  const r = buildPrivacyVaultAndRedact(doc);
  assert.ok(!r.redactedText.includes('10000000146'), r.redactedText);
  assert.ok(r.redactedText.includes('12345678901'), 'invoice numbers must stay readable');
});
