/**
 * 100% client-side, zero-server DOCX (Word OOXML) text extractor for VeilAudit.
 * Keeps raw sensitive Word documents strictly inside browser memory.
 * Parses ZIP Central Directory locally and decompresses DEFLATE streams using
 * native Web DecompressionStream('deflate-raw') (Chrome, Edge, Safari, Firefox, Node 22+).
 */

export interface DocxExtractionResult {
  text: string;
  xmlPartsParsed: number;
}

interface ZipEntryMeta {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

function readUint16LE(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readUint32LE(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function findEndOfCentralDirectory(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (readUint32LE(view, i) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

function parseZipDirectory(bytes: Uint8Array): ZipEntryMeta[] {
  if (bytes.length < 22) {
    throw new Error('Selected file is too small to be a valid .docx archive.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEndOfCentralDirectory(bytes, view);
  if (eocdOffset === -1) {
    throw new Error('Selected file is not a valid .docx (OOXML ZIP) archive.');
  }

  const totalEntries = readUint16LE(view, eocdOffset + 10);
  const centralDirOffset = readUint32LE(view, eocdOffset + 16);
  if (centralDirOffset >= bytes.length) {
    throw new Error('Corrupted .docx ZIP directory offset.');
  }

  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntryMeta[] = [];
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries && cursor + 46 <= bytes.length; i++) {
    if (readUint32LE(view, cursor) !== CENTRAL_DIR_SIGNATURE) break;
    const compressionMethod = readUint16LE(view, cursor + 10);
    const compressedSize = readUint32LE(view, cursor + 20);
    const nameLen = readUint16LE(view, cursor + 28);
    const extraLen = readUint16LE(view, cursor + 30);
    const commentLen = readUint16LE(view, cursor + 32);
    const localHeaderOffset = readUint32LE(view, cursor + 42);

    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
    const fileName = decoder.decode(nameBytes);

    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      localHeaderOffset,
    });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

async function extractZipEntryBytes(
  bytes: Uint8Array,
  view: DataView,
  entry: ZipEntryMeta
): Promise<Uint8Array> {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > bytes.length || readUint32LE(view, offset) !== LOCAL_HEADER_SIGNATURE) {
    throw new Error(`Invalid local ZIP header for ${entry.fileName}.`);
  }

  const nameLen = readUint16LE(view, offset + 26);
  const extraLen = readUint16LE(view, offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = Math.min(bytes.length, dataStart + entry.compressedSize);
  const payload = bytes.subarray(dataStart, dataEnd);

  if (entry.compressionMethod === 0) {
    // Stored (uncompressed)
    return payload;
  }

  if (entry.compressionMethod === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream API is unavailable in this browser.');
    }
    const safeCopy = new Uint8Array(payload.byteLength);
    safeCopy.set(payload);
    const stream = new Blob([safeCopy])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    const inflated = await new Response(stream).arrayBuffer();
    return new Uint8Array(inflated);
  }

  throw new Error(`Unsupported ZIP compression method (${entry.compressionMethod}) in .docx file.`);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractReadableTextFromWordXml(xml: string): string {
  // Normalize explicit breaks/tabs/table cell boundaries before stripping tags
  const normalized = xml
    .replace(/<w:tab\b[^>]*\/>/gi, '\t')
    .replace(/<w:(?:br|cr)\b[^>]*\/>/gi, '\n')
    .replace(/<\/w:tc>/gi, '  ')
    .replace(/<\/w:tr>/gi, '\n');

  // Extract paragraph blocks when present for crisp layout preservation
  const paragraphMatches = normalized.match(/<w:p\b[\s\S]*?<\/w:p>/gi);
  if (paragraphMatches && paragraphMatches.length > 0) {
    const paragraphs: string[] = [];
    for (const p of paragraphMatches) {
      const textChunks: string[] = [];
      const tokenRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|\n|\t/gi;
      let match: RegExpExecArray | null;
      while ((match = tokenRegex.exec(p)) !== null) {
        if (match[1] !== undefined) {
          textChunks.push(decodeXmlEntities(match[1]));
        } else {
          textChunks.push(match[0]);
        }
      }
      const line = textChunks.join('').replace(/[ \t]+/g, ' ').trim();
      if (line) paragraphs.push(line);
    }
    return paragraphs.join('\n');
  }

  // Fallback for non-paragraph OOXML text runs
  const runs: string[] = [];
  const runRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
  let m: RegExpExecArray | null;
  while ((m = runRegex.exec(normalized)) !== null) {
    runs.push(decodeXmlEntities(m[1]));
  }
  return runs.join(' ').trim();
}

/**
 * Extracts readable text (including headers, main body, and footers) from a .docx
 * ArrayBuffer strictly inside browser RAM. Zero network requests are ever made.
 */
export async function extractTextFromDocxBuffer(
  buffer: ArrayBuffer
): Promise<DocxExtractionResult> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = parseZipDirectory(bytes);

  const headerEntries = entries
    .filter((e) => /^word\/header\d*\.xml$/i.test(e.fileName))
    .sort((a, b) => a.fileName.localeCompare(b.fileName));
  const bodyEntry = entries.find((e) => /^word\/document\.xml$/i.test(e.fileName));
  const footerEntries = entries
    .filter((e) => /^word\/footer\d*\.xml$/i.test(e.fileName))
    .sort((a, b) => a.fileName.localeCompare(b.fileName));

  const orderedParts = [
    ...headerEntries,
    ...(bodyEntry ? [bodyEntry] : []),
    ...footerEntries,
  ];

  if (orderedParts.length === 0) {
    throw new Error('Could not find word/document.xml inside this .docx file.');
  }

  const decoder = new TextDecoder('utf-8');
  const sections: string[] = [];
  let xmlPartsParsed = 0;

  for (const part of orderedParts) {
    const rawXmlBytes = await extractZipEntryBytes(bytes, view, part);
    const xml = decoder.decode(rawXmlBytes);
    const extracted = extractReadableTextFromWordXml(xml);
    if (extracted.trim()) {
      sections.push(extracted.trim());
      xmlPartsParsed += 1;
    }
  }

  const combined = sections
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!combined) {
    throw new Error(
      'No readable text was found inside this .docx file (it may only contain embedded images).'
    );
  }

  return {
    text: combined,
    xmlPartsParsed,
  };
}
