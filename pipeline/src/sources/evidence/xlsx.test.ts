import { describe, expect, it } from 'vitest';

import { workbookOf, zipOf } from './xlsx.fixture.ts';
import { readXlsxTable, serialDate, unzipEntry } from './xlsx.ts';

const sheet = (rows: string) => `<worksheet><sheetData>${rows}</sheetData></worksheet>`;

describe('xlsx', () => {
  it('reads the first sheet as rows by column name', () => {
    const rows = [
      { id: '40015392', name: 'Fish & "Chips" <1.5°C', year: '2030', note: '' },
      { id: '40009928', name: 'Nestlé', year: 'FY2030', note: 'x' },
    ];
    expect(readXlsxTable(workbookOf(rows))).toEqual(rows);
  });

  it('reads stored files, inline strings, rich text, and gaps between cells', () => {
    const file = zipOf(
      {
        'xl/sharedStrings.xml':
          '<sst><si><t>a</t></si><si/><si><r><t>two </t></r><r><t xml:space="preserve">runs</t></r><rPh><t>no</t></rPh></si></sst>',
        'xl/worksheets/sheet1.xml': sheet(
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>c</t></is></c></row>' +
            '<row r="2"><c r="C2" t="s"><v>2</v></c></row><row r="3"><c r="A3" t="s"><v>1</v></c></row>',
        ),
      },
      0,
    );
    expect(readXlsxTable(file)).toEqual([
      { a: '', c: 'two runs' },
      { a: '', c: '' },
    ]);
  });

  it('refuses what it cannot read', () => {
    expect(() => readXlsxTable(Buffer.from('<html>blocked</html> and some more text'))).toThrow(
      /no zip directory/,
    );
    expect(() => readXlsxTable(Buffer.from(''))).toThrow(/no zip directory/);
    expect(() => readXlsxTable(zipOf({ 'a.txt': 'x' }))).toThrow(/no first sheet/);
    expect(() => readXlsxTable(zipOf({ 'xl/worksheets/sheet1.xml': sheet('') }))).toThrow(
      /no column names/,
    );
    const lost = sheet('<row r="1"><c r="A1" t="s"><v>7</v></c></row>');
    expect(() => readXlsxTable(zipOf({ 'xl/worksheets/sheet1.xml': lost }))).toThrow(/string 7/);
    expect(unzipEntry(zipOf({ 'a.txt': 'x' }), 'b.txt')).toBeNull();
  });

  it('turns a serial number into its day', () => {
    expect(serialDate('45918.041666666664')).toBe('2025-09-18');
    expect(serialDate('25569')).toBe('1970-01-01');
    expect(() => serialDate('')).toThrow(/Not an Excel date/);
    expect(() => serialDate('2025-09-18')).toThrow(/Not an Excel date/);
  });
});
