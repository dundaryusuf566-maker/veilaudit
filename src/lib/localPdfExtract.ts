/**
 * 100% client-side, zero-server PDF text extractor for VeilAudit.
 * Keeps raw sensitive PDF bytes strictly inside browser memory.
 * Supports uncompressed and FlateDecode-compressed text streams using native
 * Web DecompressionStream (Chrome, Edge, Safari, Firefox, Node 22+).
 */

export interface PdfExtractionResult {
  text: string;
  pageStreamsFound: number;
  decompressedStreams: number;
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    out += String.fromCharCode(...slice);
  }
  return out;
}

async function inflateBytes(
  compressed: Uint8Array,
  format: 'deflate' | 'deflate-raw'
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream API is unavailable in this environment.');
  }
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  const decompressedStream = new Blob([safeCopy])
    .stream()
    .pipeThrough(new DecompressionStream(format));
  const arrayBuffer = await new Response(decompressedStream).arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

async function tryInflatePdfStream(raw: Uint8Array): Promise<Uint8Array | null> {
  // Trim leading/trailing CR/LF around stream payloads
  let start = 0;
  while (start < raw.length && (raw[start] === 0x0d || raw[start] === 0x0a)) start++;
  let end = raw.length;
  while (end > start && (raw[end - 1] === 0x0d || raw[end - 1] === 0x0a)) end--;
  const trimmed = raw.subarray(start, end);
  if (trimmed.length === 0) return null;

  try {
    return await inflateBytes(trimmed, 'deflate');
  } catch {
    try {
      return await inflateBytes(trimmed, 'deflate-raw');
    } catch {
      return null;
    }
  }
}

function decodePdfLiteralString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += '\r';
    else if (esc === 't') out += '\t';
    else if (esc === 'b') out += '\b';
    else if (esc === 'f') out += '\f';
    else if (esc === '(' || esc === ')' || esc === '\\') out += esc;
    else if (esc === '\r' || esc === '\n') {
      if (esc === '\r' && raw[i + 1] === '\n') i++;
    } else if (esc >= '0' && esc <= '7') {
      let oct = esc;
      for (let k = 0; k < 2 && i + 1 < raw.length; k++) {
        const next = raw[i + 1];
        if (next >= '0' && next <= '7') {
          oct += next;
          i++;
        } else {
          break;
        }
      }
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += esc;
    }
  }
  return out;
}

type ToUnicodeMap = Map<string, string>;

function decodeHexToUnicodeString(hexRaw: string): string {
  const cleaned = hexRaw.replace(/\s+/g, '');
  if (!cleaned) return '';
  const padded = cleaned.length % 2 === 1 ? `${cleaned}0` : cleaned;
  let out = '';
  if (padded.length >= 4 && padded.length % 4 === 0) {
    for (let i = 0; i < padded.length; i += 4) {
      const cp = parseInt(padded.slice(i, i + 4), 16);
      if (!Number.isNaN(cp) && cp > 0) out += String.fromCharCode(cp);
    }
    return out;
  }
  for (let i = 0; i < padded.length; i += 2) {
    const b = parseInt(padded.slice(i, i + 2), 16);
    if (!Number.isNaN(b)) out += String.fromCharCode(b);
  }
  return out;
}

/**
 * Extracts glyph-code -> Unicode mappings from PDF ToUnicode CMap streams
 * (used heavily by Word/Chrome-exported PDFs with Turkish/EU/CID fonts).
 */
function parseToUnicodeCMap(streamText: string, map: ToUnicodeMap): void {
  const bfcharBlocks = streamText.match(/beginbfchar[\s\S]*?endbfchar/g) ?? [];
  for (const block of bfcharBlocks) {
    const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m: RegExpExecArray | null;
    while ((m = pairRegex.exec(block)) !== null) {
      const key = m[1].toUpperCase();
      const unicode = decodeHexToUnicodeString(m[2]);
      if (unicode) map.set(key, unicode);
    }
  }

  const bfrangeBlocks = streamText.match(/beginbfrange[\s\S]*?endbfrange/g) ?? [];
  for (const block of bfrangeBlocks) {
    const rangeRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m: RegExpExecArray | null;
    while ((m = rangeRegex.exec(block)) !== null) {
      const startHex = m[1].toUpperCase();
      const startCode = parseInt(startHex, 16);
      const endCode = parseInt(m[2], 16);
      const dstStart = parseInt(m[3], 16);
      const width = startHex.length;
      if (Number.isNaN(startCode) || Number.isNaN(endCode) || Number.isNaN(dstStart)) continue;
      const limit = Math.min(endCode, startCode + 256);
      for (let code = startCode; code <= limit; code++) {
        const key = code.toString(16).toUpperCase().padStart(width, '0');
        map.set(key, String.fromCharCode(dstStart + (code - startCode)));
      }
    }
  }
}

