import React, { useRef, useState } from 'react';
import { DatabaseBackup, Download, RotateCcw, Upload } from 'lucide-react';
import type { BackupRecord, UserPublic } from '../shared/types.ts';
import { Lang, translations } from '../i18n/translations.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface BackupsViewProps {
  currentUser: UserPublic;
  lang: Lang;
  backups: BackupRecord[];
  onCreateBackup: () => Promise<void>;
  onDownloadBackup: (filename: string) => Promise<void>;
  onRestoreBackup: (params: { filename?: string; payload?: unknown }) => Promise<void>;
}

export function BackupsView({
  currentUser,
  lang,
  backups,
  onCreateBackup,
  onDownloadBackup,
  onRestoreBackup,
}: BackupsViewProps) {
  const t = translations[lang];
  const [creating, setCreating] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<{
    label: string;
    filename?: string;
    payload?: unknown;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const isSuperAdmin = currentUser.role === 'super_admin';

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      setRestoreTarget({ label: file.name, payload: parsed });
    } catch {
      // handled cleanly if invalid
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{t.backupsTitle}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.backupsSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={creating}
            onClick={async () => {
              setCreating(true);
              try {
                await onCreateBackup();
              } finally {
                setCreating(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
          >
            <DatabaseBackup className="w-4 h-4" />
            <span>{creating ? '...' : t.createBackupNow}</span>
          </button>

          {isSuperAdmin && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".json"
                onChange={handleUploadFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t.uploadBackupRestore}</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-[#081322] border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">{t.timestamp}</th>
                <th className="px-4 py-3 text-start font-semibold">{t.backupReason}</th>
                <th className="px-4 py-3 text-start font-semibold">{t.actor}</th>
                <th className="px-4 py-3 text-start font-semibold">{t.backupCounts}</th>
                <th className="px-4 py-3 text-start font-semibold">{t.backupSize}</th>
                <th className="px-4 py-3 text-end font-semibold">{t.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {backups.map((b) => (
                <tr key={b.filename}>
                  <td className="px-4 py-3 font-mono-tabular text-slate-900 dark:text-white font-medium">
                    {b.createdAt}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-slate-600 dark:text-slate-300">
                    {b.reason}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{b.createdBy}</td>
                  <td className="px-4 py-3 font-mono-tabular text-slate-500 dark:text-slate-400">
                    {b.counts.activities} {lang === 'ar' ? 'حركة' : 'activities'} · {b.counts.channels}{' '}
                    {lang === 'ar' ? 'قناة' : 'channels'} · {b.counts.users}{' '}
                    {lang === 'ar' ? 'مستخدم' : 'users'}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-slate-500">
                    {(b.sizeBytes / 1024).toFixed(1)} KB
                  </td>
                  <td className="px-4 py-3 text-end">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onDownloadBackup(b.filename)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t.downloadBackup}</span>
                      </button>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            setRestoreTarget({ label: b.filename, filename: b.filename })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-amber-400/60 text-[#A67F24] dark:text-[#E5C56D] hover:bg-amber-50/40 dark:hover:bg-amber-950/20"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{t.restoreBackup}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(restoreTarget)}
        title={t.restoreConfirmTitle}
        description={`${t.restoreConfirmDesc} (${restoreTarget?.label ?? ''})`}
        confirmLabel={t.restoreBackup}
        cancelLabel={t.cancel}
        danger={false}
        loading={restoring}
        onCancel={() => setRestoreTarget(null)}
        onConfirm={async () => {
          if (!restoreTarget) return;
          setRestoring(true);
          try {
            await onRestoreBackup({
              filename: restoreTarget.filename,
              payload: restoreTarget.payload,
            });
            setRestoreTarget(null);
          } finally {
            setRestoring(false);
          }
        }}
      />
    </div>
  );
}
