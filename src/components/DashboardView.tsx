import { useMemo, useState } from 'react';
import {
  MediaActivity,
  MaterialType,
  formatSecondsToDuration,
} from '../shared/types.ts';
import { Lang, translations } from '../i18n/translations.ts';

interface DashboardViewProps {
  lang: Lang;
  activities: MediaActivity[];
}

type TrendGranularity = 'daily' | 'weekly' | 'monthly';
type DurationTab = 'channel' | 'correspondent' | 'type' | 'editor';

export function DashboardView({ lang, activities }: DashboardViewProps) {
  const t = translations[lang];
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [trendMode, setTrendMode] = useState<TrendGranularity>('daily');
  const [durationTab, setDurationTab] = useState<DurationTab>('channel');
  const [compareWindowDays, setCompareWindowDays] = useState<7 | 30>(7);
  const [hoveredBucket, setHoveredBucket] = useState<{ label: string; count: number; duration: string } | null>(null);

  const scoped = useMemo(() => {
    return activities.filter((a) => {
      if (fromDate && a.activityDate < fromDate) return false;
      if (toDate && a.activityDate > toDate) return false;
      return true;
    });
  }, [activities, fromDate, toDate]);

  const kpis = useMemo(() => {
    let totalDuration = 0;
    const byType: Record<MaterialType, number> = { report: 0, film: 0, rushes: 0, program: 0 };
    let completed = 0;
    let inProgress = 0;
    let postponed = 0;
    let news = 0;
    let cancelled = 0;

    for (const a of scoped) {
      totalDuration += a.durationSeconds;
      byType[a.materialType] = (byType[a.materialType] || 0) + 1;
      if (a.status === 'completed') completed++;
      else if (a.status === 'in_progress') inProgress++;
      else if (a.status === 'postponed') postponed++;
      else if (a.status === 'new') news++;
      else if (a.status === 'cancelled') cancelled++;
    }

    return {
      total: scoped.length,
      totalDurationFormatted: formatSecondsToDuration(totalDuration),
      byType,
      completed,
      inProgress,
      postponed,
      news,
      cancelled,
    };
  }, [scoped]);

  const channelBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; count: number; seconds: number }>();
    for (const a of scoped) {
      const entry = map.get(a.channelName) || { name: a.channelName, count: 0, seconds: 0 };
      entry.count++;
      entry.seconds += a.durationSeconds;
      map.set(a.channelName, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scoped]);

  const correspondentBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; count: number; seconds: number }>();
    for (const a of scoped) {
      const key = a.correspondentName || (lang === 'ar' ? 'بدون مراسل' : 'Unassigned');
      const entry = map.get(key) || { name: key, count: 0, seconds: 0 };
      entry.count++;
      entry.seconds += a.durationSeconds;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scoped, lang]);

  const editorProductivity = useMemo(() => {
    const map = new Map<string, { name: string; count: number; seconds: number; completed: number }>();
    for (const a of scoped) {
      const entry = map.get(a.createdByName) || {
        name: a.createdByName,
        count: 0,
        seconds: 0,
        completed: 0,
      };
      entry.count++;
      entry.seconds += a.durationSeconds;
      if (a.status === 'completed') entry.completed++;
      map.set(a.createdByName, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scoped]);

  const videoEditorProductivity = useMemo(() => {
    const map = new Map<string, { name: string; count: number; seconds: number }>();
    for (const a of scoped) {
      const key = a.videoEditorName || (lang === 'ar' ? 'غير محدد' : 'Unassigned');
      const entry = map.get(key) || { name: key, count: 0, seconds: 0 };
      entry.count++;
      entry.seconds += a.durationSeconds;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scoped, lang]);

  const typeBreakdown = useMemo(() => {
    const types: MaterialType[] = ['report', 'film', 'rushes', 'program'];
    return types.map((mt) => {
      const rows = scoped.filter((a) => a.materialType === mt);
      const seconds = rows.reduce((s, r) => s + r.durationSeconds, 0);
      return {
        name: t[`type_${mt}`],
        count: rows.length,
        seconds,
      };
    });
  }, [scoped, t]);

  // Timeline buckets (daily / weekly / monthly)
  const timelineBuckets = useMemo(() => {
    const map = new Map<string, { label: string; count: number; seconds: number }>();
    for (const a of scoped) {
      let bucket = a.activityDate;
      if (trendMode === 'monthly') {
        bucket = a.activityDate.slice(0, 7);
      } else if (trendMode === 'weekly') {
        const d = new Date(a.activityDate + 'T00:00:00');
        const day = d.getDay();
        const diff = d.getDate() - day;
        const startOfWeek = new Date(d.setDate(diff));
        bucket = startOfWeek.toISOString().slice(0, 10);
      }
      const existing = map.get(bucket) || { label: bucket, count: 0, seconds: 0 };
      existing.count++;
      existing.seconds += a.durationSeconds;
      map.set(bucket, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => a.label.localeCompare(b.label))
      .slice(-14);
  }, [scoped, trendMode]);

  // Period Comparison (last N days vs previous N days from latest date or today)
  const periodComparison = useMemo(() => {
    const anchor = new Date();
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const curStart = new Date(anchor);
    curStart.setDate(anchor.getDate() - (compareWindowDays - 1));
    const prevEnd = new Date(curStart);
    prevEnd.setDate(curStart.getDate() - 1);
    const prevStart = new Date(prevEnd);
    prevStart.setDate(prevEnd.getDate() - (compareWindowDays - 1));

    const curStartStr = fmt(curStart);
    const curEndStr = fmt(anchor);
    const prevStartStr = fmt(prevStart);
    const prevEndStr = fmt(prevEnd);

    const curRows = activities.filter(
      (a) => a.activityDate >= curStartStr && a.activityDate <= curEndStr
    );
    const prevRows = activities.filter(
      (a) => a.activityDate >= prevStartStr && a.activityDate <= prevEndStr
    );

    const curSecs = curRows.reduce((s, r) => s + r.durationSeconds, 0);
    const prevSecs = prevRows.reduce((s, r) => s + r.durationSeconds, 0);

    return {
      current: { count: curRows.length, seconds: curSecs, range: `${curStartStr} → ${curEndStr}` },
      previous: { count: prevRows.length, seconds: prevSecs, range: `${prevStartStr} → ${prevEndStr}` },
    };
  }, [activities, compareWindowDays]);

  const maxChannelCount = Math.max(1, ...channelBreakdown.map((c) => c.count));
  const maxCorrCount = Math.max(1, ...correspondentBreakdown.map((c) => c.count));
  const maxTimelineCount = Math.max(1, ...timelineBuckets.map((b) => b.count));

  const durationRows =
    durationTab === 'channel'
      ? channelBreakdown
      : durationTab === 'correspondent'
        ? correspondentBreakdown
        : durationTab === 'type'
          ? typeBreakdown
          : editorProductivity;

  return (
    <div className="space-y-6">
      {/* Period Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{t.navDashboard}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar'
              ? 'ملخص مباشر لحركات العمل الإعلامي والمدد الزمنية وإنتاجية الفريق'
              : 'Live operational summary of media activities, durations, and team throughput'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="text-slate-500 dark:text-slate-400">{t.fromDate}</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
          />
          <label className="text-slate-500 dark:text-slate-400">{t.toDate}</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
          />
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {t.clearFilters}
            </button>
          )}
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard label={t.kpiTotalActivities} value={kpis.total} accent />
        <KpiCard label={t.kpiTotalDuration} value={kpis.totalDurationFormatted} mono accent />
        <KpiCard label={t.kpiCompleted} value={kpis.completed} tone="emerald" />
        <KpiCard label={t.kpiInProgress} value={kpis.inProgress} tone="amber" />
        <KpiCard label={t.kpiPostponed} value={kpis.postponed} tone="slate" />
      </div>

      {/* Material Type Breakdown Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCard label={t.kpiReports} value={kpis.byType.report} />
        <KpiCard label={t.kpiFilms} value={kpis.byType.film} />
        <KpiCard label={t.kpiRushes} value={kpis.byType.rushes} />
        <KpiCard label={t.kpiPrograms} value={kpis.byType.program} />
      </div>

      {/* Charts Row 1: Channel Distribution + Correspondent Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Channel Distribution */}
        <section className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.chartByChannel}
            </h3>
            <span className="text-xs text-slate-400 font-mono-tabular">
              {channelBreakdown.length}
            </span>
          </div>

          <div className="space-y-3">
            {channelBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">{t.emptyActivities}</p>
            ) : (
              channelBreakdown.slice(0, 7).map((item) => {
                const pct = Math.round((item.count / maxChannelCount) * 100);
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.name}
                      </span>
                      <span className="font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0">
                        {item.count} · {formatSecondsToDuration(item.seconds)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded bg-[#0B192C] dark:bg-[#C59B38] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Correspondent Distribution */}
        <section className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.chartByCorrespondent}
            </h3>
            <span className="text-xs text-slate-400 font-mono-tabular">
              {correspondentBreakdown.length}
            </span>
          </div>

          <div className="space-y-3">
            {correspondentBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">{t.emptyActivities}</p>
            ) : (
              correspondentBreakdown.slice(0, 7).map((item) => {
                const pct = Math.round((item.count / maxCorrCount) * 100);
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.name}
                      </span>
                      <span className="font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0">
                        {item.count} · {formatSecondsToDuration(item.seconds)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded bg-[#1B365D] dark:bg-[#E5C56D] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Charts Row 2: Daily/Weekly/Monthly Timeline + Period Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {t.chartTrend}
              </h3>
              {hoveredBucket && (
                <p className="text-xs text-[#A67F24] dark:text-[#E5C56D] font-mono-tabular mt-0.5">
                  {hoveredBucket.label} — {hoveredBucket.count} · {hoveredBucket.duration}
                </p>
              )}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#081322]">
              {(['daily', 'weekly', 'monthly'] as TrendGranularity[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTrendMode(mode)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    trendMode === mode
                      ? 'bg-white dark:bg-[#112540] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {mode === 'daily'
                    ? t.periodDaily
                    : mode === 'weekly'
                      ? t.periodWeekly
                      : t.periodMonthly}
                </button>
              ))}
            </div>
          </div>

          {timelineBuckets.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">{t.emptyActivities}</p>
          ) : (
            <div className="pt-2">
              <div className="flex items-end gap-2 h-44 border-b border-slate-200 dark:border-slate-800 pb-2 px-1">
                {timelineBuckets.map((b) => {
                  const heightPct = Math.max(8, Math.round((b.count / maxTimelineCount) * 100));
                  return (
                    <div
                      key={b.label}
                      onMouseEnter={() =>
                        setHoveredBucket({
                          label: b.label,
                          count: b.count,
                          duration: formatSecondsToDuration(b.seconds),
                        })
                      }
                      onMouseLeave={() => setHoveredBucket(null)}
                      className="flex-1 flex flex-col items-center justify-end h-full group cursor-pointer"
                    >
                      <span className="text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400 mb-1">
                        {b.count}
                      </span>
                      <div
                        className="w-full max-w-[34px] rounded-t bg-[#0B192C] group-hover:bg-[#C59B38] dark:bg-[#1E3A5F] dark:group-hover:bg-[#C59B38] transition-colors"
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 pt-2 px-1">
                {timelineBuckets.map((b) => (
                  <span
                    key={b.label}
                    className="flex-1 text-center text-[10px] font-mono-tabular text-slate-400 truncate"
                    title={b.label}
                  >
                    {trendMode === 'monthly' ? b.label : b.label.slice(5)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Period-over-Period Comparison */}
        <section className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.chartPeriodComparison}
            </h3>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#081322]">
              {([7, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setCompareWindowDays(days)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                    compareWindowDays === days
                      ? 'bg-white dark:bg-[#112540] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 pt-2">
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#081322]">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{t.currentPeriod}</span>
                <span className="font-mono-tabular">{periodComparison.current.range}</span>
              </div>
              <div className="flex items-baseline justify-between mt-2">
                <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                  {periodComparison.current.count}
                </span>
                <span className="text-sm font-mono-tabular font-semibold text-[#A67F24] dark:text-[#E5C56D]">
                  {formatSecondsToDuration(periodComparison.current.seconds)}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#081322]">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{t.previousPeriod}</span>
                <span className="font-mono-tabular">{periodComparison.previous.range}</span>
              </div>
              <div className="flex items-baseline justify-between mt-2">
                <span className="text-2xl font-bold font-mono-tabular text-slate-700 dark:text-slate-300">
                  {periodComparison.previous.count}
                </span>
                <span className="text-sm font-mono-tabular text-slate-500 dark:text-slate-400">
                  {formatSecondsToDuration(periodComparison.previous.seconds)}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Team Productivity & Duration Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Editor & Video Editor Productivity */}
        <section className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t.chartByEditor}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                {t.colCreatedBy}
              </h4>
              <div className="space-y-2">
                {editorProductivity.map((ed) => (
                  <div
                    key={ed.name}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/80"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {ed.name}
                    </span>
                    <span className="font-mono-tabular text-slate-500 shrink-0">
                      {ed.count} · {formatSecondsToDuration(ed.seconds)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                {t.colVideoEditor}
              </h4>
              <div className="space-y-2">
                {videoEditorProductivity.map((ve) => (
                  <div
                    key={ve.name}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/80"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {ve.name}
                    </span>
                    <span className="font-mono-tabular text-slate-500 shrink-0">
                      {ve.count} · {formatSecondsToDuration(ve.seconds)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Duration Analytics Table */}
        <section className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.durationBreakdownTitle}
            </h3>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#081322]">
              {(
                [
                  ['channel', t.byChannelTab],
                  ['correspondent', t.byCorrespondentTab],
                  ['type', t.byTypeTab],
                  ['editor', t.byEditorTab],
                ] as Array<[DurationTab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDurationTab(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    durationTab === key
                      ? 'bg-white dark:bg-[#112540] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-60 overflow-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#081322] sticky top-0 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2 text-start font-semibold">#</th>
                  <th className="px-3 py-2 text-start font-semibold">{t.countLabel}</th>
                  <th className="px-3 py-2 text-end font-semibold">{t.durationLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {durationRows.map((r) => (
                  <tr key={r.name}>
                    <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                      {r.name}
                    </td>
                    <td className="px-3 py-2 font-mono-tabular text-slate-600 dark:text-slate-400">
                      {r.count}
                    </td>
                    <td className="px-3 py-2 text-end font-mono-tabular font-semibold text-[#A67F24] dark:text-[#E5C56D]">
                      {formatSecondsToDuration(r.seconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  mono = false,
  accent = false,
  tone,
}: {
  label: string;
  value: string | number;
  mono?: boolean;
  accent?: boolean;
  tone?: 'emerald' | 'amber' | 'slate';
}) {
  const valueTone =
    tone === 'emerald'
      ? 'text-emerald-700 dark:text-emerald-300'
      : tone === 'amber'
        ? 'text-amber-700 dark:text-amber-300'
        : accent
          ? 'text-[#0B192C] dark:text-[#E5C56D]'
          : 'text-slate-900 dark:text-white';

  return (
    <div className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{label}</p>
      <p className={`text-2xl font-bold mt-1.5 tabular-nums ${mono ? 'font-mono-tabular' : ''} ${valueTone}`}>
        {value}
      </p>
    </div>
  );
}