function decodePdfHexString(hexRaw: string, cmap?: ToUnicodeMap): string {
  const cleaned = hexRaw.replace(/\s+/g, '').toUpperCase();
  if (!cleaned) return '';

  // Apply ToUnicode CMap when present (handles CID/Identity-H Turkish & European fonts)
  if (cmap && cmap.size > 0) {
    let mapped = '';
    let matchedAny = false;
    if (cleaned.length % 4 === 0) {
      for (let i = 0; i < cleaned.length; i += 4) {
        const chunk = cleaned.slice(i, i + 4);
        const hit = cmap.get(chunk);
        if (hit !== undefined) {
          mapped += hit;
          matchedAny = true;
        } else {
          const cp = parseInt(chunk, 16);
          if (!Number.isNaN(cp) && cp >= 32) mapped += String.fromCharCode(cp);
        }
      }
      if (matchedAny) return mapped;
    }
    if (cleaned.length % 2 === 0) {
      mapped = '';
      for (let i = 0; i < cleaned.length; i += 2) {
        const chunk = cleaned.slice(i, i + 2);
        const hit = cmap.get(chunk);
        if (hit !== undefined) {
          mapped += hit;
          matchedAny = true;
        } else {
          const b = parseInt(chunk, 16);
          if (!Number.isNaN(b) && b >= 32) mapped += String.fromCharCode(b);
        }
      }
      if (matchedAny) return mapped;
    }
  }

  const padded = cleaned.length % 2 === 1 ? `${cleaned}0` : cleaned;
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) {
    const byte = parseInt(padded.slice(i, i + 2), 16);
    if (!Number.isNaN(byte)) bytes.push(byte);
  }
  // Handle UTF-16BE BOM (FE FF)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let text = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      text += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return text;
  }
  return bytes.map((b) => String.fromCharCode(b)).join('');
}

function extractTextFromContentStream(streamText: string, cmap?: ToUnicodeMap): string {
  const blocks = streamText.match(/BT[\s\S]*?ET/g);
  if (!blocks || blocks.length === 0) return '';

  const lines: string[] = [];

  for (const block of blocks) {
    let currentLine = '';
    let i = 0;
    const len = block.length;

    const flushLine = () => {
      const trimmed = currentLine.trim();
      if (trimmed) lines.push(trimmed);
      currentLine = '';
    };

    while (i < len) {
      const ch = block[i];

      // Literal string (...)
      if (ch === '(') {
        let depth = 1;
        let j = i + 1;
        while (j < len && depth > 0) {
          if (block[j] === '\\') {
            j += 2;
            continue;
          }
          if (block[j] === '(') depth++;
          else if (block[j] === ')') depth--;
          j++;
        }
        const literal = block.slice(i + 1, j - 1);
        const tail = block.slice(j, j + 16).trimStart();
        if (tail.startsWith('Tj') || tail.startsWith("'") || tail.startsWith('"')) {
          currentLine += decodePdfLiteralString(literal);
          if (tail.startsWith("'") || tail.startsWith('"')) {
            flushLine();
          }
        }
        i = j;
        continue;
      }

      // Hex string <...>
      if (ch === '<' && block[i + 1] !== '<') {
        const endHex = block.indexOf('>', i + 1);
        if (endHex !== -1) {
          const hex = block.slice(i + 1, endHex);
          const tail = block.slice(endHex + 1, endHex + 16).trimStart();
          if (tail.startsWith('Tj') || tail.startsWith("'")) {
            currentLine += decodePdfHexString(hex, cmap);
          }
          i = endHex + 1;
          continue;
        }
      }

      // TJ array [(...) -120 (...)] TJ
      if (ch === '[') {
        let j = i + 1;
        let arrayChunk = '';
        while (j < len && block[j] !== ']') {
          if (block[j] === '(') {
            let depth = 1;
            let k = j + 1;
            while (k < len && depth > 0) {
              if (block[k] === '\\') {
                k += 2;
                continue;
              }
              if (block[k] === '(') depth++;
              else if (block[k] === ')') depth--;
              k++;
            }
            arrayChunk += decodePdfLiteralString(block.slice(j + 1, k - 1));
            j = k;
          } else if (block[j] === '<' && block[j + 1] !== '<') {
            const endHex = block.indexOf('>', j + 1);
            if (endHex === -1) break;
            arrayChunk += decodePdfHexString(block.slice(j + 1, endHex), cmap);
            j = endHex + 1;
          } else if (block[j] === '-' || (block[j] >= '0' && block[j] <= '9')) {
            let k = j;
            while (k < len && /[-0-9.]/.test(block[k])) k++;
            const kern = parseFloat(block.slice(j, k));
            // Large negative kerning in PDF TJ arrays represents a word space
            if (!Number.isNaN(kern) && kern <= -140 && !arrayChunk.endsWith(' ')) {
              arrayChunk += ' ';
            }
            j = k;
          } else {
            j++;
          }
        }
        const tail = block.slice(j + 1, j + 16).trimStart();
        if (tail.startsWith('TJ')) {
          currentLine += arrayChunk;
        }
        i = j + 1;
        continue;
      }

      // Text positioning / newline operators: T*, Td, TD
      if (
        (ch === 'T' && (block[i + 1] === '*' || block[i + 1] === 'd' || block[i + 1] === 'D')) &&
        (i === 0 || /\s/.test(block[i - 1])) &&
        (i + 2 >= len || /\s/.test(block[i + 2]))
      ) {
        if (currentLine.trim()) flushLine();
        i += 2;
        continue;
      }

      i++;
    }

    flushLine();
  }

  return lines.join('\n');
}

