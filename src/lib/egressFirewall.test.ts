import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectOutboundBody } from './egressFirewall';

const body = (text: string) => JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }] });

test('egress firewall allows a fully redacted payload', () => {
  const b = body('Contractor [PARTY_1] at [EMAIL_1] is owed [AMOUNT_1].');
  assert.equal(inspectOutboundBody(b, ['Elena Rostova', 'elena@x.io', '$18,500.00']), null);
});

test('egress firewall blocks any vaulted secret, case-insensitively and through JSON escaping', () => {
  assert.ok(inspectOutboundBody(body('signed by ELENA ROSTOVA'), ['Elena Rostova']));
  assert.ok(inspectOutboundBody(body('client "Acme" LLC'), ['"Acme" LLC']));
  assert.ok(inspectOutboundBody(body('Kiracı: Ayşe Yılmaz'), ['Ayşe Yılmaz']));
});

test('egress firewall never lets raw image bytes reach a cloud model', () => {
  const b = JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBOR' } }] }] });
  assert.match(inspectOutboundBody(b, []) ?? '', /image bytes/);
});

test('egress firewall ignores words that only appear in VeilAudit\'s own instructions', () => {
  const instructions = 'You are VeilAudit, an elite legal & billing risk auditor.';
  const b = body(`${instructions}\n\nThe [PARTY_1] audit report.`);
  // custom secret "audit" appears twice: once in our instructions, once in the document -> block
  assert.ok(inspectOutboundBody(b, ['audit'], [instructions]));
  const clean = body(`${instructions}\n\nThe [PARTY_1] report.`);
  assert.equal(inspectOutboundBody(clean, ['audit'], [instructions]), null);
});
