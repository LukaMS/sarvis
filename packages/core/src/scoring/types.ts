// Shared types of the score logic (P7.7, RUBRIC). Pure: no I/O, no model.

import type { ScoreCategory } from '../records/scoring.ts';

/** The five rated categories (everything but `overall`). */
export type RatedCategory = Exclude<ScoreCategory, 'overall'>;
export const RATED_CATEGORIES = [
  'environment',
  'animal_welfare',
  'labour',
  'human_rights',
  'politics_tax',
] as const satisfies readonly RatedCategory[];

export type Rating = 'Good' | 'Mixed' | 'Poor';
/** A category's outcome: a rating, or "not enough evidence" (never a default Mixed, RUBRIC §2). */
export type CategoryOutcome = Rating | 'not_enough_evidence';

/** RUBRIC §1: G points to Good, M middling, P points to Poor, C context (cited, never counted). */
export type Signal = 'G' | 'M' | 'P' | 'C';
/** RUBRIC §1: a decision by a court or regulator, or the company's admission of the same conduct. */
export type Finding = 'none' | 'lesser' | 'serious';
/** `score_citations.stance` (RUBRIC §6.4). */
export type Stance = 'supports_good' | 'supports_poor' | 'context';

/**
 * One stored document offered to the model for one category. Built by the evidence collector
 * (P7.16); the text is what our code fetched and stored, and the only text a quote may come from.
 */
export type EvidenceDocument = {
  /** `documents.id`. The model cites it as given. */
  id: string;
  /**
   * Which source the document belongs to, counted once per category (RUBRIC §1): one benchmark,
   * one dataset, one regulator matter, one company. Two documents with the same key are one source.
   * A company's own filings and reports have the key `company:<slug>` (COMPANY_SOURCE_PREFIX).
   */
  source: string;
  /** RUBRIC §1. `company`: anything the company wrote, filed about itself or paid for. */
  origin: 'independent' | 'company';
  /**
   * The company the document is about, when it isn't the rated company itself but one it controls
   * (RUBRIC §1: a subsidiary's conduct counts). Absent for the rated company's own.
   */
  about?: string | null;
  title: string;
  publisher?: string | null;
  url: string;
  /** Publication or decision date (`YYYY-MM-DD`), or null when unknown. */
  date: string | null;
  /** The stored text. */
  text: string;
  /**
   * The signal code gave from the rubric's tables, for structured evidence (a benchmark score, a
   * BBFAW tier, an SBTi status, a tax rate; RUBRIC §6.3). It wins over the model's. Null otherwise.
   */
  signal?: Signal | null;
  /**
   * What a person who read the document found it to be (a regulator's release). It wins over the
   * model's, and its signal is P. Never beside a `signal`.
   */
  finding?: Exclude<Finding, 'none'> | null;
};
