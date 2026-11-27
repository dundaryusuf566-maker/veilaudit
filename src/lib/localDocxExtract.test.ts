import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { extractTextFromDocxBuffer } from './localDocxExtract';

interface ZipFileSpec {
  name: string;
  content: string;
  compress: boolean;
}

function buildTestZipBuffer(files: ZipFileSpec[]): ArrayBuffer {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const rawBytes = encoder.encode(file.content);
    const payload = file.compress ? new Uint8Array(deflateRawSync(rawBytes)) : rawBytes;
    const method = file.compress ? 8 : 0;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, payload);
    centralChunks.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  const centralDirSize = centralChunks.reduce((sum, c) => sum + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + centralDirSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of [...localChunks, ...centralChunks, eocd]) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out.buffer;
}

test('extractTextFromDocxBuffer extracts DEFLATE-compressed Turkish & English DOCX with headers and footers', async () => {
  const docxBuffer = buildTestZipBuffer([
    {
      name: 'word/header1.xml',
      compress: true,
      content:
        '<?xml version="1.0" encoding="UTF-8"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Kuzey Yıldızı Teknoloji A.Ş. &amp; Ortakları</w:t></w:r></w:p></w:hdr>',
    },
    {
      name: 'word/document.xml',
      compress: true,
      content:
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>KİRA SÖZLEŞMESİ</w:t></w:r></w:p><w:p><w:r><w:t>Kiracı: Ahmet Yılmaz (TCKN: 12345678901)</w:t></w:r></w:p><w:p><w:r><w:t>Aylık Kira Bedeli: ₺42.500</w:t></w:r></w:p></w:body></w:document>',
    },
    {
      name: 'word/footer1.xml',
      compress: false,
      content:
        '<?xml version="1.0" encoding="UTF-8"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Gizli Belge &#8212; Sayfa 1</w:t></w:r></w:p></w:ftr>',
    },
  ]);

  const res = await extractTextFromDocxBuffer(docxBuffer);
  assert.equal(res.xmlPartsParsed, 3);
  assert.ok(res.text.includes('Kuzey Yıldızı Teknoloji A.Ş. & Ortakları'));
  assert.ok(res.text.includes('Kiracı: Ahmet Yılmaz (TCKN: 12345678901)'));
  assert.ok(res.text.includes('₺42.500'));
  assert.ok(res.text.includes('Gizli Belge — Sayfa 1'));
});

test('extractTextFromDocxBuffer rejects non-ZIP buffers cleanly', async () => {
  const invalid = new TextEncoder().encode('This is plain text, not a docx zip archive.').buffer;
  await assert.rejects(() => extractTextFromDocxBuffer(invalid), /not a valid \.docx/i);
});
