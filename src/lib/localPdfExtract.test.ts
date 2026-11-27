import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { extractTextFromPdfBuffer } from './localPdfExtract';
import { buildAuditMarkdownReport } from './reportExport';

function buildMinimalPdf(streamContent: string, compress: boolean): ArrayBuffer {
  const rawBytes = Buffer.from(streamContent, 'latin1');
  const payload = compress ? deflateSync(rawBytes) : rawBytes;
  const header = Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Length ${payload.length}${compress ? ' /Filter /FlateDecode' : ''} >>\nstream\n`,
    'latin1'
  );
  const footer = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  const combined = Buffer.concat([header, payload, footer]);
  return combined.buffer.slice(combined.byteOffset, combined.byteOffset + combined.byteLength);
}

test('extractTextFromPdfBuffer extracts text from uncompressed PDF streams locally', async () => {
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(Client: Northstar LLC) Tj\nT*\n[(Fee: ) -180 ($18,500.00)] TJ\nET`;
  const buf = buildMinimalPdf(stream, false);

  const res = await extractTextFromPdfBuffer(buf);
  assert.equal(res.pageStreamsFound, 1);
  assert.equal(res.decompressedStreams, 0);
  assert.match(res.text, /Client: Northstar LLC/);
  assert.match(res.text, /Fee: \$18,500\.00/);
});

test('extractTextFromPdfBuffer inflates FlateDecode compressed PDF streams locally', async () => {
  const stream = `BT\n/F1 12 Tf\n(Tenant: Marcus Chen) Tj\nT*\n(SSN: 451-88-2910) Tj\nET`;
  const buf = buildMinimalPdf(stream, true);

  const res = await extractTextFromPdfBuffer(buf);
  assert.equal(res.pageStreamsFound, 1);
  assert.equal(res.decompressedStreams, 1);
  assert.match(res.text, /Tenant: Marcus Chen/);
  assert.match(res.text, /SSN: 451-88-2910/);
});

test('extractTextFromPdfBuffer decodes ToUnicode CMap streams for Turkish/CID fonts', async () => {
  const cmapStream = `begincmap\n3 beginbfchar\n<0001> <0130>\n<0002> <015F>\n<0003> <011F>\nendbfchar\nendcmap`;
  const textStream = `BT\n/F1 12 Tf\n<000100020003> Tj\nET`;
  const pdfStr = [
    '%PDF-1.4',
    `1 0 obj\n<< /Length ${cmapStream.length} >>\nstream\n${cmapStream}\nendstream\nendobj`,
    `2 0 obj\n<< /Length ${textStream.length} >>\nstream\n${textStream}\nendstream\nendobj`,
    '%%EOF',
  ].join('\n');
  const buf = Buffer.from(pdfStr, 'latin1');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

  const res = await extractTextFromPdfBuffer(ab);
  assert.equal(res.pageStreamsFound, 1);
  assert.equal(res.text, 'İşğ');
});

test('buildAuditMarkdownReport formats triage, risk findings, email draft, and execution trace', () => {
  const md = buildAuditMarkdownReport({
    documentLabel: 'SaaS Freelance Services Agreement',
    viewMode: 'rehydrated',
    maskedEntityCount: 8,
    zeroLeakageVerified: true,
    triage: {
      documentType: 'Independent Contractor Agreement',
      urgency: 'High',
      executiveSummary: 'Detected 3 risky clauses.',
      quickRedFlags: ['Uncapped indemnification'],
      inferenceSource: 'on_device',
    },
    report: {
      overallRiskScore: 84,
      verdict: 'High risk due to unlimited liability.',
      findings: [
        {
          id: 'f1',
          severity: 'High',
          clauseTitle: 'Unlimited Indemnification',
          quotedSnippet: 'without any monetary cap',
          riskExplanation: 'Exposes contractor beyond contract fee.',
          suggestedCounterClause: 'Cap liability at total fees paid.',
        },
      ],
      negotiationEmailDraft: 'Hi Northstar team, please review our proposed redlines.',
      inferenceSource: 'in_cloud',
      modelUsed: 'gemini-2.5-flash',
    },
    stages: [
      {
        id: 'redaction',
        label: 'On-Device PII Vault',
        requestedMode: 'ONLY_ON_DEVICE',
        actualSource: 'on_device',
        latencyMs: 12,
        note: 'Vaulted 8 entities.',
      },
    ],
  });

  assert.match(md, /# VeilAudit Hybrid Risk Report/);
  assert.match(md, /Overall Risk Score:\*\* 84\/100/);
  assert.match(md, /\[High\] Unlimited Indemnification/);
  assert.match(md, /Cap liability at total fees paid\./);
  assert.match(md, /Hi Northstar team/);
  assert.match(md, /ONLY_ON_DEVICE/);
});
