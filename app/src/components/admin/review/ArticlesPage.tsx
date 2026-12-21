// /admin/review/articles (P7.13): the article links of one view, grouped by company, newest first.
// Selected rows are approved, rejected or hidden together after a confirm step; one link at a time can
// be retagged. Filtering and paging happen in the `admin_article_links` RPC.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  ARTICLE_PAGE_SIZE,
  ARTICLE_VIEWS,
  articleDate,
  articlesHref,
  categoryName,
  countLinks,
  decisionLines,
  DECISION_LABEL,
  fetchArticleLinks,
  retagArticle,
  retagChanged,
  reviewArticles,
  stanceName,
  STANCES,
  viewDecisions,
  type ArticleDecision,
  type ArticleLink,
  type ArticlePage,
  type ArticleView,
  type Stance,
} from '../../../lib/admin/articleReview';
import { describeResult } from '../../../lib/admin/brandReviewLogic';
import type { AdminError, DecisionResult } from '../../../lib/admin/review';
import { SCORE_CATEGORIES } from '../../../lib/admin/scoreReviewLogic';
import { AdminColors, AdminRadius, AdminType, type AdminTone } from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import { DataTable, type Column } from '../DataTable';
import { Chip, FilterBar } from '../FilterBar';
import { AdminModal } from '../Modal';
import { useToast } from '../Toast';
import { AdminButton, Badge, Banner, ErrorPanel, PageHeader } from '../primitives';

const STANCE_TONE: Record<Stance, AdminTone> = {
  good: 'accent',
  bad: 'danger',
  neutral: 'neutral',
};

const messageOf = (e: unknown) =>
  (e as Partial<AdminError>)?.message ?? (e instanceof Error ? e.message : 'Something went wrong.');

function Checkbox({
  on,
  label,
  onPress,
  testID,
}: {
  on: boolean;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      aria-checked={on}
      accessibilityLabel={label}
      hitSlop={6}
      testID={testID}
    >
      <MaterialCommunityIcons
        name={on ? 'checkbox-marked' : 'checkbox-blank-outline'}
        size={20}
        color={on ? AdminColors.accent : AdminColors.textFaint}
      />
    </Pressable>
  );
}

