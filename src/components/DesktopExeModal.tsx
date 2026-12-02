import React, { useEffect, useRef, useState } from 'react';
import { MonitorDown, Upload, Link2, Copy, Check, X, Download } from 'lucide-react';
import type { UserPublic } from '../shared/types.ts';
import type { Lang } from '../i18n/translations.ts';
import { api } from '../services/api.ts';

export interface DesktopExeStatus {
  available: boolean;
  source: 'local_file' | 'external_url' | 'none';
  filename?: string;
  sizeBytes?: number;
  updatedAt?: string;
  externalUrl?: string;
}

interface DesktopExeModalProps {
  open: boolean;
  lang: Lang;
  currentUser: UserPublic | null;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onStatusChanged?: (status: DesktopExeStatus) => void;
}

export function DesktopExeModal({
  open,
  lang,
  currentUser,
  onClose,
  onNotify,
  onStatusChanged,
}: DesktopExeModalProps) {
  const [status, setStatus] = useState<DesktopExeStatus>({ available: false, source: 'none' });
  const [loading, setLoading] = useState(false);
  const [externalUrl, setExternalUrl] = useState('');
  const [savingUrl, setSavingUrl] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const isSuperAdmin = currentUser?.role === 'super_admin';

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .getDesktopStatus()
      .then((res) => {
        setStatus(res);
        setExternalUrl(res.externalUrl || '');
        onStatusChanged?.(res);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, onStatusChanged]);

  if (!open) return null;

  const buildCommand = 'npm install && npm install -D electron electron-builder && npm run electron:build:win';

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(buildCommand);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      onNotify('error', lang === 'ar' ? 'تعذر نسخ الأمر' : 'Copy failed');
    }
  };

  const handleUploadExe = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await api.uploadDesktopExe(file);
      const refreshed = await api.getDesktopStatus();
      setStatus(refreshed);
      onStatusChanged?.(refreshed);
      onNotify(
        'success',
        lang === 'ar'
          ? 'تم رفع ملف التثبيت EXE وأصبح متاحاً للتحميل لجميع المستخدمين'
          : 'Windows EXE uploaded and available for all users'
      );
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUrl(true);
    try {
      await api.setDesktopExeUrl(externalUrl);
      const refreshed = await api.getDesktopStatus();
      setStatus(refreshed);
      onStatusChanged?.(refreshed);
      onNotify(
        'success',
        lang === 'ar' ? 'تم حفظ رابط تحميل برنامج Windows' : 'Windows installer URL saved'
      );
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSavingUrl(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <MonitorDown className="w-5 h-5 text-[#C59B38]" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar'
                ? 'برنامج سطح المكتب لنظام Windows (.exe)'
                : 'Windows Desktop Application (.exe)'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm max-h-[80vh] overflow-y-auto">
          {loading ? (
            <p className="text-xs text-slate-500 text-center py-6">
              {lang === 'ar' ? 'جاري التحقق من توفر المثبت...' : 'Checking installer availability...'}
            </p>
          ) : status.available ? (
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    {lang === 'ar'
                      ? 'مثبت Windows (.exe) جاهز للتحميل'
                      : 'Windows Installer (.exe) is ready'}
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 font-mono-tabular mt-0.5">
                    {status.source === 'local_file'
                      ? `${status.filename} · ${((status.sizeBytes || 0) / (1024 * 1024)).toFixed(1)} MB`
                      : status.externalUrl}
                  </p>
                </div>
                <a
                  href="/api/desktop/download"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] hover:opacity-95 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'تحميل EXE' : 'Download EXE'}</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 space-y-2.5">
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                {lang === 'ar'
                  ? 'ملف التثبيت (.exe) غير مرفوع على الخادم بعد'
                  : 'No Windows .exe installer is hosted on this server yet'}
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                {lang === 'ar'
                  ? 'يعمل هذا الخادم على بيئة Linux السحابية، ولذلك يتطلب بناء ملف التثبيت التنفيذي (NSIS .exe) تشغيل أمر البناء على جهاز Windows أو عبر GitHub Actions المرفق في المشروع (.github/workflows/build-windows-exe.yml).'
                  : 'This preview server runs on Linux; compiling the signed/NSIS Windows .exe requires running the build script on Windows or using the included GitHub Actions workflow (.github/workflows/build-windows-exe.yml).'}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <code className="flex-1 px-3 py-2 rounded-lg bg-white/90 dark:bg-[#081322] border border-amber-200 dark:border-amber-800 text-[11px] font-mono-tabular text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-nowrap">
                  {buildCommand}
                </code>
                <button
                  type="button"
                  onClick={handleCopyCommand}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-white dark:bg-[#081322] border border-amber-300 dark:border-amber-700 hover:bg-amber-100/50 shrink-0"
                >
                  {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{lang === 'ar' ? 'نسخ' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}

          {isSuperAdmin && (
            <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {lang === 'ar'
                  ? 'إعدادات المدير العام: توفير ملف EXE للموظفين'
                  : 'Super Admin: Publish Windows EXE for Team'}
              </h4>

              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#081322]">
                <div className="text-xs">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    {lang === 'ar' ? 'رفع ملف التثبيت (.exe) مباشرة للخادم' : 'Upload Built .exe Installer to Server'}
                  </p>
                  <p className="text-slate-500 mt-0.5">
                    {lang === 'ar'
                      ? 'بعد بنائه على Windows، ارفع Al-Manara-Setup-1.0.0-x64.exe ليصبح متاحاً للتحميل للجميع.'
                      : 'Upload Al-Manara-Setup-1.0.0-x64.exe so every workstation can download it directly.'}
                  </p>
                </div>
                <div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".exe"
                    onChange={handleUploadExe}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] disabled:opacity-60 whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {uploading
                        ? lang === 'ar'
                          ? 'جاري الرفع...'
                          : 'Uploading...'
                        : lang === 'ar'
                          ? 'رفع ملف .exe'
                          : 'Upload .exe'}
                    </span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveUrl} className="space-y-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'أو ربط رابط تحميل خارجي مباشر (مثل GitHub Releases)'
                    : 'Or link an external .exe download URL (e.g. GitHub Releases)'}
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
                    <input
                      type="url"
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      placeholder="https://github.com/.../Al-Manara-Setup-1.0.0-x64.exe"
                      className="w-full ps-8 pe-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingUrl}
                    className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {savingUrl ? '...' : lang === 'ar' ? 'حفظ الرابط' : 'Save URL'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
