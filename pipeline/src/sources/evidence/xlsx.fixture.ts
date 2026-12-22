// Builds a workbook as SBTi's is built (shared strings, one sheet, deflated), for the tests.
import { deflateRawSync } from 'node:zlib';

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const letter = (i: number) => String.fromCharCode(65 + i);

/** A zip archive of these files. Checksums are left at zero: the reader doesn't use them. */
export function zipOf(files: Record<string, string>, method: 0 | 8 = 8): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const packed = method === 8 ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    locals.push(local, Buffer.from(name), packed);
    directory.push(entry, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const entries = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(entries.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, entries, end]);
}

/** A workbook with these rows; a value that reads as a number is stored as one. */
export function workbookOf(rows: readonly Record<string, string>[]): Buffer {
  const strings: string[] = [];
  const cell = (value: string, ref: string) => {
    if (value !== '' && String(Number(value)) === value) {
      return `<c r="${ref}" s="11"><v>${Number(value).toExponential().replace('e+', 'E')}</v></c>`;
    }
    if (!strings.includes(value)) strings.push(value);
    return `<c r="${ref}" s="11" t="s"><v>${strings.indexOf(value)}</v></c>`;
  };
  const columns = Object.keys(rows[0] ?? {});
  const lines = [columns, ...rows.map((r) => columns.map((c) => r[c] as string))].map(
    (values, i) =>
      `<row r="${i + 1}">${values.map((v, j) => cell(v, `${letter(j)}${i + 1}`)).join('')}<c r="Z${i + 1}" s="9"/></row>`,
  );
  return zipOf({
    'xl/sharedStrings.xml': `<sst>${strings.map((s) => (s ? `<si><t>${xml(s)}</t></si>` : '<si><t></t></si>')).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${lines.join('')}</sheetData></worksheet>`,
  });
}
