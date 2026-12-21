// Pure helpers for the article review screen (P7.13): the shape of `admin_article_links()`, what each
// view may decide, and the confirm step's text. No Supabase import.
import { SCORE_CATEGORIES } from './scoreReviewLogic';

export type ArticleView = 'review' | 'waiting' | 'rule' | 'approved';
export type Stance = 'good' | 'bad' | 'neutral';
export type ArticleDecision = 'approve' | 'reject' | 'hide';

export interface ArticleSubject {
  id: string;
  name: string;
}

export interface ArticleLink {
  id: number;
  headline: string;
  url: string;
  publisher: string;
  publishedAt: string | null;
  /** The company the link is about, or the current owner of the brand it is about. */
  company: ArticleSubject | null;
  brand: ArticleSubject | null;
  relevance: number;
  stance: Stance;
  categories: string[];
  model: string | null;
  /** `manual` once an admin corrected the tags. */
  method: string;
  shownByRule: boolean;
}

export interface ArticlePage {
  total: number;
  byView: Record<ArticleView, number>;
  byStance: Record<Stance, number>;
  /** The biggest publishers of the view, and always the chosen one. */
  publishers: { publisher: string; n: number }[];
  subject: (ArticleSubject & { kind: 'company' | 'brand' }) | null;
  rows: ArticleLink[];
}

export interface ArticleFilter {
  view: ArticleView;
  stance: Stance | null;
  publisher: string | null;
  companyId: string | null;
  brandId: string | null;
  search: string;
}

export const ARTICLE_PAGE_SIZE = 50;

export const ARTICLE_VIEWS: { key: ArticleView; label: string; hint: string }[] = [
  { key: 'review', label: 'To review', hint: 'Tagged links that wait for a decision.' },
  {
    key: 'rule',
    label: 'Shown by rule',
    hint: 'Neutral links the rule shows without review. Hide one that doesn’t belong.',
  },
  { key: 'approved', label: 'Approved', hint: 'Links an admin approved.' },
  {
    key: 'waiting',
    label: 'Neutral, not shown',
    hint: 'Neutral links the rule doesn’t show. They need no decision.',
  },
];

export const STANCES: { key: Stance; label: string }[] = [
  { key: 'bad', label: 'Bad' },
  { key: 'good', label: 'Good' },
  { key: 'neutral', label: 'Neutral' },
];

export const stanceName = (s: Stance): string => STANCES.find((x) => x.key === s)?.label ?? s;

export const categoryName = (key: string): string =>
  SCORE_CATEGORIES.find((c) => c.key === key)?.label ?? key;

/** The bulk decisions a view offers: hiding is for shown links, rejecting for the others. */
export function viewDecisions(view: ArticleView): ArticleDecision[] {
  if (view === 'approved') return ['hide'];
  return view === 'rule' ? ['approve', 'hide'] : ['approve', 'reject'];
}

export const DECISION_LABEL: Record<ArticleDecision, string> = {
  approve: 'Approve',
  reject: 'Reject',
  hide: 'Hide',
};

export const countLinks = (n: number): string => `${n} article link${n === 1 ? '' : 's'}`;

/** What the confirm step says will happen. */
export function decisionLines(
  decision: ArticleDecision,
  view: ArticleView,
  links: Pick<ArticleLink, 'stance' | 'headline'>[],
): string[] {
  const one = links.length === 1;
  const what = one ? `“${links[0]?.headline}”` : countLinks(links.length);
  if (decision === 'approve') {
    const by = STANCES.map((s) => ({ s, n: links.filter((l) => l.stance === s.key).length }))
      .filter((x) => x.n > 0)
      .map((x) => (one ? x.s.label.toLowerCase() : `${x.n} ${x.s.label.toLowerCase()}`));
    return [
      view === 'rule'
        ? `${what} (${by.join(', ')}) will stay shown as your decision, not the rule’s.`
        : `${what} will be shown to users, tagged ${by.join(', ')}.`,
    ];
  }
  return [
    decision === 'hide'
      ? `${what} will no longer be shown to users.`
      : `${what} will not be shown to users.`,
    'This can’t be undone here: the decision stands, also when the article is found again.',
  ];
}

/** "Dec 3, 2026", or a plain statement when the publisher gave no date. */
export function articleDate(iso: string | null): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return 'No date';
  return d.toLocaleDateString('en-CA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Whether the chosen tags differ from the link’s own. */
export function retagChanged(
  link: Pick<ArticleLink, 'stance' | 'categories'>,
  stance: Stance,
  categories: string[],
): boolean {
  return (
    stance !== link.stance ||
    categories.length !== link.categories.length ||
    categories.some((c) => !link.categories.includes(c))
  );
}

/** The article list narrowed to one company or brand. */
export function articlesHref(kind?: 'company' | 'brand', id?: string): string {
  return kind && id
    ? `/admin/review/articles?${kind}=${encodeURIComponent(id)}`
    : '/admin/review/articles';
}

const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function subject(v: unknown): ArticleSubject | null {
  const id = str(obj(v).id);
  return id ? { id, name: str(obj(v).name) ?? '(no name)' } : null;
}

export function parseArticlePage(data: unknown): ArticlePage {
  const d = obj(data);
  const views = obj(d.by_view);
  const stances = obj(d.by_stance);
  const about = subject(d.subject);
  return {
    total: num(d.total),
    byView: {
      review: num(views.review),
      waiting: num(views.waiting),
      rule: num(views.rule),
      approved: num(views.approved),
    },
    byStance: { good: num(stances.good), bad: num(stances.bad), neutral: num(stances.neutral) },
    publishers: list(d.publishers).map((p) => ({
      publisher: String(obj(p).publisher ?? ''),
      n: num(obj(p).n),
    })),
    subject: about
      ? { ...about, kind: obj(d.subject).kind === 'brand' ? 'brand' : 'company' }
      : null,
    rows: list(d.rows).map((r): ArticleLink => {
      const o = obj(r);
      return {
        id: num(o.id),
        headline: str(o.headline) ?? '(no headline)',
        url: str(o.url) ?? '',
        publisher: str(o.publisher) ?? 'Unknown publisher',
        publishedAt: str(o.published_at),
        company: subject(o.company),
        brand: subject(o.brand),
        relevance: num(o.relevance),
        stance: o.stance === 'good' || o.stance === 'bad' ? o.stance : 'neutral',
        categories: list(o.categories).map(String),
        model: str(o.model),
        method: str(o.method) ?? '',
        shownByRule: o.shown_by_rule === true,
      };
    }),
  };
}
