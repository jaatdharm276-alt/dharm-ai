import { inflateRawSync, inflateSync } from "node:zlib";

const MAX_ARCHIVE_BYTES = 12 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 24 * 1024 * 1024;
const MAX_ENTRIES = 2500;

function decodeXml(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    const lower = entity.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return '"';
    if (lower === "apos") return "'";
    const code = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : Number(lower.slice(1));
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}
function xmlText(xml) {
  return decodeXml(xml
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:br\b[^>]*\/>/g, "\n")
    .replace(/<\/w:p\s*>/g, "\n")
    .replace(/<[^>]+>/g, " "));
}
function readZipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_ARCHIVE_BYTES) throw new RangeError("Office file exceeds the 12 MB upload limit.");
  let eocd = -1;
  for (let i = Math.max(0, buffer.length - 65557); i <= buffer.length - 22; i++) {
    if (buffer.readUInt32LE(i) === 0x06054b50) eocd = i;
  }
  if (eocd < 0) throw new TypeError("Office document is not a valid ZIP container.");
  // Reject multi-disk archives and validate the central-directory envelope before
  // reading any attacker-controlled offsets or lengths.
  if (buffer.readUInt16LE(eocd + 4) !== 0 || buffer.readUInt16LE(eocd + 6) !== 0 ||
      buffer.readUInt16LE(eocd + 8) !== buffer.readUInt16LE(eocd + 10)) {
    throw new TypeError("Multi-disk Office ZIP archives are not supported.");
  }
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  let offset = buffer.readUInt32LE(eocd + 16);
  const centralEnd = offset + centralSize;
  if (count > MAX_ENTRIES) throw new RangeError("Office document contains too many archive entries.");
  if (offset > eocd || centralEnd > eocd || centralEnd < offset) {
    throw new TypeError("Office document ZIP directory is outside the archive.");
  }
  const entries = new Map();
  let expanded = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > centralEnd || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new TypeError("Office document ZIP directory is malformed.");
    }
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const entryEnd = offset + 46 + nameLength + extraLength + commentLength;
    if (entryEnd > centralEnd || nameLength < 1 || nameLength > 4096) {
      throw new TypeError("Office document ZIP directory entry has invalid bounds.");
    }
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    offset = entryEnd;
    expanded += uncompressedSize;
    if (expanded > MAX_EXPANDED_BYTES) throw new RangeError("Office document expands beyond the safe extraction limit.");
    if (localOffset + 30 > centralEnd || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new TypeError("Office document ZIP entry is outside the data region.");
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = start + compressedSize;
    if (start < localOffset || dataEnd < start || dataEnd > offset && dataEnd > centralEnd) {
      throw new TypeError("Office document ZIP entry data has invalid bounds.");
    }
    if (dataEnd > centralEnd || start > buffer.length) {
      throw new TypeError("Office document ZIP entry data is truncated.");
    }
    const compressed = buffer.subarray(start, dataEnd);
    let extracted;
    if (method === 0) extracted = compressed;
    else if (method === 8) extracted = inflateRawSync(compressed, { maxOutputLength: MAX_EXPANDED_BYTES });
    else continue;
    if (extracted.length !== uncompressedSize) {
      throw new TypeError("Office document ZIP entry size does not match its directory record.");
    }
    if (extracted.length > MAX_EXPANDED_BYTES) throw new RangeError("Office archive entry is too large.");
    entries.set(name, extracted.toString("utf8"));
  }
  if (offset !== centralEnd) throw new TypeError("Office document ZIP directory length is inconsistent.");
  return entries;
}
function extractDocx(buffer) {
  const entries = readZipEntries(buffer);
  const xml = entries.get("word/document.xml");
  if (!xml) throw new TypeError("DOCX document body was not found.");
  return xmlText(xml);
}
function extractXlsx(buffer) {
  const entries = readZipEntries(buffer);
  const sharedXml = entries.get("xl/sharedStrings.xml") || "";
  const shared = [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map(match => xmlText(match[1]).replace(/\s+/g, " ").trim());
  const sheets = [...entries.entries()]
    .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  if (!sheets.length) throw new TypeError("XLSX workbook contains no readable worksheets.");
  const lines = [];
  for (const [name, xml] of sheets) {
    lines.push("Worksheet: " + name.split("/").pop());
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const type = /\bt="([^"]+)"/.exec(cell[1])?.[1];
        const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cell[2])?.[1];
        const inline = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(cell[2])?.[1];
        if (type === "s" && raw !== undefined) cells.push(shared[Number(raw)] || "");
        else if (inline !== undefined) cells.push(xmlText(inline).trim());
        else if (raw !== undefined) cells.push(decodeXml(raw).trim());
      }
      if (cells.some(Boolean)) lines.push(cells.join(" | "));
    }
  }
  return lines.join("\n");
}
function decodePdfLiteral(value) {
  return value.replace(/\\([nrtbf()\\])/g, (_, c) => ({ n:"\n", r:"\r", t:"\t", b:"\b", f:"\f", "(": "(", ")": ")", "\\": "\\" }[c]))
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}
function extractPdf(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_ARCHIVE_BYTES) throw new RangeError("PDF exceeds the 12 MB upload limit.");
  const raw = buffer.toString("latin1");
  if (!raw.startsWith("%PDF-")) throw new TypeError("File is not a valid PDF.");
  const streams = [];
  const pattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of raw.matchAll(pattern)) {
    let body = Buffer.from(match[2], "latin1");
    if (/\/FlateDecode\b/.test(match[1])) {
      try { body = inflateSync(body, { maxOutputLength: MAX_EXPANDED_BYTES }); } catch { continue; }
    } else if (/\/Filter\b/.test(match[1])) continue;
    streams.push(body.toString("latin1"));
  }
  const text = [];
  for (const stream of streams) {
    for (const match of stream.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) text.push(decodePdfLiteral(match[1]));
    for (const array of stream.matchAll(/\[((?:[^\]]|\](?!\s*TJ))*)\]\s*TJ/g)) {
      for (const item of array[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)) text.push(decodePdfLiteral(item[1]));
    }
    for (const match of stream.matchAll(/<([0-9a-fA-F]{4,})>\s*Tj/g)) {
      const hex = match[1];
      let decoded = "";
      for (let i = 0; i + 3 < hex.length; i += 4) decoded += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      text.push(decoded);
    }
  }
  if (!text.length) throw new TypeError("PDF text extraction found no selectable text. Scanned/image-only PDFs need OCR and are not supported yet.");
  return text.join(" ").replace(/\s+/g, " ").trim();
}

export function extractKnowledgeFile({ buffer, filename, mimeType } = {}) {
  const name = String(filename || "").toLowerCase();
  if (!Buffer.isBuffer(buffer)) throw new TypeError("File bytes are required.");
  if (buffer.length > MAX_ARCHIVE_BYTES) throw new RangeError("File exceeds the 12 MB upload limit.");
  if (name.endsWith(".txt") || mimeType === "text/plain") return buffer.toString("utf8");
  if (name.endsWith(".md") || mimeType === "text/markdown") return buffer.toString("utf8");
  if (name.endsWith(".docx") || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return extractDocx(buffer);
  if (name.endsWith(".xlsx") || mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return extractXlsx(buffer);
  if (name.endsWith(".pdf") || mimeType === "application/pdf") return extractPdf(buffer);
  throw new TypeError("Supported formats are PDF, DOCX, XLSX, TXT and Markdown.");
}
