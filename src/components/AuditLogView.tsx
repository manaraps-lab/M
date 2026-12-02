import { useMemo, useState } from 'react';
import { Eye, Search, Trash2, X } from 'lucide-react';
import type { AuditLogEntry, UserPublic } from '../shared/types.ts';
import { Lang, translations } from '../i18n/translations.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface AuditLogViewProps {
  currentUser: UserPublic;
  lang: Lang;
  logs: AuditLogEntry[];
  onPurgeLogs: (beforeDate?: string) => Promise<void>;
}

export function AuditLogView({ currentUser, lang, logs, onPurgeLogs }: AuditLogViewProps) {
  const t = translations[lang];
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [inspectedLog, setInspectedLog] = useState<AuditLogEntry | null>(null);

  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeCutoff, setPurgeCutoff] = useState('');

  const actionTypes = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs) set.add(l.actionType);
    return Array.from(set).sort();
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter && l.actionType !== actionFilter) return false;
      const day = l.createdAt.slice(0, 10);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      if (q) {
        const hay = `${l.actorUsername} ${l.actorFullName} ${l.actionType} ${l.entityId} ${l.entityType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, actionFilter, fromDate, toDate]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{t.auditLogTitle}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.auditLogSubtitle}</p>
        </div>

        {currentUser.role === 'super_admin' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={purgeCutoff}
              onChange={(e) => setPurgeCutoff(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
            />
            <button
              type="button"
              onClick={() => setPurgeOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.purgeOldLogs}</span>
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'ar' ? 'بحث بالمستخدم أو رقم السجل...' : 'Search user or record ID...'}
            className="w-full ps-9 pe-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
        >
          <option value="">{lang === 'ar' ? 'كل العمليات' : 'All Action Types'}</option>
          {actionTypes.map((at) => (
            <option key={at} value={at}>
              {at}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
        />
      </div>

      {/* Logs Table */}
      <div className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[62vh]">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-[#081322] sticky top-0 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3.5 py-2.5 text-start font-semibold">{t.timestamp}</th>
                <th className="px-3.5 py-2.5 text-start font-semibold">{t.actor}</th>
                <th className="px-3.5 py-2.5 text-start font-semibold">{t.actionType}</th>
                <th className="px-3.5 py-2.5 text-start font-semibold">{t.entityId}</th>
                <th className="px-3.5 py-2.5 text-start font-semibold">{t.ipAddress}</th>
                <th className="px-3.5 py-2.5 text-end font-semibold">{t.viewDetails}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3.5 py-2.5 font-mono-tabular text-slate-500 dark:text-slate-400">
                    {log.createdAt}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {log.actorFullName}
                    </span>
                    <span className="text-slate-400 ms-1.5 font-mono-tabular">
                      ({log.actorUsername})
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 font-mono-tabular font-medium text-[#0B192C] dark:text-[#E5C56D]">
                    {log.actionType}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono-tabular text-slate-700 dark:text-slate-300">
                    {log.entityType}:{log.entityId}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono-tabular text-slate-400">
                    {log.ipAddress || '—'}
                  </td>
                  <td className="px-3.5 py-2.5 text-end">
                    {(log.beforeData || log.afterData) && (
                      <button
                        type="button"
                        onClick={() => setInspectedLog(log)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{t.viewDetails}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Diff Inspector Modal */}
      {inspectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white font-mono-tabular">
                  {inspectedLog.actionType} — {inspectedLog.entityType}:{inspectedLog.entityId}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {inspectedLog.actorFullName} · {inspectedLog.createdAt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedLog(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 overflow-auto text-xs">
              <div className="space-y-1.5">
                <p className="font-semibold text-rose-600 dark:text-rose-400">{t.beforeData}</p>
                <pre className="p-3 rounded-lg bg-slate-50 dark:bg-[#081322] border border-slate-200 dark:border-slate-800 overflow-auto max-h-96 font-mono-tabular text-[11px] leading-relaxed">
                  {inspectedLog.beforeData
                    ? JSON.stringify(inspectedLog.beforeData, null, 2)
                    : '—'}
                </pre>
              </div>
              <div className="space-y-1.5">
                <p className="font-semibold text-emerald-600 dark:text-emerald-400">{t.afterData}</p>
                <pre className="p-3 rounded-lg bg-slate-50 dark:bg-[#081322] border border-slate-200 dark:border-slate-800 overflow-auto max-h-96 font-mono-tabular text-[11px] leading-relaxed">
                  {inspectedLog.afterData
                    ? JSON.stringify(inspectedLog.afterData, null, 2)
                    : '—'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={purgeOpen}
        title={t.purgeOldLogs}
        description={
          purgeCutoff
            ? `${t.purgeConfirmDesc} (< ${purgeCutoff})`
            : t.purgeConfirmDesc
        }
        confirmLabel={t.confirm}
        cancelLabel={t.cancel}
        onCancel={() => setPurgeOpen(false)}
        onConfirm={async () => {
          await onPurgeLogs(purgeCutoff || undefined);
          setPurgeOpen(false);
        }}
      />
    </div>
  );
}
