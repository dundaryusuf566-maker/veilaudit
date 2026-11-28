import type { EgressLogEntry } from './egressFirewall';
import type { VaultEntry } from './privacyVault';

/**
 * A Privacy Receipt is a portable, value-free record of one audit: what left
 * the device (hashes + sizes of every outbound AI request), what stayed
 * (placeholder names and counts only), and where each step ran. It never
 * contains a single vaulted value, so it can be shared with a lawyer, an
 * employer, or a regulator as evidence of data-minimised processing.
 */
export interface PrivacyReceipt {
  schema: 'veilaudit.privacy-receipt/v1';
  receiptId: string;
  issuedAt: string;
  document: {
    label: string;
    characters: number;
    localFingerprintSha256: string;
    detectedLanguage: string;
  };
  stayedOnDevice: {
    vaultedValues: number;
    byCategory: Record<string, number>;
    placeholders: string[];
    customSecretsMasked: number;
  };
  leftTheDevice: {
    aiRequests: number;
    blockedByEgressFirewall: number;
    totalBytes: number;
    requests: Array<Omit<EgressLogEntry, 'reason'> & { reason?: string }>;
  };
  execution: Array<{ step: string; requestedMode: string; ranOn: string; latencyMs: number }>;
  safeguards: {
    appCheck: string;
    userConsent: string;
    nanoDualPassAdded: number;
    residualWarningsAtSend: number;
    contentSecurityPolicy: string;
    cloudModelUsed: string | null;
  };
  howToVerify: string[];
}

export interface PrivacyReceiptInput {
  receiptId: string;
  issuedAt: string;
  documentLabel: string;
  documentLength: number;
  documentSha256: string;
  detectedLanguage: string;
  vault: VaultEntry[];
  egressRequests: EgressLogEntry[];
  stages: Array<{ label: string; requestedMode: string; actualSource: string; latencyMs: number }>;
  appCheck: string;
  consent: string;
  nanoSecondPassAdded: number;
  residualWarnings: number;
  cloudModelUsed: string | null;
}

export function buildPrivacyReceipt(input: PrivacyReceiptInput): PrivacyReceipt {
  const byCategory: Record<string, number> = {};
  for (const v of input.vault) byCategory[v.category] = (byCategory[v.category] ?? 0) + 1;

  // File names often contain personal names ("Elena_Rostova_contract.pdf"): never echo them if they do.
  const labelLower = input.documentLabel.toLowerCase();
  const safeLabel = input.vault.some(
    (v) => v.originalValue.length >= 3 && labelLower.includes(v.originalValue.toLowerCase())
  )
    ? 'Document (name withheld — contains vaulted text)'
    : input.documentLabel;

  return {
    schema: 'veilaudit.privacy-receipt/v1',
    receiptId: input.receiptId,
    issuedAt: input.issuedAt,
    document: {
      label: safeLabel,
      characters: input.documentLength,
      localFingerprintSha256: input.documentSha256,
      detectedLanguage: input.detectedLanguage,
    },
    stayedOnDevice: {
      vaultedValues: input.vault.length,
      byCategory,
      placeholders: input.vault.map((v) => v.placeholder),
      customSecretsMasked: input.vault.filter((v) => v.source === 'user_custom').length,
    },
    leftTheDevice: {
      aiRequests: input.egressRequests.filter((r) => r.allowed).length,
      blockedByEgressFirewall: input.egressRequests.filter((r) => !r.allowed).length,
      totalBytes: input.egressRequests.filter((r) => r.allowed).reduce((a, r) => a + r.bytes, 0),
      requests: input.egressRequests.map((r) => ({ ...r })),
    },
    execution: input.stages.map((s) => ({
      step: s.label,
      requestedMode: s.requestedMode,
      ranOn: s.actualSource,
      latencyMs: s.latencyMs,
    })),
    safeguards: {
      appCheck: input.appCheck,
      userConsent: input.consent,
      nanoDualPassAdded: input.nanoSecondPassAdded,
      residualWarningsAtSend: input.residualWarnings,
      contentSecurityPolicy: 'enforced by hosting headers (connect-src: Firebase/Google endpoints only)',
      cloudModelUsed: input.cloudModelUsed,
    },
    howToVerify: [
      'Open DevTools → Network, select a generateContent request, and copy its request payload exactly.',
      'Compute its SHA-256 (e.g. `sha256sum` or any online-free local tool) and compare with leftTheDevice.requests[].sha256.',
      'Search the copied payload for any of your real names, IDs, or amounts — only placeholders such as [PARTY_1] should appear.',
    ],
  };
}

/** Defensive check used by tests and before download: the receipt must not contain any vaulted value. */
export function receiptLeaks(receipt: PrivacyReceipt, vault: VaultEntry[]): string[] {
  const json = JSON.stringify(receipt).toLowerCase();
  return vault
    .map((v) => v.originalValue)
    .filter((value) => value.length >= 3 && json.includes(value.toLowerCase()));
}
