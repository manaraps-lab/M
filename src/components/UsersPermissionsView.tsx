import React, { useState } from 'react';
import { UserPlus, Shield, Power, Trash2, Pencil, X, Check } from 'lucide-react';
import {
  Channel,
  MATERIAL_TYPES,
  MaterialType,
  UserPermissions,
  UserPublic,
  UserRole,
  defaultPermissionsForRole,
} from '../shared/types.ts';
import { Lang, TranslationKey, translations } from '../i18n/translations.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface UsersPermissionsViewProps {
  currentUser: UserPublic;
  lang: Lang;
  users: UserPublic[];
  channels: Channel[];
  onCreateUser: (payload: Record<string, unknown>) => Promise<void>;
  onUpdateUser: (id: number, payload: Record<string, unknown>) => Promise<void>;
  onDeleteUser: (id: number) => Promise<void>;
}

const PERMISSION_KEYS: Array<{ key: keyof Omit<UserPermissions, 'allowedChannels' | 'allowedMaterialTypes'>; labelKey: TranslationKey }> = [
  { key: 'canViewAllActivities', labelKey: 'permCanViewAll' },
  { key: 'canCreateActivity', labelKey: 'permCanCreate' },
  { key: 'canEditOwnActivity', labelKey: 'permCanEditOwn' },
  { key: 'canEditAllActivities', labelKey: 'permCanEditAll' },
  { key: 'canDeleteOwnActivity', labelKey: 'permCanDeleteOwn' },
  { key: 'canDeleteAllActivities', labelKey: 'permCanDeleteAll' },
  { key: 'canManageChannels', labelKey: 'permCanManageChannels' },
  { key: 'canManageCorrespondents', labelKey: 'permCanManageCorrespondents' },
  { key: 'canViewReports', labelKey: 'permCanViewReports' },
  { key: 'canExportData', labelKey: 'permCanExport' },
  { key: 'canImportData', labelKey: 'permCanImport' },
  { key: 'canViewAuditLog', labelKey: 'permCanViewAudit' },
  { key: 'canManageBackups', labelKey: 'permCanManageBackups' },
];

