import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { extractKnowledgeFile } from "../lib/dharm-document-extract.mjs";

function zip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const filename = Buffer.from(name);
    const source = Buffer.from(value);
    const compressed = deflateRawSync(source);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(0, 10);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(source.length, 22);
    header.writeUInt16LE(filename.length, 26);
    local.push(header, filename, compressed);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(8, 10);
    directory.writeUInt32LE(0, 12);
    directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(source.length, 24);
    directory.writeUInt16LE(filename.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, filename);
    offset += header.length + filename.length + compressed.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const count = Object.keys(entries).length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

test("extracts DOCX paragraph text and preserves paragraph boundaries", () => {
  const buffer = zip({ "word/document.xml": "<w:document><w:body><w:p><w:r><w:t>DHARM policy</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>" });
  const text = extractKnowledgeFile({ buffer, filename: "policy.docx" });
  assert.match(text, /DHARM policy/);
  assert.match(text, /Second paragraph/);
});

test("extracts XLSX shared-string and numeric cell values", () => {
  const buffer = zip({
    "xl/sharedStrings.xml": "<sst><si><t>Department</t></si><si><t>Engineering</t></si></sst>",
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row><c r="A2"><v>42</v></c></row></sheetData></worksheet>',
  });
  const text = extractKnowledgeFile({ buffer, filename: "staff.xlsx" });
  assert.match(text, /Department \| Engineering/);
  assert.match(text, /42/);
});

test("extracts selectable text from a simple PDF content stream", () => {
  const buffer = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Length 24 >>\nstream\nBT (Hello DHARM) Tj ET\nendstream\nendobj", "latin1");
  assert.match(extractKnowledgeFile({ buffer, filename: "guide.pdf" }), /Hello DHARM/);
});

test("rejects unsupported and scanned/image-only PDF formats safely", () => {
  assert.throws(() => extractKnowledgeFile({ buffer: Buffer.from("data"), filename: "scan.pdf" }), /valid PDF/);
  assert.throws(() => extractKnowledgeFile({ buffer: Buffer.from("%PDF-1.4\n%%EOF"), filename: "scan.pdf" }), /no selectable text/);
  assert.throws(() => extractKnowledgeFile({ buffer: Buffer.from("x"), filename: "file.exe" }), /Supported formats/);
});

test("rejects oversized file bytes before parsing", () => {
  const buffer = Buffer.alloc(12 * 1024 * 1024 + 1);
  assert.throws(() => extractKnowledgeFile({ buffer, filename: "large.txt" }), /12 MB/);
});


test("rejects ZIP entries whose local-header offset escapes the archive data region", () => {
  const buffer = zip({ "word/document.xml": "<w:document><w:body><w:p><w:r><w:t>safe</w:t></w:r></w:p></w:body></w:document>" });
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  buffer.writeUInt32LE(0xffffffff, centralOffset + 42);
  assert.throws(
    () => extractKnowledgeFile({ buffer, filename: "malformed.docx" }),
    /outside the data region/,
  );
});

test("rejects ZIP entries whose compressed payload overlaps the central directory", () => {
  const buffer = zip({ "word/document.xml": "<w:document/>" });
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  buffer.writeUInt32LE(0xffffffff, centralOffset + 20);
  assert.throws(
    () => extractKnowledgeFile({ buffer, filename: "truncated.docx" }),
    /invalid bounds/,
  );
});

test("rejects inconsistent ZIP central-directory length", () => {
  const buffer = zip({ "word/document.xml": "<w:document/>" });
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  buffer.writeUInt32LE(buffer.readUInt32LE(eocd + 12) - 1, eocd + 12);
  assert.throws(
    () => extractKnowledgeFile({ buffer, filename: "bad-directory.docx" }),
    /invalid bounds|directory length is inconsistent/,
  );
});
