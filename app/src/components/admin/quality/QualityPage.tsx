// /admin: the quality dashboard (P5.5). How complete and how fresh the catalog is, what waits for
// review, and how close the free tier is to its limits. One RPC, `admin_quality_stats`.
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchQuality, fetchScheduleAge } from '../../../lib/admin/quality';
import {
  ago,
  barPercent,
  budgetLevel,
  budgetLines,
  formatMb,
  SCHEDULE_STALE_HOURS,
  share,
  type QualityStats,
  type ScheduleAge,
} from '../../../lib/admin/qualityLogic';
import { typeCountLabel } from '../../../lib/admin/queueLogic';
import {
  AdminColors,
  AdminRadius,
  AdminTones,
  AdminType,
  type AdminTone,
} from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import {
  AdminButton,
  Badge,
  Banner,
  Card,
  ErrorPanel,
  PageHeader,
  StatusPill,
} from '../primitives';

const LEVEL_TONE: Record<'ok' | 'warn' | 'critical', AdminTone> = {
  ok: 'accent',
  warn: 'warning',
  critical: 'danger',
};

function Tile({
  id,
  label,
  value,
  sub,
}: {
  id: string;
  label: string;
  value: number;
  sub?: string;
}) {
  return (
    <View style={s.tile} testID={`quality-tile-${id}`}>
      <Text style={s.tileLabel}>{label}</Text>
      <Text style={s.tileValue} testID={`quality-tile-${id}-value`}>
        {value.toLocaleString('en-CA')}
      </Text>
      {sub ? (
        <Text style={s.small} testID={`quality-tile-${id}-share`}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

function Health({
  id,
  n,
  label,
  detail,
  href,
  onOpen,
}: {
  id: string;
  n: number;
  label: string;
  detail?: string;
  href?: string;
  onOpen: (href: string) => void;
}) {
  return (
    <View style={s.healthRow} testID={`quality-health-${id}`}>
      <Text
        style={[s.healthN, n > 0 && { color: AdminColors.warning }]}
        testID={`quality-health-${id}-n`}
      >
        {n.toLocaleString('en-CA')}
      </Text>
      <View style={s.flex1}>
        <Text style={s.body}>{label}</Text>
        {detail ? <Text style={s.small}>{detail}</Text> : null}
      </View>
      {href && n > 0 ? (
        <Pressable
          accessibilityRole="link"
          testID={`quality-health-${id}-link`}
          onPress={() => onOpen(href)}
        >
          <Text style={s.link}>Review →</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Bar({
  id,
  label,
  value,
  max,
  tone,
  right,
}: {
  id: string;
  label: string;
  value: number;
  max: number;
  tone: AdminTone;
  right: string;
}) {
  const t = AdminTones[tone];
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <View style={s.barRow} testID={`quality-bar-${id}`}>
      <Text style={s.barLabel}>{label}</Text>
      <View style={s.barTrack}>
        <View style={[s.barFill, { width: `${pct}%`, backgroundColor: t.fg }]} />
      </View>
      <Text style={s.barRight} testID={`quality-bar-${id}-value`}>
        {right}
      </Text>
    </View>
  );
}

export default function QualityPage() {
  const router = useRouter();
  const [data, setData] = useState<QualityStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [schedule, setSchedule] = useState<ScheduleAge | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    // A failed read leaves the banner out: the rest of the page doesn't depend on it.
    fetchScheduleAge().then(setSchedule, () => setSchedule(null));
    fetchQuality().then(
      (d) => {
        setData(d);
        setError(null);
        setLoading(false);
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : 'Could not load the dashboard.');
        setLoading(false);
      },
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = (href: string) => router.push(href as never);
  const header = (
    <PageHeader
      title="Quality"
      subtitle="How complete and how fresh the catalog is, and how close it is to the free-tier limits."
      testID="admin-page-quality"
      actions={
        <AdminButton
          label="Refresh"
          icon="refresh"
          variant="secondary"
          onPress={load}
          disabled={loading}
          testID="quality-refresh"
        />
      }
    />
  );

  if (error && !data) {
    return (
      <>
        {header}
        <ErrorPanel testID="quality-error" message={error} onRetry={load} />
      </>
    );
  }
  if (!data) {
    return (
      <>
        {header}
        <AdminLoading testID="quality-loading" />
      </>
    );
  }

  const c = data.coverage;
  const p = data.prices;
  const queueTotal = Object.values(data.queue).reduce((a, b) => a + b, 0);
  const priceMax = Math.max(p.d30, p.d90, p.d180, p.older, 1);

  return (
    <>
      {header}
      {schedule ? (
        schedule.stale ? (
          <View style={s.scheduleBanner}>
            <Banner
              tone="danger"
              title="Scheduled runs may have stopped"
              testID="quality-schedule-stale"
            >
              {schedule.finishedAt
                ? `The newest scheduled run finished ${schedule.label} (more than ${SCHEDULE_STALE_HOURS} hours). Follow docs/RUNBOOK.md, "Workflows were disabled".`
                : 'No scheduled run has completed. Follow docs/RUNBOOK.md, "Workflows were disabled".'}
            </Banner>
          </View>
        ) : (
          <Text style={[s.small, s.scheduleLine]} testID="quality-schedule-age">
            Newest scheduled run finished {schedule.label}.
          </Text>
        )
      ) : null}
      <View style={s.tiles} testID="quality-coverage">
        <Tile id="products" label="Active products" value={c.products} />
        <Tile
          id="brand"
          label="With a brand"
          value={c.withBrand}
          sub={share(c.withBrand, c.products)}
        />
        <Tile
          id="owner"
          label="With an owner chain"
          value={c.withOwner}
          sub={share(c.withOwner, c.products)}
        />
        <Tile
          id="category"
          label="With a category"
          value={c.withCategory}
          sub={share(c.withCategory, c.products)}
        />
        <Tile
          id="leaf"
          label="With a leaf category"
          value={c.withLeaf}
          sub={share(c.withLeaf, c.products)}
        />
        <Tile
          id="size"
          label="With a size"
          value={c.withSize}
          sub={share(c.withSize, c.products)}
        />
        <Tile
          id="leaf-size"
          label="Leaf + size"
          value={c.leafAndSize}
          sub={share(c.leafAndSize, c.products)}
        />
        <Tile
          id="leaf-owner"
          label="Leaf + owner"
          value={c.leafAndOwner}
          sub={share(c.leafAndOwner, c.products)}
        />
      </View>

      <View style={s.columns}>
        <View style={s.col}>
          <Card title="Data health" testID="quality-health">
            <Health
              id="brands-unowned"
              n={data.brandsUnowned20Plus.brands}
              label="brands on 20+ products with no owner"
              detail={`${data.brandsUnowned20Plus.products.toLocaleString('en-CA')} products`}
              href="/admin/review"
              onOpen={open}
            />
            <Health
              id="unscored"
              n={data.unscored.companies}
              label="owner companies with no approved score"
              detail={`covering ${data.unscored.products.toLocaleString('en-CA')} products (a product counts once per owner)`}
              onOpen={open}
            />
            <Health
              id="queue"
              n={queueTotal}
              label="open review queue rows"
              detail={
                Object.entries(data.queue)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, n]) => typeCountLabel(k, n))
                  .join(' · ') || undefined
              }
              href="/admin/review"
              onOpen={open}
            />
            <Health
              id="stale-prices"
              n={p.stale}
              label={`price observations not confirmed in ${data.staleDays} days`}
              detail={`${p.total.toLocaleString('en-CA')} in all, on ${p.products.toLocaleString('en-CA')} products at ${p.stores.toLocaleString('en-CA')} stores`}
              onOpen={open}
            />
          </Card>

          <Card title="Prices by age" testID="quality-prices">
            <Bar
              id="d30"
              label="30 days or less"
              value={p.d30}
              max={priceMax}
              tone="accent"
              right={p.d30.toLocaleString('en-CA')}
            />
            <Bar
              id="d90"
              label="31–90 days"
              value={p.d90}
              max={priceMax}
              tone="accent"
              right={p.d90.toLocaleString('en-CA')}
            />
            <Bar
              id="d180"
              label="91–180 days"
              value={p.d180}
              max={priceMax}
              tone="warning"
              right={p.d180.toLocaleString('en-CA')}
            />
            <Bar
              id="older"
              label="Over 180 days"
              value={p.older}
              max={priceMax}
              tone="danger"
              right={p.older.toLocaleString('en-CA')}
            />
            <Text style={s.small}>
              Age counts from the last confirmation, or the observation date when there is none.
            </Text>
          </Card>

          {data.unscored.top.length > 0 ? (
            <Card title="Unscored companies covering the most products" testID="quality-unscored">
              {data.unscored.top.map((t) => (
                <View key={t.id} style={s.healthRow} testID={`quality-unscored-${t.slug}`}>
                  <Text style={[s.body, s.flex1]} numberOfLines={1}>
                    {t.name}
                  </Text>
                  <Text style={s.small}>{t.products.toLocaleString('en-CA')} products</Text>
                </View>
              ))}
            </Card>
          ) : null}
        </View>

        <View style={s.col}>
          <Card title="Free-tier budget" testID="quality-budget">
            {budgetLines(data.budget).map((l) => {
              const level = budgetLevel(l.bytes, l);
              return (
                <View key={l.key} style={s.budget} testID={`quality-budget-${l.key}`}>
                  <View style={s.budgetHead}>
                    <Text style={s.body}>{l.label}</Text>
                    <Badge
                      label={level === 'ok' ? 'ok' : level}
                      tone={LEVEL_TONE[level]}
                      testID={`quality-budget-${l.key}-level`}
                    />
                  </View>
                  <View style={s.barTrack}>
                    <View
                      style={[
                        s.barFill,
                        {
                          width: `${barPercent(l.bytes, l.limitMb)}%`,
                          backgroundColor: AdminTones[LEVEL_TONE[level]].fg,
                        },
                      ]}
                    />
                  </View>
                  <Text style={s.small} testID={`quality-budget-${l.key}-value`}>
                    {formatMb(l.bytes)} of {l.limitMb} MB · warn at {l.warnMb} MB, critical at{' '}
                    {l.criticalMb} MB
                  </Text>
                </View>
              );
            })}
            <Text style={s.label}>LARGEST TABLES</Text>
            {data.budget.largestTables.map((t) => (
              <View key={t.name} style={s.healthRow} testID={`quality-table-${t.name}`}>
                <Text style={[s.body, s.flex1]}>{t.name}</Text>
                <Text style={s.small}>{formatMb(t.bytes)}</Text>
              </View>
            ))}
            <Text style={s.label}>STORAGE BY BUCKET</Text>
            {data.budget.buckets.map((b) => (
              <View key={b.bucket} style={s.healthRow} testID={`quality-bucket-${b.bucket}`}>
                <Text style={[s.body, s.flex1]}>{b.bucket}</Text>
                <Text style={s.small}>
                  {formatMb(b.bytes)} · {b.objects.toLocaleString('en-CA')} files
                </Text>
              </View>
            ))}
          </Card>
        </View>
      </View>

      <Card title="Sources" testID="quality-sources">
        <View style={s.srcHead}>
          <Text style={[s.label, s.srcKey]}>SOURCE</Text>
          <Text style={[s.label, s.srcNum]}>PRODUCTS</Text>
          <Text style={[s.label, s.srcNum]}>BRANDS</Text>
          <Text style={[s.label, s.srcNum]}>COMPANIES</Text>
          <Text style={[s.label, s.srcNum]}>PRICES</Text>
          <Text style={[s.label, s.srcRun]}>LAST RUN</Text>
        </View>
        {data.sources.map((r) => (
          <View key={r.key} style={s.srcRow} testID={`quality-source-${r.key}`}>
            <Text style={[s.body, s.srcKey]} numberOfLines={1}>
              {r.key}
            </Text>
            <Text style={[s.small, s.srcNum]}>{r.products.toLocaleString('en-CA')}</Text>
            <Text style={[s.small, s.srcNum]}>{r.brands.toLocaleString('en-CA')}</Text>
            <Text style={[s.small, s.srcNum]}>{r.companies.toLocaleString('en-CA')}</Text>
            <Text style={[s.small, s.srcNum]}>{r.prices.toLocaleString('en-CA')}</Text>
            <View style={s.srcRun}>
              {r.lastStatus ? (
                <>
                  <StatusPill status={r.lastStatus} />
                  <Text style={s.small}>
                    {r.lastMode ? `${r.lastMode}, ` : ''}
                    {ago(r.lastFinishedAt ?? r.lastStartedAt)}
                  </Text>
                </>
              ) : (
                <Text style={s.small}>no runs</Text>
              )}
            </View>
          </View>
        ))}
        <Pressable
          accessibilityRole="link"
          testID="quality-runs-link"
          onPress={() => open('/admin/runs')}
        >
          <Text style={s.link}>All runs →</Text>
        </Pressable>
      </Card>
    </>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1 },
  scheduleBanner: { marginBottom: 16 },
  scheduleLine: { marginBottom: 12 },
  body: { ...AdminType.body, color: AdminColors.text },
  small: { ...AdminType.small, color: AdminColors.textDim },
  label: { ...AdminType.label, color: AdminColors.textFaint, marginTop: 8 },
  link: { ...AdminType.small, fontWeight: '600', color: AdminColors.accent },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 20 },
  tile: {
    minWidth: 200,
    flexGrow: 1,
    flexBasis: 200,
    backgroundColor: AdminColors.surface,
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.md,
    padding: 14,
    gap: 2,
  },
  tileLabel: { ...AdminType.small, color: AdminColors.textDim },
  tileValue: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: AdminColors.text },
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginBottom: 16,
    alignItems: 'flex-start',
  },
  col: { flexGrow: 1, flexBasis: 420, gap: 16 },
  healthRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  healthN: {
    ...AdminType.body,
    fontWeight: '700',
    minWidth: 56,
    textAlign: 'right',
    color: AdminColors.textDim,
  },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  barLabel: { ...AdminType.small, color: AdminColors.textDim, width: 110 },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: AdminColors.surface3,
    overflow: 'hidden',
  },
  barFill: { height: 8, borderRadius: 4 },
  barRight: { ...AdminType.small, color: AdminColors.text, minWidth: 40, textAlign: 'right' },
  budget: { gap: 5, marginBottom: 6 },
  budgetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  srcHead: {
    flexDirection: 'row',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: AdminColors.border,
    paddingBottom: 4,
  },
  srcRow: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 3 },
  srcKey: { flex: 1, minWidth: 120, marginTop: 0 },
  srcNum: { width: 84, textAlign: 'right', marginTop: 0 },
  srcRun: { width: 220, flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 0 },
});
