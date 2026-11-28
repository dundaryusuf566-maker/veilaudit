/**
 * VeilAudit Egress Firewall.
 *
 * A last line of defence that sits on `window.fetch`: every request the
 * Firebase AI Logic SDK sends to a Gemini endpoint is inspected *at the network
 * boundary* right before it leaves the browser. If the serialized body contains
 * any vaulted secret (or any raw image bytes), the request is refused locally
 * and never reaches the network — regardless of which pipeline stage, SDK
 * fallback, or future code path produced it.
 */

export const AI_ENDPOINT_PATTERN =
  /(?:firebasevertexai|generativelanguage|aiplatform|firebaseml)\.googleapis\.com/i;

export class EgressBlockedError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Egress Firewall blocked an outbound AI request: ${reason}`);
    this.name = 'EgressBlockedError';
    this.reason = reason;
  }
}

export interface EgressLogEntry {
  at: string;
  host: string;
  model: string;
  bytes: number;
  sha256: string;
  allowed: boolean;
  reason?: string;
}

/** SHA-256 hex digest using WebCrypto (available in browsers and Node 20+). */
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function describeEndpoint(url: string): { host: string; model: string } {
  try {
    const u = new URL(url);
    const model = u.pathname.match(/models\/([^:/]+)/)?.[1] ?? 'unknown';
    return { host: u.host, model };
  } catch {
    return { host: 'unknown', model: 'unknown' };
  }
}

export interface EgressStats {
  inspected: number;
  blocked: number;
  lastBlockedReason?: string;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count += 1;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

function jsonEscaped(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

/**
 * Pure inspection used by the firewall (and unit tests).
 * @param body        serialized request body exactly as it would be sent
 * @param secrets     raw vaulted values that must never leave the device
 * @param allowedText static prompt instructions authored by VeilAudit itself
 *                    (so a custom secret like "audit" is not confused with the
 *                    word "auditor" in our own system prompt)
 * @returns a human-readable reason when the request must be blocked, else null
 */
export function inspectOutboundBody(
  body: string,
  secrets: readonly string[],
  allowedText: readonly string[] = []
): string | null {
  if (/"inlineData"\s*:\s*\{[^}]*"mimeType"\s*:\s*"(?:image|video|audio|application\/pdf)/i.test(body)) {
    return 'raw document/image bytes are never allowed to leave the device';
  }
  const lowerBody = body.toLowerCase();
  const lowerAllowed = allowedText.map((t) => jsonEscaped(t).toLowerCase()).join('\n');
  for (const secret of secrets) {
    const trimmed = secret.trim();
    if (trimmed.length < 3) continue;
    const forms = new Set([trimmed.toLowerCase(), jsonEscaped(trimmed).toLowerCase()]);
    for (const form of forms) {
      const inBody = countOccurrences(lowerBody, form);
      if (inBody === 0) continue;
      const inAllowed = countOccurrences(lowerAllowed, form);
      if (inBody > inAllowed) {
        return `a vaulted ${trimmed.length}-character secret was found in the payload`;
      }
    }
  }
  return null;
}

let installed = false;
let activeSecrets: string[] = [];
let activeAllowedText: string[] = [];
const stats: EgressStats = { inspected: 0, blocked: 0 };
const egressLog: EgressLogEntry[] = [];

/** Full per-request log since page load (bodies are never stored — only hashes and sizes). */
export function getEgressLog(): EgressLogEntry[] {
  return egressLog.map((e) => ({ ...e }));
}

/** Sets the secrets for the current audit session (cleared by `clearEgressSecrets`). */
export function setEgressSecrets(secrets: string[], allowedText: string[] = []): void {
  activeSecrets = Array.from(new Set(secrets.filter((s) => s.trim().length >= 3)));
  activeAllowedText = allowedText;
}

export function clearEgressSecrets(): void {
  activeSecrets = [];
  activeAllowedText = [];
}

export function getEgressStats(): EgressStats {
  return { ...stats };
}

async function readBody(input: RequestInfo | URL, init?: RequestInit): Promise<string> {
  const body = init?.body;
  if (typeof body === 'string') return body;
  if (body instanceof Blob) return body.text();
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    return new TextDecoder().decode(body as ArrayBuffer);
  }
  if (body == null && typeof Request !== 'undefined' && input instanceof Request) {
    return input.clone().text();
  }
  // Streams / FormData are never produced by the AI SDK; refuse to guess.
  return body == null ? '' : '\u0000unsupported-body';
}

/** Installs the firewall on `window.fetch` exactly once. */
export function installEgressFirewall(): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  installed = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    if (AI_ENDPOINT_PATTERN.test(url)) {
      stats.inspected += 1;
      const body = await readBody(input, init);
      const reason = body.startsWith('\u0000unsupported-body')
        ? 'unsupported request body type'
        : inspectOutboundBody(body, activeSecrets, activeAllowedText);
      const { host, model } = describeEndpoint(url);
      let digest = 'unavailable';
      try {
        digest = await sha256Hex(body);
      } catch {
        // WebCrypto unavailable (non-secure context); hash is informational only
      }
      egressLog.push({
        at: new Date().toISOString(),
        host,
        model,
        bytes: new TextEncoder().encode(body).length,
        sha256: digest,
        allowed: !reason,
        reason: reason ?? undefined,
      });
      if (reason) {
        stats.blocked += 1;
        stats.lastBlockedReason = reason;
        throw new EgressBlockedError(reason);
      }
    }
    return originalFetch(input as RequestInfo, init);
  };
}