export function UsersPermissionsView({
  currentUser,
  lang,
  users,
  channels,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
}: UsersPermissionsViewProps) {
  const t = translations[lang];

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserPublic | null>(null);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('admin');
  const [permissions, setPermissions] = useState<UserPermissions>(defaultPermissionsForRole('admin'));
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<UserPublic | null>(null);

  const openCreateModal = () => {
    setEditingUser(null);
    setUsername('');
    setFullName('');
    setPassword('');
    setRole('admin');
    setPermissions(defaultPermissionsForRole('admin'));
    setModalOpen(true);
  };

  const openEditModal = (u: UserPublic) => {
    setEditingUser(u);
    setUsername(u.username);
    setFullName(u.fullName);
    setPassword('');
    setRole(u.role);
    setPermissions({ ...u.permissions });
    setModalOpen(true);
  };

  const applyPresetLimitedAdmin = () => {
    setRole('admin');
    setPermissions({
      ...defaultPermissionsForRole('admin'),
      canDeleteAllActivities: false,
      canDeleteOwnActivity: false,
      canManageChannels: false,
      canManageCorrespondents: false,
      canImportData: false,
      canViewAuditLog: false,
      canManageBackups: false,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingUser) {
        await onUpdateUser(editingUser.id, {
          fullName: fullName.trim(),
          role,
          permissions,
          newPassword: password.trim() || undefined,
        });
      } else {
        await onCreateUser({
          username: username.trim(),
          fullName: fullName.trim(),
          password,
          role,
          permissions,
        });
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const togglePermFlag = (key: keyof Omit<UserPermissions, 'allowedChannels' | 'allowedMaterialTypes'>) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAllowedChannel = (channelId: number) => {
    setPermissions((prev) => {
      const exists = prev.allowedChannels.includes(channelId);
      return {
        ...prev,
        allowedChannels: exists
          ? prev.allowedChannels.filter((id) => id !== channelId)
          : [...prev.allowedChannels, channelId],
      };
    });
  };

  const toggleAllowedMaterialType = (mt: MaterialType) => {
    setPermissions((prev) => {
      const exists = prev.allowedMaterialTypes.includes(mt);
      return {
        ...prev,
        allowedMaterialTypes: exists
          ? prev.allowedMaterialTypes.filter((x) => x !== mt)
          : [...prev.allowedMaterialTypes, mt],
      };
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{t.usersMgmtTitle}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.permScopeHint}</p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] hover:opacity-95 whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          <span>{t.addUserBtn}</span>
        </button>
      </div>

      <div className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-[#081322] border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">{t.fullName}</th>
                <th className="px-4 py-3 text-start font-semibold">{t.username}</th>
                <th className="px-4 py-3 text-start font-semibold">{lang === 'ar' ? 'الدور' : 'Role'}</th>
                <th className="px-4 py-3 text-start font-semibold">{lang === 'ar' ? 'نطاق الصلاحيات' : 'Permissions Scope'}</th>
                <th className="px-4 py-3 text-start font-semibold">{t.colStatus}</th>
                <th className="px-4 py-3 text-start font-semibold">{lang === 'ar' ? 'آخر دخول' : 'Last Login'}</th>
                <th className="px-4 py-3 text-end font-semibold">{t.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {users.map((u) => {
                const enabledCount = PERMISSION_KEYS.filter((p) => u.permissions[p.key]).length;
                const scopeNote =
                  u.role === 'super_admin'
                    ? lang === 'ar'
                      ? 'تحكم كامل بالنظام'
                      : 'Full system access'
                    : `${enabledCount}/${PERMISSION_KEYS.length} · ${
                        u.permissions.allowedChannels.length > 0
                          ? `${u.permissions.allowedChannels.length} ${lang === 'ar' ? 'قنوات' : 'channels'}`
                          : lang === 'ar'
                            ? 'كل القنوات'
                            : 'All channels'
                      }`;

                return (
                  <tr key={u.id} className={!u.isActive ? 'opacity-60' : ''}>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {u.fullName}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-600 dark:text-slate-300">
                      {u.username}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      <span
                        className={
                          u.role === 'super_admin'
                            ? 'text-[#A67F24] dark:text-[#E5C56D]'
                            : u.role === 'admin'
                              ? 'text-sky-700 dark:text-sky-300'
                              : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {t[`role_${u.role}`]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400">{scopeNote}</td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          u.isActive
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-rose-500 font-medium'
                        }
                      >
                        {u.isActive ? t.statusActive : t.statusDisabled}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-500 dark:text-slate-400">
                      {u.lastLoginAt || '—'}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          title={t.editPermissions}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {u.id !== currentUser.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => onUpdateUser(u.id, { isActive: !u.isActive })}
                              className="p-1.5 rounded text-slate-500 hover:text-amber-600"
                              title={u.isActive ? t.disable : t.enable}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-600"
                              title={t.delete}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit User & Permissions Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-[#C59B38]" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {editingUser ? t.editPermissions : t.addUserBtn}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="overflow-y-auto p-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {t.username}
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingUser)}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] disabled:opacity-60 font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {t.fullName}
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'ar' ? 'نوع الحساب' : 'Account Role'}
                  </label>
                  <select
                    value={role}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setRole(nextRole);
                      setPermissions(defaultPermissionsForRole(nextRole));
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
                  >
                    <option value="super_admin">{t.role_super_admin}</option>
                    <option value="admin">{t.role_admin}</option>
                    <option value="editor">{t.role_editor}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {editingUser ? t.newPasswordOptional : t.password}
                  </label>
                  <input
                    type="password"
                    required={!editingUser}
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
                  />
                </div>
              </div>

              {role !== 'super_admin' && (
                <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t.permMatrixTitle}
                    </h4>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={applyPresetLimitedAdmin}
                        className="px-2.5 py-1 text-xs rounded-md border border-[#C59B38]/60 text-[#A67F24] dark:text-[#E5C56D] hover:bg-amber-50/40 dark:hover:bg-amber-950/20"
                      >
                        {lang === 'ar' ? 'قالب: أدمن بصلاحية محددة' : 'Preset: Restricted Admin'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPermissions(defaultPermissionsForRole(role))}
                        className="px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700"
                      >
                        {lang === 'ar' ? 'استعادة الافتراضي' : 'Reset Default'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {PERMISSION_KEYS.map(({ key, labelKey }) => (
                      <label
                        key={key}
                        className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#081322] cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={permissions[key]}
                          onChange={() => togglePermFlag(key)}
                          className="rounded border-slate-300"
                        />
                        <span className="text-slate-800 dark:text-slate-200">{t[labelKey]}</span>
                      </label>
                    ))}
                  </div>

                  {/* Channel Scope Restriction */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {t.permAllowedChannels}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {channels.map((ch) => {
                        const checked = permissions.allowedChannels.includes(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => toggleAllowedChannel(ch.id)}
                            className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                              checked
                                ? 'border-[#C59B38] bg-[#C59B38]/15 text-[#A67F24] dark:text-[#E5C56D] font-semibold'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {ch.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Material Type Restriction */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {t.permAllowedTypes}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {MATERIAL_TYPES.map((mt) => {
                        const checked = permissions.allowedMaterialTypes.includes(mt);
                        return (
                          <button
                            key={mt}
                            type="button"
                            onClick={() => toggleAllowedMaterialType(mt)}
                            className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                              checked
                                ? 'border-[#C59B38] bg-[#C59B38]/15 text-[#A67F24] dark:text-[#E5C56D] font-semibold'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {t[`type_${mt}`]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? t.saving : t.save}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.confirmDeleteTitle}
        description={`${t.delete}: ${deleteTarget?.fullName ?? ''} (${deleteTarget?.username ?? ''})`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await onDeleteUser(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
