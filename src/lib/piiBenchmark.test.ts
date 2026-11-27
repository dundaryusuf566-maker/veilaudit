import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrivacyVaultAndRedact } from './privacyVault';
import { PII_BENCHMARK, scoreBenchmark } from './piiBenchmark';

const redact = (t: string) => buildPrivacyVaultAndRedact(t).redactedText;

test('deterministic vault masks 100% of structured/labelled PII in the EN+TR benchmark', () => {
  const score = scoreBenchmark(redact, false);
  assert.deepEqual(score.missed, [], JSON.stringify(score.missed));
  assert.equal(score.recall, 1);
  assert.ok(score.totalSpans >= 55);
});

test('unlabelled names that need Gemini Nano are surfaced as residual warnings (never silently sent)', () => {
  const hard = PII_BENCHMARK.find((c) => c.id === 'hard-unlabeled');
  assert.ok(hard);
  const r = buildPrivacyVaultAndRedact(hard.text);
  const warnings = r.residualWarnings.join(' | ');
  assert.match(warnings, /Zygmunt Wójcik/);
  assert.match(warnings, /Thandiwe Nkosi/);
});

test('residual scanner stays quiet on fully-redacted sample documents', () => {
  for (const c of PII_BENCHMARK.filter((x) => !x.nanoOnly)) {
    const r = buildPrivacyVaultAndRedact(c.text);
    assert.deepEqual(r.residualWarnings, [], `${c.id}: ${r.residualWarnings.join(', ')}`);
  }
});
