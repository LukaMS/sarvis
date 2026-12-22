// The text of a PDF, page by page, through unpdf (pdf.js without a canvas, D-199). A scanned report has
// pages without text: there is nothing to quote from it, and we don't read images.
import { extractText, getDocumentProxy } from 'unpdf';

/** pdf.js' level for errors only: its warnings about odd fonts would fill the log. */
const ERRORS_ONLY = 0;

/** One string per page, with the lines as they stand. Throws when the bytes aren't a readable PDF. */
export async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  // pdf.js takes over the buffer it is given, so it gets its own copy.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: ERRORS_ONLY });
  try {
    return (await extractText(pdf, { mergePages: false })).text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** Letters a font maps to nothing readable (private use, replacement). `\uf0b7` is Symbol's bullet. */
const UNREADABLE = /[\ue000-\uf0b6\uf0b8-\uf8ff\ufffd]/g;
/** Below this a page's words are an image: a scan often still has a signature stamp or page number. */
const MIN_CHARS_PER_PAGE = 100;

/** Whether the pages hold enough text to quote. */
export function hasText(pages: readonly string[]): boolean {
  const readable = pages.join('').replace(UNREADABLE, '').replace(/\s+/g, '');
  return readable.length >= MIN_CHARS_PER_PAGE * pages.length;
}

/** The page as one line of text: what a passage is copied from, word for word. */
export const flatPage = (page: string): string => page.replace(/\s+/g, ' ').trim();

const BULLET = /[•●▪◦○■\uf0b7]/;

/**
 * The page's paragraphs. A PDF has lines, not paragraphs, so one ends at a bullet, at a line much shorter
 * than the page's (a heading, a last line), and at a line the font made unreadable: joining the text around
 * a gap would make a sentence nobody wrote.
 */
export function paragraphsOf(page: string): string[] {
  const lines = page.split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  const lengths = lines.map((l) => l.length).sort((a, b) => a - b);
  const short = 0.6 * (lengths[Math.floor(lengths.length * 0.9)] ?? 0);
  const out: string[] = [];
  let open: string[] = [];
  const close = () => {
    if (open.length > 0) out.push(open.join(' '));
    open = [];
  };
  lines.forEach((line, i) => {
    if (line === '' || (line.match(UNREADABLE)?.length ?? 0) > 0) {
      close();
      return;
    }
    // A footnote or a numbered heading ("7 Our principles …") starts there, whatever stood before it.
    if (/^\d{1,2}(?:\.\d)*\.? \p{Lu}/u.test(line)) close();
    line.split(BULLET).forEach((part, k) => {
      if (k > 0) close();
      if (part.trim() !== '') open.push(part.trim());
    });
    if (line.length < short && /^["“(]?[\p{Lu}\d]/u.test(lines[i + 1] ?? '')) close();
  });
  close();
  return out;
}

const ABBREVIATION =
  /(?:^|[\s(])(?:Inc|Ltd|Co|Corp|No|St|Mr|Ms|Dr|vs|etc|e\.g|i\.e|U\.S|U\.K|U\.N|s|ss|art)\.$/;

/** A paragraph's sentences, each word for word in it. */
export function sentencesOf(paragraph: string): string[] {
  const out: string[] = [];
  for (const part of paragraph.split(
    /(?<=[.!?]["”’)]?|\p{Ll}[.!?]["”’)]?\d{1,2}) (?=(?:\+ )?["“(]?[\p{Lu}\d])/u,
  )) {
    const last = out[out.length - 1];
    if (last !== undefined && ABBREVIATION.test(last)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
}
