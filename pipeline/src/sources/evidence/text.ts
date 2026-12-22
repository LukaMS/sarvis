// Text of a stored response, and the passages copied from it. Every evidence source reads its HTML
// through `textOfHtml`, so a passage can be found again in the stored file by the same reading.
import { SchemaValidationError } from '../../errors.ts';

/** What the passages of one row aim to stay under together (D-186). */
export const PASSAGE_TARGET_CHARS = 1000;

const NAMED: Record<string, string> = {
  nbsp: ' ',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  amp: '&',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? whole;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** Out of the text altogether: comments, scripts, styles, drawings, and an SEC filing's hidden facts. */
function visible(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|svg|head|ix:header)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/?(a|abbr|b|code|em|font|i|small|span|strong|sub|sup|u|ix:[a-z]+)\b[^>]*>/gi, '');
}

const plain = (html: string): string =>
  decodeEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

/**
 * HTML as a reader sees it: scripts, styles, comments and drawings out, inline tags joined ("18<span>/100"
 * reads "18/100"), every other tag a space, entities decoded once, whitespace collapsed.
 */
export function textOfHtml(html: string): string {
  return plain(visible(html));
}

/** The same text cut at its block tags: paragraphs, cells and headings, each word for word in it. */
export function textBlocks(html: string): string[] {
  return visible(html)
    .split(/<\/?(?:div|p|table|tr|td|th|li|ul|ol|h[1-6]|br|hr)\b[^>]*>/gi)
    .map(plain)
    .filter((t) => t !== '');
}

/** Throws unless every passage stands word for word in `text`. */
export function assertVerbatim(text: string, passages: readonly string[]): void {
  for (const p of passages) {
    if (!text.includes(p)) {
      throw new SchemaValidationError(`Not in the stored text: "${p.slice(0, 80)}"`);
    }
  }
}

/** The leading whole sentences of `text` within `max` characters; one longer sentence is cut at a word. */
export function leadingSentences(text: string, max = PASSAGE_TARGET_CHARS): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const end = Math.max(...['. ', '! ', '? '].map((s) => head.lastIndexOf(s)));
  if (end > 0) return head.slice(0, end + 1);
  const space = head.lastIndexOf(' ');
  return space > 0 ? head.slice(0, space) : head;
}