/**
 * Extracts readable text from a PDF ArrayBuffer strictly inside the local browser.
 * Zero network requests are ever made.
 */
export async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<PdfExtractionResult> {
  const bytes = new Uint8Array(buffer);
  const latin1 = bytesToLatin1(bytes);

  if (!latin1.slice(0, 1024).includes('%PDF-')) {
    throw new Error('Selected file is not a valid PDF document.');
  }

  const extractedSegments: string[] = [];
  const rawContentStreams: string[] = [];
  const toUnicodeMap: ToUnicodeMap = new Map();
  let pageStreamsFound = 0;
  let decompressedStreams = 0;

  let cursor = 0;
  while (cursor < latin1.length) {
    const streamIdx = latin1.indexOf('stream', cursor);
    if (streamIdx === -1) break;

    // Ensure "stream" is a standalone keyword followed by newline
    const prevChar = streamIdx > 0 ? latin1[streamIdx - 1] : '\n';
    const nextChar = latin1[streamIdx + 6] ?? '';
    if (!/[\s>]/.test(prevChar) || (nextChar !== '\r' && nextChar !== '\n')) {
      cursor = streamIdx + 6;
      continue;
    }

    const endIdx = latin1.indexOf('endstream', streamIdx + 6);
    if (endIdx === -1) break;

    const dictWindow = latin1.slice(Math.max(0, streamIdx - 320), streamIdx);
    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const isImage = /\/Subtype\s*\/Image\b/.test(dictWindow);

    if (!isImage) {
      let dataStart = streamIdx + 6;
      if (latin1[dataStart] === '\r' && latin1[dataStart + 1] === '\n') dataStart += 2;
      else if (latin1[dataStart] === '\n' || latin1[dataStart] === '\r') dataStart += 1;

      const streamBytes = bytes.subarray(dataStart, endIdx);
      let decodedText = '';

      if (isFlate) {
        const inflated = await tryInflatePdfStream(streamBytes);
        if (inflated) {
          decompressedStreams += 1;
          decodedText = bytesToLatin1(inflated);
        }
      } else {
        decodedText = bytesToLatin1(streamBytes);
      }

      if (decodedText.includes('beginbfchar') || decodedText.includes('beginbfrange')) {
        parseToUnicodeCMap(decodedText, toUnicodeMap);
      } else if (decodedText.includes('BT') && decodedText.includes('ET')) {
        rawContentStreams.push(decodedText);
      }
    }

    cursor = endIdx + 9;
  }

  for (const contentStream of rawContentStreams) {
    const text = extractTextFromContentStream(
      contentStream,
      toUnicodeMap.size > 0 ? toUnicodeMap : undefined
    );
    if (text.trim()) {
      pageStreamsFound += 1;
      extractedSegments.push(text.trim());
    }
  }

  const combined = extractedSegments
    .join('\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!combined) {
    throw new Error(
      'No selectable text layer was found in this PDF (it looks like a scanned/image-only PDF). Take a screenshot/photo (.png/.jpg) of the page and upload it for 100% local Gemini Nano Multimodal OCR, or upload a .docx / .txt file.'
    );
  }

  return {
    text: combined,
    pageStreamsFound,
    decompressedStreams,
  };
}
