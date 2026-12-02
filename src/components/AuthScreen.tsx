import React, { useState } from 'react';
import { Globe, Moon, Sun, Lock, UserCheck, ShieldCheck, MonitorDown } from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';
import { Lang, translations } from '../i18n/translations.ts';
import { api } from '../services/api.ts';
import type { UserPublic } from '../shared/types.ts';

interface AuthScreenProps {
  initialized: boolean;
  lang: Lang;
  darkMode: boolean;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: UserPublic) => void;
  onOpenExeModal?: () => void;
  exeAvailable?: boolean;
}

export function AuthScreen({
  initialized,
  lang,
  darkMode,
  onToggleLang,
  onToggleTheme,
  onAuthenticated,
  onOpenExeModal,
  exeAvailable = false,
}: AuthScreenProps) {
  const t = translations[lang];

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [seedSample, setSeedSample] = useState(true);
  const [samplePassword, setSamplePassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      if (!initialized) {
        const res = await api.setup({
          username: username.trim(),
          fullName: fullName.trim(),
          password,
          seedSample,
          samplePassword: samplePassword.trim() || undefined,
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await api.login(username.trim(), password);
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setErrorMsg((err as Error).message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-[#07111E] text-slate-900 dark:text-slate-100">
      {/* Editorial Newsroom Split Panel */}
      <div className="relative lg:w-[48%] min-h-[260px] lg:min-h-screen bg-[#0B192C] overflow-hidden flex flex-col justify-between p-8 lg:p-12 text-white">
        {!imgFailed && (
          <img
            src="/src/assets/images/login_newsroom_backdrop_1796236211429.jpg"
            alt={t.brandName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-left opacity-35"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#07111E] via-[#0B192C]/80 to-[#0B192C]/70"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark className="w-10 h-10 shrink-0" />
            <div>
              <h2 className="text-lg font-bold tracking-tight text-white">{t.brandName}</h2>
              <p className="text-xs text-[#E5C56D]">{t.systemSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-white border border-white/15 transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{t.switchLang}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center justify-center p-2 rounded-lg bg-white/10 hover:bg-white/15 text-white border border-white/15 transition-colors"
              aria-label={darkMode ? t.lightMode : t.darkMode}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="relative z-10 max-w-lg my-8 lg:my-0">
          <p className="text-xs font-medium text-[#E5C56D] mb-2">
            {lang === 'ar' ? 'مركز عمليات الأخبار والبث' : 'Broadcast & Newsroom Operations'}
          </p>
          <h1 className="text-2xl lg:text-4xl font-bold text-white leading-tight text-balance mb-4">
            {lang === 'ar'
              ? 'توثيق مركزي فوري لحركات العمل الإعلامي والمونتاج'
              : 'Centralized Real-Time Media Activity & Newsroom Ledger'}
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            {lang === 'ar'
              ? 'إدارة متكاملة للتقارير والأفلام والرشز والبرامج مع تتبع فوري للصلاحيات، سجل تدقيق شامل، ونسخ احتياطي موثوق.'
              : 'Unified tracking for reports, documentaries, rushes, and programs with granular RBAC, full audit history, and automated snapshots.'}
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300 border-t border-white/10 pt-5">
          <span>{lang === 'ar' ? 'تحديث لحظي متعدد المستخدمين' : 'Multi-user Live Sync'}</span>
          <span aria-hidden="true">·</span>
          <span>{lang === 'ar' ? 'صلاحيات دقيقة على الخادم' : 'Server-Enforced RBAC'}</span>
          <span aria-hidden="true">·</span>
          <span>{lang === 'ar' ? 'تصدير Excel و PDF' : 'Excel & PDF Export'}</span>
        </div>
      </div>

      {/* Form Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md">
          <div className="mb-7">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#A67F24] dark:text-[#E5C56D] mb-2">
              {initialized ? <Lock className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
              <span>{initialized ? t.brandName : t.setupTitle}</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              {initialized ? t.loginTitle : t.setupTitle}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
              {initialized ? t.loginDesc : t.setupDesc}
            </p>
          </div>

          {errorMsg && (
            <div className="mb-5 px-4 py-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.username}
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={initialized ? 'superadmin' : 'admin'}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E1E33] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#C59B38]/60"
              />
            </div>

            {!initialized && (
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.fullName}
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={lang === 'ar' ? 'المدير العام - وكالة المنارة' : 'General Director'}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E1E33] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#C59B38]/60"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.password}
              </label>
              <input
                type="password"
                required
                minLength={6}
                autoComplete={initialized ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E1E33] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#C59B38]/60"
              />
            </div>

            {!initialized && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1E33] space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seedSample}
                    onChange={(e) => setSeedSample(e.target.checked)}
                    className="mt-1 rounded border-slate-300 text-[#0B192C] focus:ring-[#C59B38]"
                  />
                  <div>
                    <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                      {t.seedSampleToggle}
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t.seedSampleNote}
                    </span>
                  </div>
                </label>

                {seedSample && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      {t.samplePasswordLabel}
                    </label>
                    <input
                      type="password"
                      minLength={6}
                      value={samplePassword}
                      onChange={(e) => setSamplePassword(e.target.value)}
                      placeholder={
                        lang === 'ar'
                          ? 'اتركه فارغاً لاستخدام نفس كلمة مرور المدير'
                          : 'Leave blank to reuse Super Admin password'
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#091526] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#C59B38]/60"
                    />
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#0B192C] hover:bg-[#152C4E] dark:bg-[#C59B38] dark:text-[#07111E] dark:hover:bg-[#d5aa45] text-white transition-colors disabled:opacity-60"
            >
              <UserCheck className="w-4 h-4" />
              <span>{submitting ? '...' : initialized ? t.signIn : t.initializeSystem}</span>
            </button>
          </form>

          {onOpenExeModal && (
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'نسخة سطح المكتب Windows' : 'Windows Desktop Edition'}
              </span>
              <button
                type="button"
                onClick={onOpenExeModal}
                className="inline-flex items-center gap-1.5 font-semibold text-[#0B192C] dark:text-[#E5C56D] hover:underline"
              >
                <MonitorDown className="w-3.5 h-3.5" />
                <span>
                  {exeAvailable
                    ? lang === 'ar'
                      ? 'تحميل البرنامج (.exe)'
                      : 'Download (.exe)'
                    : lang === 'ar'
                      ? 'خيارات تثبيت (.exe)'
                      : 'EXE Installer Info'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
