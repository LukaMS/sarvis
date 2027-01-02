// Reading GDELT's Article List (SOURCES S61) a day at a time: 192 small files with one JSON line for every
// article GDELT saw. Only the lines in English or French from an outlet in Canada, the US or the UK are kept,
// whatever company they are about, in a file per day under .cache/gdelt-gal/. The files never change, so a
// run that stopped, or one for another list of companies, doesn't download a finished day again.
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

import { NetworkError, NotFoundError, SourceResponseError } from '../../errors.ts';
import type { HttpClient } from '../../http/client.ts';
import { withRetry } from '../../http/retry.ts';
import { type OutletCountry, type Outlets, countryOf } from './outlets.ts';

const gunzipAsync = promisify(gunzip);
const gzipAsync = promisify(gzip);

export const GAL_URL = 'https://data.gdeltproject.org/gdeltv3/gal/';
export const DEFAULT_DAY_DIR = fileURLToPath(
  new URL('../../../../.cache/gdelt-gal/', import.meta.url),
);
/** GDELT writes a file in the two minutes after each quarter of an hour (S61). */
const MINUTES = ['01', '02', '16', '17', '31', '32', '46', '47'] as const;
export const FILES_PER_DAY = 24 * MINUTES.length;
/** About 6% of the files don't exist, spread over the days. Under half, the day counts as not there yet. */
export const MIN_FILES = FILES_PER_DAY / 2;
const LANGUAGES: ReadonlySet<string> = new Set(['en', 'fr']);
/** In the name of each day's file. Change it when what a line holds, or which lines are kept, changes. */
const DAY_FORMAT = 1;

/** One article, as far as Sarvis reads it. */
export interface GalLine {
  /** The file it came from: `20261210140100`. */
  file: string;
  date: string;
  url: string;
  domain: string;
  outlet: string;
  title: string;
  desc: string;
  lang: 'en' | 'fr';
  country: OutletCountry;
}

export interface GalDay {
  /** `2026-12-10` (UTC). */
  day: string;
  /** Files read, and the ones GDELT doesn't have. */
  files: number;
  missing: string[];
  /** Every line in the files, and those that aren't JSON. */
  lines: number;
  broken: number;
  /** When the day was read (ISO): the articles' `fetched_at`. */
  fetchedAt: string;
  articles: GalLine[];
}

export const fileUrl = (stamp: string): string => `${GAL_URL}${stamp}.gal.json.gz`;

/** The names of a day's files, oldest first. */
export function stampsOf(day: string): string[] {
  const date = day.replaceAll('-', '');
  return Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).flatMap((h) =>
    MINUTES.map((m) => `${date}${h}${m}00`),
  );
}

/** The lines of one file that count. */
export function readLines(
  text: string,
  file: string,
  outlets: Outlets,
): { articles: GalLine[]; lines: number; broken: number } {
  const articles: GalLine[] = [];
  let lines = 0;
  let broken = 0;
  for (const raw of text.split('\n')) {
    if (raw.trim() === '') continue;
    lines++;
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      broken++;
      continue;
    }
    const s = (key: string) => (typeof o[key] === 'string' ? (o[key] as string).trim() : '');
    if (!LANGUAGES.has(s('lang'))) continue;
    const country = countryOf(s('domain'), outlets);
    if (!country) continue;
    articles.push({
      file,
      date: s('date'),
      url: s('url'),
      domain: s('domain'),
      outlet: s('outletName'),
      title: s('title'),
      desc: s('desc'),
      lang: s('lang') as 'en' | 'fr',
      country,
    });
  }
  return { articles, lines, broken };
}

export interface ReadDayDeps {
  http: Pick<HttpClient, 'stream'>;
  outlets: () => Promise<Outlets>;
  signal?: AbortSignal;
  /** Where days are kept; null keeps none. */
  dir?: string | null;
  /** Tests set 0. */
  retryDelayMs?: number;
}

/** One file's text, or null when GDELT doesn't have it. */
async function fetchFile(stamp: string, deps: ReadDayDeps): Promise<string | null> {
  try {
    // The client retries up to the headers; this covers a body that broke off.
    return await withRetry(
      async () => {
        const res = await deps.http.stream({ url: fileUrl(stamp) });
        const chunks: Buffer[] = [];
        for await (const chunk of res.body) chunks.push(chunk as Buffer);
        try {
          return (await gunzipAsync(Buffer.concat(chunks))).toString('utf8');
        } catch (err) {
          throw new NetworkError(`Not a whole gzip file: ${fileUrl(stamp)}`, err);
        }
      },
      { maxAttempts: 3, baseDelayMs: deps.retryDelayMs ?? 1000, signal: deps.signal },
    );
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

/** Removes the kept days before `first` (a day is 8 MB). Only this module's own files match. */
export async function dropDaysBefore(first: string, dir: string | null = DEFAULT_DAY_DIR) {
  if (!dir) return;
  for (const file of await readdir(dir).catch(() => [])) {
    const day = /^(\d{4}-\d{2}-\d{2})\.v\d+\.json\.gz$/.exec(file)?.[1];
    if (day && day < first) await rm(join(dir, file), { force: true });
  }
}

/** A whole UTC day, from the disk if it was read before. Throws when GDELT has less than half its files. */
export async function readDay(day: string, deps: ReadDayDeps): Promise<GalDay> {
  const dir = deps.dir === undefined ? DEFAULT_DAY_DIR : deps.dir;
  const path = dir && join(dir, `${day}.v${DAY_FORMAT}.json.gz`);
  if (path) {
    try {
      return JSON.parse((await gunzipAsync(await readFile(path))).toString('utf8')) as GalDay;
    } catch {
      // Missing or unreadable: read it again.
    }
  }
  const outlets = await deps.outlets();
  const out: GalDay = {
    day,
    files: 0,
    missing: [],
    lines: 0,
    broken: 0,
    fetchedAt: '',
    articles: [],
  };
  for (const stamp of stampsOf(day)) {
    const text = await fetchFile(stamp, deps);
    if (text === null) {
      out.missing.push(stamp);
      continue;
    }
    const read = readLines(text, stamp, outlets);
    out.files++;
    out.lines += read.lines;
    out.broken += read.broken;
    out.articles.push(...read.articles);
  }
  out.fetchedAt = new Date().toISOString();
  if (out.files < MIN_FILES) {
    throw new SourceResponseError(
      503,
      `GDELT has ${out.files} of the ${FILES_PER_DAY} files of ${day}. Run it again later.`,
    );
  }
  if (path && dir) {
    await mkdir(dir, { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    await writeFile(tmp, await gzipAsync(Buffer.from(JSON.stringify(out), 'utf8')));
    await rename(tmp, path);
  }
  return out;
}