export default function ArticlesPage() {
  const params = useLocalSearchParams<{ company?: string; brand?: string }>();
  const companyId = params.company || null;
  const brandId = params.brand || null;
  const router = useRouter();
  const toast = useToast();
  const [view, setView] = useState<ArticleView>('review');
  const [stance, setStance] = useState<Stance | null>(null);
  const [publisher, setPublisher] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<ArticlePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [deciding, setDeciding] = useState<ArticleDecision | null>(null);
  const [retagging, setRetagging] = useState<ArticleLink | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    const n = ++latest.current;
    try {
      const d = await fetchArticleLinks(
        { view, stance, publisher, companyId, brandId, search: debounced },
        page,
      );
      if (n !== latest.current) return;
      // A selection only ever holds rows that are on the screen.
      setSelected(new Set());
      setError(null);
      // The last page can empty when its links are decided.
      if (d.rows.length === 0 && d.total > 0 && page > 0)
        setPage(Math.ceil(d.total / ARTICLE_PAGE_SIZE) - 1);
      else setData(d);
    } catch (e) {
      if (n === latest.current) setError(messageOf(e));
    }
  }, [view, stance, publisher, companyId, brandId, debounced, page]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Changes a filter: back to the first page, with nothing selected. */
  const refilter = (apply: () => void) => {
    apply();
    setPage(0);
    setSelected(new Set());
  };

  const rows = data?.rows ?? [];
  const chosen = rows.filter((r) => selected.has(r.id));
  const allOn = rows.length > 0 && chosen.length === rows.length;
  const toggle = (id: number) =>
    setSelected((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const done = async (r: DecisionResult, what: string) => {
    toast.show(describeResult(r, what), r.changed ? 'accent' : 'neutral');
    setDeciding(null);
    setRetagging(null);
    await load();
  };

  const columns: Column<ArticleLink>[] = [
    {
      key: 'select',
      header: '',
      width: 46,
      minWidth: 46,
      render: (r) => (
        <Checkbox
          on={selected.has(r.id)}
          label={`Select ${r.headline}`}
          onPress={() => toggle(r.id)}
          testID={`articles-select-${r.id}`}
        />
      ),
    },
    {
      key: 'company',
      header: 'Company',
      width: 170,
      render: (r) => (
        <View>
          <Text style={s.name} numberOfLines={2}>
            {r.company?.name ?? r.brand?.name}
          </Text>
          {r.brand ? (
            <Text style={s.small} numberOfLines={1}>
              {r.company ? `Brand: ${r.brand.name}` : 'Brand with no owner'}
            </Text>
          ) : null}
        </View>
      ),
    },
    {
      key: 'headline',
      header: 'Article',
      minWidth: 220,
      render: (r) => (
        <View style={s.article}>
          <Pressable
            onPress={() => void Linking.openURL(r.url)}
            accessibilityRole="link"
            testID={`articles-open-${r.id}`}
          >
            <Text style={s.link} numberOfLines={3}>
              {r.headline}
            </Text>
          </Pressable>
          <Text style={s.small}>
            {r.publisher} · {articleDate(r.publishedAt)}
          </Text>
        </View>
      ),
    },
    {
      key: 'tags',
      header: 'Tags',
      width: 170,
      render: (r) => (
        <View style={s.tags} testID={`articles-tags-${r.id}`}>
          <Badge label={stanceName(r.stance)} tone={STANCE_TONE[r.stance]} />
          {r.categories.length > 0 ? (
            <Text style={s.small}>{r.categories.map(categoryName).join(', ')}</Text>
          ) : null}
        </View>
      ),
    },
    {
      key: 'relevance',
      header: 'Relevance',
      width: 150,
      render: (r) => (
        <View>
          <Text style={s.body}>{r.relevance.toFixed(2)}</Text>
          <Text style={s.small} numberOfLines={2}>
            {r.model ?? 'No model'}
            {r.method === 'manual' ? ' · retagged' : ''}
          </Text>
        </View>
      ),
    },
    {
      key: 'retag',
      header: '',
      width: 96,
      minWidth: 90,
      align: 'right',
      render: (r) => (
        <AdminButton
          label="Retag"
          variant="secondary"
          onPress={() => setRetagging(r)}
          testID={`articles-retag-${r.id}`}
        />
      ),
    },
  ];

  const about = data?.subject;
  const hint = ARTICLE_VIEWS.find((v) => v.key === view)?.hint;

  return (
    <>
      <PageHeader
        title={about ? `Articles · ${about.name}` : 'Articles'}
        subtitle={hint}
        testID="admin-page-articles"
        actions={
          <View style={s.row}>
            {companyId || brandId ? (
              <AdminButton
                label="All companies"
                variant="secondary"
                onPress={() => {
                  refilter(() => setPublisher(null));
                  router.replace(articlesHref() as never);
                }}
                testID="articles-all-companies"
              />
            ) : null}
            <AdminButton
              label="Queue"
              variant="secondary"
              icon="arrow-left"
              onPress={() => router.push('/admin/review' as never)}
              testID="articles-back"
            />
          </View>
        }
      />

      <View style={s.views} accessibilityRole="tablist">
        {ARTICLE_VIEWS.map((v) => (
          <Chip
            key={v.key}
            role="tab"
            label={`${v.label} (${data?.byView[v.key] ?? 0})`}
            on={view === v.key}
            onPress={() =>
              refilter(() => {
                setView(v.key);
                setPublisher(null);
              })
            }
            testID={`articles-view-${v.key}`}
          />
        ))}
      </View>
      <FilterBar
        testID="articles-filter"
        search={search}
        onSearch={(v) => refilter(() => setSearch(v))}
        placeholder="Search headline, publisher, company"
        label="Stance"
        options={STANCES.map((x) => ({
          value: x.key,
          label: `${x.label} (${data?.byStance[x.key] ?? 0})`,
        }))}
        selected={stance}
        onSelect={(v) => refilter(() => setStance(v as Stance | null))}
      />
      {data && (data.publishers.length > 1 || publisher) ? (
        <FilterBar
          testID="articles-publisher"
          search=""
          onSearch={() => undefined}
          hideSearch
          label="Publisher"
          options={data.publishers.map((p) => ({
            value: p.publisher,
            label: `${p.publisher} (${p.n})`,
          }))}
          selected={publisher}
          onSelect={(v) => refilter(() => setPublisher(v))}
        />
      ) : null}

      {error ? (
        <ErrorPanel testID="articles-error" message={error} onRetry={() => void load()} />
      ) : !data ? (
        <AdminLoading testID="articles-loading" />
      ) : (
        <>
          {rows.length > 0 ? (
            <View style={s.bulk} testID="articles-bulk">
              <Checkbox
                on={allOn}
                label="Select every link on this page"
                onPress={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id)))}
                testID="articles-select-all"
              />
              <Text style={s.count} testID="articles-selected">
                {chosen.length > 0 ? `${chosen.length} selected` : 'Select all on this page'}
              </Text>
              {viewDecisions(view).map((d) => (
                <AdminButton
                  key={d}
                  label={DECISION_LABEL[d]}
                  variant={d === 'approve' ? 'primary' : 'danger'}
                  icon={d === 'approve' ? 'check' : d === 'hide' ? 'eye-off-outline' : 'close'}
                  disabled={chosen.length === 0}
                  onPress={() => setDeciding(d)}
                  testID={`articles-${d}`}
                />
              ))}
            </View>
          ) : null}
          <DataTable
            testID="articles-table"
            columns={columns}
            rows={rows}
            total={data.total}
            page={page}
            onPageChange={(p) => {
              setPage(p);
              setSelected(new Set());
            }}
            pageSize={ARTICLE_PAGE_SIZE}
            rowKey={(r) => String(r.id)}
            emptyTitle="No article links"
            emptyMessage={
              view === 'review'
                ? 'Nothing waits for a decision here.'
                : 'No link matches this view.'
            }
          />
        </>
      )}

      {deciding && chosen.length > 0 ? (
        <DecideDialog
          decision={deciding}
          view={view}
          links={chosen}
          onClose={() => setDeciding(null)}
          onDone={done}
        />
      ) : null}
      {retagging ? (
        <RetagDialog link={retagging} onClose={() => setRetagging(null)} onDone={done} />
      ) : null}
    </>
  );
}

