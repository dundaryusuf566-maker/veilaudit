import type { AuditReport, StageTelemetry, TriageResult } from './firebaseHybrid';

export interface MarkdownReportInput {
  documentLabel: string;
  viewMode: 'rehydrated' | 'anonymized';
  triage: TriageResult | null;
  report: AuditReport | null;
  stages: StageTelemetry[];
  maskedEntityCount: number;
  zeroLeakageVerified: boolean;
}

/**
 * Formats a VeilAudit hybrid audit result into a clean, shareable Markdown report.
 */
export function buildAuditMarkdownReport(input: MarkdownReportInput): string {
  const lines: string[] = [];
  const modeLabel =
    input.viewMode === 'rehydrated'
      ? 'Local Re-hydrated (Real Entities Restored Locally)'
      : 'Anonymized Cloud Output (Placeholders Preserved)';

  lines.push(`# VeilAudit Hybrid Risk Report — ${input.documentLabel}`);
  lines.push('');
  lines.push(`- **Generated:** ${new Date().toISOString()}`);
  lines.push(`- **Report Mode:** ${modeLabel}`);
  lines.push(
    `- **Privacy Gate:** ${input.zeroLeakageVerified ? 'Verified (0 detected PII tokens in the outbound payload)' : 'Warning'} · ${input.maskedEntityCount} entities vaulted on-device`
  );
  lines.push('');

  if (input.triage) {
    lines.push('## On-Device Triage Summary');
    lines.push(`- **Document Type:** ${input.triage.documentType}`);
    lines.push(`- **Urgency:** ${input.triage.urgency}`);
    lines.push(`- **Inference Source:** \`${input.triage.inferenceSource}\``);
    lines.push('');
    lines.push(input.triage.executiveSummary);
    if (input.triage.quickRedFlags.length > 0) {
      lines.push('');
      lines.push('### Immediate Red Flags');
      for (const flag of input.triage.quickRedFlags) {
        lines.push(`- ${flag}`);
      }
    }
    lines.push('');
  }

  if (input.report) {
    lines.push('## Deep Risk & Redline Audit');
    lines.push(`- **Overall Risk Score:** ${input.report.overallRiskScore}/100`);
    lines.push(`- **Model Used:** \`${input.report.modelUsed}\` (\`${input.report.inferenceSource}\`)`);
    lines.push(`- **Verdict:** ${input.report.verdict}`);
    lines.push('');

    for (const f of input.report.findings) {
      lines.push(`### [${f.severity}] ${f.clauseTitle}`);
      if (f.quotedSnippet) {
        lines.push(`> "${f.quotedSnippet}"`);
        lines.push('');
      }
      lines.push(`**Risk:** ${f.riskExplanation}`);
      lines.push('');
      lines.push(`**Suggested Counter-Clause:** ${f.suggestedCounterClause}`);
      lines.push('');
    }

    if (input.report.negotiationEmailDraft) {
      lines.push('## Ready-to-Send Negotiation Email');
      lines.push('');
      lines.push('```text');
      lines.push(input.report.negotiationEmailDraft.trim());
      lines.push('```');
      lines.push('');
    }
  }

  if (input.stages.length > 0) {
    lines.push('## Firebase AI Logic Execution Trace');
    lines.push('| Stage | Requested Mode | Actual Source | Latency | Note |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const s of input.stages) {
      lines.push(
        `| ${s.label} | \`${s.requestedMode}\` | \`${s.actualSource}\` | ${s.latencyMs}ms | ${s.note.replace(/\|/g, '/')} |`
      );
    }
    lines.push('');
  }

  lines.push('---');
  lines.push(
    '_Disclaimer: VeilAudit provides AI-assisted document risk analysis for informational purposes only and does not constitute formal legal, tax, or medical billing advice._'
  );
  lines.push('');

  return lines.join('\n');
}
