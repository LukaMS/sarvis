// A small reader for the tables registers publish as .xlsx: the first sheet of a workbook, its first
// row as the column names. An .xlsx is a zip of XML files, which node:zlib can open, so this needs no
// dependency (D-198). It reads values only: no formulas, styles or dates (a date is its serial number,
// see `serialDate`), no zip64 and no encryption.
import { inflateRawSync } from 'node:zlib';

import { SchemaValidationError } from '../../errors.ts';
import { decodeEntities } from './text.ts';

/** The most one file inside the workbook may unpack to. SBTi's largest is 16 MB. */
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;

const bad = (why: string) => new SchemaValidationError(`Not a readable .xlsx file: ${why}.`);

/** One file of a zip archive, or null when it isn't in there. */
export function unzipEntry(zip: Buffer, name: string): Buffer | null {
  // The end record is the last 22 bytes, or earlier when the archive ends in a comment.
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw bad('no zip directory');
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) {
      throw bad('a broken zip directory');
    }
    const nameLength = zip.readUInt16LE(at + 28);
    if (zip.toString('utf8', at + 46, at + 46 + nameLength) === name) {
      const method = zip.readUInt16LE(at + 10);
      const size = zip.readUInt32LE(at + 20);
      const local = zip.readUInt32LE(at + 42);
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const packed = zip.subarray(from, from + size);
      if (method === 0) return packed;
      if (method !== 8) throw bad(`compression method ${method}`);
      return inflateRawSync(packed, { maxOutputLength: MAX_UNPACKED_BYTES });
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

/** The text of a string item: its runs joined, without the phonetic guide some have. */
const textOf = (xml: string): string =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)]
    .map((m) => decodeEntities(m[1] as string))
    .join('');

/** The rows of the first sheet, each as column name → value. An empty cell is an empty string. */
export function readXlsxTable(file: Buffer): Record<string, string>[] {
  const sheet = unzipEntry(file, 'xl/worksheets/sheet1.xml')?.toString('utf8');
  if (!sheet) throw bad('no first sheet');
  const strings = [
    ...(unzipEntry(file, 'xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(
      /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g,
    ),
  ].map((m) => textOf(m[1] ?? ''));

  const valueOf = (attributes: string, xml: string): string => {
    const type = /\bt="(\w+)"/.exec(attributes)?.[1] ?? 'n';
    if (type === 'inlineStr') return textOf(xml);
    const v = /<v>([^<]*)<\/v>/.exec(xml)?.[1];
    if (v === undefined) return '';
    if (type === 's') {
      const text = strings[Number(v)];
      if (text === undefined) throw bad(`string ${v} is missing`);
      return text;
    }
    // Numbers are written as "4.0015392E7" and "2030.0".
    return type === 'n' ? String(Number(v)) : decodeEntities(v);
  };

  const rows: Map<string, string>[] = [];
  for (const r of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = new Map<string, string>();
    for (const c of (r[1] as string).matchAll(
      /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      cells.set(c[1] as string, valueOf(c[2] as string, c[3] ?? ''));
    }
    rows.push(cells);
  }
  const [head, ...body] = rows;
  const columns = [...(head ?? [])].filter(([, name]) => name !== '');
  if (columns.length === 0) throw bad('no column names');
  return body.map((cells) =>
    Object.fromEntries(columns.map(([letter, name]) => [name, cells.get(letter) ?? ''])),
  );
}

/** The day an Excel serial number stands for, as `YYYY-MM-DD`. */
export function serialDate(serial: string): string {
  const n = Number(serial);
  // 25,569 is 1970-01-01; the upper end is the year 2100.
  if (serial === '' || !(n >= 25569 && n < 73051)) {
    throw new SchemaValidationError(`Not an Excel date: "${serial}".`);
  }
  return new Date((Math.floor(n) - 25569) * 86_400_000).toISOString().slice(0, 10);
}