function DecideDialog({
  decision,
  view,
  links,
  onClose,
  onDone,
}: {
  decision: ArticleDecision;
  view: ArticleView;
  links: ArticleLink[];
  onClose: () => void;
  onDone: (r: DecisionResult, what: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const label = DECISION_LABEL[decision];
  const past = { approve: 'Approved', reject: 'Rejected', hide: 'Hid' }[decision];

  const submit = async () => {
    setBusy(true);
    try {
      const ids = links.map((l) => l.id);
      const r = await reviewArticles(ids, decision, note.trim() || undefined);
      await onDone(r, `${past} ${countLinks(links.length)}`);
    } catch (e) {
      setErr(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible
      title={`${label} ${countLinks(links.length)}`}
      onClose={() => !busy && onClose()}
      testID="articles-confirm"
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID="articles-confirm-cancel"
          />
          <AdminButton
            label={label}
            variant={decision === 'approve' ? 'primary' : 'danger'}
            disabled={busy}
            onPress={() => void submit()}
            testID="articles-confirm-ok"
          />
        </>
      }
    >
      {decisionLines(decision, view, links).map((l) => (
        <Text key={l} style={s.body}>
          {l}
        </Text>
      ))}
      <NoteInput value={note} onChange={setNote} testID="articles-confirm-note" />
      {err ? (
        <Banner tone="danger" testID="articles-confirm-error">
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

function RetagDialog({
  link,
  onClose,
  onDone,
}: {
  link: ArticleLink;
  onClose: () => void;
  onDone: (r: DecisionResult, what: string) => Promise<void>;
}) {
  const [stance, setStance] = useState<Stance>(link.stance);
  const [categories, setCategories] = useState<string[]>(link.categories);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!retagChanged(link, stance, categories)) {
      setErr('Change the stance or a category first.');
      return;
    }
    setBusy(true);
    try {
      const r = await retagArticle(link.id, stance, categories, note.trim() || undefined);
      await onDone(r, 'Retagged and approved the article link');
    } catch (e) {
      setErr(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible
      title="Retag and approve"
      onClose={() => !busy && onClose()}
      testID="articles-retag"
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID="articles-retag-cancel"
          />
          <AdminButton
            label="Retag and approve"
            disabled={busy}
            onPress={() => void submit()}
            testID="articles-retag-save"
          />
        </>
      }
    >
      <Text style={s.body}>“{link.headline}” will be shown to users with these tags.</Text>
      <Text style={s.small}>Stance</Text>
      <View style={s.row}>
        {STANCES.map((x) => (
          <Chip
            key={x.key}
            label={x.label}
            on={stance === x.key}
            onPress={() => {
              setErr(null);
              setStance(x.key);
            }}
            testID={`articles-retag-stance-${x.key}`}
          />
        ))}
      </View>
      <Text style={s.small}>Categories</Text>
      <View style={s.row}>
        {SCORE_CATEGORIES.map((c) => (
          <Chip
            key={c.key}
            label={c.label}
            on={categories.includes(c.key)}
            onPress={() => {
              setErr(null);
              setCategories((old) =>
                old.includes(c.key) ? old.filter((k) => k !== c.key) : [...old, c.key],
              );
            }}
            testID={`articles-retag-cat-${c.key}`}
          />
        ))}
      </View>
      <NoteInput value={note} onChange={setNote} testID="articles-retag-note" />
      {err ? (
        <Banner tone="danger" testID="articles-retag-error">
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

function NoteInput({
  value,
  onChange,
  testID,
}: {
  value: string;
  onChange: (v: string) => void;
  testID: string;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder="Note (optional)"
      placeholderTextColor={AdminColors.textFaint}
      accessibilityLabel="Note"
      style={s.input}
      testID={testID}
    />
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  views: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 14 },
  bulk: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 10, paddingLeft: 14 },
  count: { ...AdminType.cell, color: AdminColors.textDim, minWidth: 150 },
  article: { gap: 2 },
  tags: { gap: 4 },
  name: { ...AdminType.cell, fontWeight: '600', color: AdminColors.text },
  body: { ...AdminType.body, color: AdminColors.text },
  small: { ...AdminType.small, color: AdminColors.textDim },
  link: { ...AdminType.cell, color: AdminColors.accent, textDecorationLine: 'underline' },
  input: {
    ...AdminType.body,
    color: AdminColors.text,
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
});
