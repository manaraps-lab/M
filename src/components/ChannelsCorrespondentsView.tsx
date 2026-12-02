import React, { useState } from 'react';
import { Plus, Pencil, Trash2, Power, Check, X } from 'lucide-react';
import type { Channel, Correspondent, UserPublic } from '../shared/types.ts';
import { Lang, translations } from '../i18n/translations.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface ChannelsCorrespondentsViewProps {
  user: UserPublic;
  lang: Lang;
  channels: Channel[];
  correspondents: Correspondent[];
  onCreateChannel: (data: { name: string; nameEn: string; code: string }) => Promise<void>;
  onUpdateChannel: (id: number, data: Partial<Channel>) => Promise<void>;
  onDeleteChannel: (id: number) => Promise<void>;
  onCreateCorrespondent: (data: {
    name: string;
    nameEn: string;
    channelId: number | null;
    phone: string;
    region: string;
  }) => Promise<void>;
  onUpdateCorrespondent: (id: number, data: Partial<Correspondent>) => Promise<void>;
  onDeleteCorrespondent: (id: number) => Promise<void>;
}

export function ChannelsCorrespondentsView({
  user,
  lang,
  channels,
  correspondents,
  onCreateChannel,
  onUpdateChannel,
  onDeleteChannel,
  onCreateCorrespondent,
  onUpdateCorrespondent,
  onDeleteCorrespondent,
}: ChannelsCorrespondentsViewProps) {
  const t = translations[lang];
  const canManageCh = user.role === 'super_admin' || user.permissions.canManageChannels;
  const canManageCo = user.role === 'super_admin' || user.permissions.canManageCorrespondents;

  // Channel form
  const [chName, setChName] = useState('');
  const [chNameEn, setChNameEn] = useState('');
  const [chCode, setChCode] = useState('');
  const [editingChId, setEditingChId] = useState<number | null>(null);
  const [editChData, setEditChData] = useState({ name: '', nameEn: '', code: '' });

  // Correspondent form
  const [coName, setCoName] = useState('');
  const [coNameEn, setCoNameEn] = useState('');
  const [coChannelId, setCoChannelId] = useState('');
  const [coPhone, setCoPhone] = useState('');
  const [coRegion, setCoRegion] = useState('');
  const [editingCoId, setEditingCoId] = useState<number | null>(null);
  const [editCoData, setEditCoData] = useState({
    name: '',
    nameEn: '',
    channelId: '',
    phone: '',
    region: '',
  });

  const [deleteConfirm, setDeleteConfirm] = useState<{
    kind: 'channel' | 'correspondent';
    id: number;
    label: string;
  } | null>(null);

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chName.trim()) return;
    await onCreateChannel({ name: chName.trim(), nameEn: chNameEn.trim(), code: chCode.trim() });
    setChName('');
    setChNameEn('');
    setChCode('');
  };

  const handleAddCorrespondent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coName.trim()) return;
    await onCreateCorrespondent({
      name: coName.trim(),
      nameEn: coNameEn.trim(),
      channelId: coChannelId ? Number(coChannelId) : null,
      phone: coPhone.trim(),
      region: coRegion.trim(),
    });
    setCoName('');
    setCoNameEn('');
    setCoChannelId('');
    setCoPhone('');
    setCoRegion('');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      {/* Channels Management */}
      <section className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {t.channelsSection}
          </h2>
          <span className="text-xs font-mono-tabular text-slate-400">{channels.length}</span>
        </div>

        {canManageCh && (
          <form onSubmit={handleAddChannel} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              required
              placeholder={t.channelNameAr}
              value={chName}
              onChange={(e) => setChName(e.target.value)}
              className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
            />
            <input
              type="text"
              placeholder={t.channelNameEn}
              value={chNameEn}
              onChange={(e) => setChNameEn(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder={t.channelCode}
                value={chCode}
                onChange={(e) => setChCode(e.target.value)}
                className="w-20 px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
              />
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.create}</span>
              </button>
            </div>
          </form>
        )}

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-[#081322] border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-2.5 text-start font-semibold">{t.colChannel}</th>
                <th className="px-3 py-2.5 text-start font-semibold">{t.channelCode}</th>
                <th className="px-3 py-2.5 text-start font-semibold">{t.colStatus}</th>
                {canManageCh && <th className="px-3 py-2.5 text-end font-semibold">{t.colActions}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {channels.map((ch) => (
                <tr key={ch.id} className={!ch.isActive ? 'opacity-60' : ''}>
                  <td className="px-3 py-2.5">
                    {editingChId === ch.id ? (
                      <div className="flex flex-col gap-1">
                        <input
                          type="text"
                          value={editChData.name}
                          onChange={(e) => setEditChData({ ...editChData, name: e.target.value })}
                          className="px-2 py-1 text-xs rounded border border-[#C59B38] bg-white dark:bg-[#081322]"
                        />
                        <input
                          type="text"
                          value={editChData.nameEn}
                          onChange={(e) => setEditChData({ ...editChData, nameEn: e.target.value })}
                          className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#081322]"
                        />
                      </div>
                    ) : (
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{ch.name}</p>
                        {ch.nameEn && <p className="text-[11px] text-slate-400">{ch.nameEn}</p>}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono-tabular">
                    {editingChId === ch.id ? (
                      <input
                        type="text"
                        value={editChData.code}
                        onChange={(e) => setEditChData({ ...editChData, code: e.target.value })}
                        className="w-20 px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#081322]"
                      />
                    ) : (
                      ch.code || '—'
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`text-xs font-medium ${
                        ch.isActive
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {ch.isActive ? t.statusActive : t.statusDisabled}
                    </span>
                  </td>
                  {canManageCh && (
                    <td className="px-3 py-2.5 text-end">
                      <div className="inline-flex items-center gap-1">
                        {editingChId === ch.id ? (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                await onUpdateChannel(ch.id, editChData);
                                setEditingChId(null);
                              }}
                              className="p-1.5 rounded text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingChId(null)}
                              className="p-1.5 rounded text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingChId(ch.id);
                                setEditChData({
                                  name: ch.name,
                                  nameEn: ch.nameEn,
                                  code: ch.code,
                                });
                              }}
                              className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                              title={t.edit}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateChannel(ch.id, { isActive: !ch.isActive })}
                              className="p-1.5 rounded text-slate-500 hover:text-amber-600"
                              title={ch.isActive ? t.disable : t.enable}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteConfirm({ kind: 'channel', id: ch.id, label: ch.name })
                              }
                              className="p-1.5 rounded text-slate-400 hover:text-rose-600"
                              title={t.delete}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Correspondents Management */}
      <section className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {t.correspondentsSection}
          </h2>
          <span className="text-xs font-mono-tabular text-slate-400">{correspondents.length}</span>
        </div>

        {canManageCo && (
          <form onSubmit={handleAddCorrespondent} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder={t.correspondentNameAr}
              value={coName}
              onChange={(e) => setCoName(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
            />
            <input
              type="text"
              placeholder={t.correspondentNameEn}
              value={coNameEn}
              onChange={(e) => setCoNameEn(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
            />
            <select
              value={coChannelId}
              onChange={(e) => setCoChannelId(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
            >
              <option value="">{t.noLinkedChannel}</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder={t.region}
              value={coRegion}
              onChange={(e) => setCoRegion(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
            />
            <input
              type="text"
              placeholder={t.phone}
              value={coPhone}
              onChange={(e) => setCoPhone(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.addCorrespondent}</span>
            </button>
          </form>
        )}

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-[#081322] border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-2.5 text-start font-semibold">{t.colCorrespondent}</th>
                <th className="px-3 py-2.5 text-start font-semibold">{t.linkedChannel}</th>
                <th className="px-3 py-2.5 text-start font-semibold">{t.region}</th>
                {canManageCo && <th className="px-3 py-2.5 text-end font-semibold">{t.colActions}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {correspondents.map((co) => (
                <tr key={co.id} className={!co.isActive ? 'opacity-60' : ''}>
                  <td className="px-3 py-2.5">
                    {editingCoId === co.id ? (
                      <input
                        type="text"
                        value={editCoData.name}
                        onChange={(e) => setEditCoData({ ...editCoData, name: e.target.value })}
                        className="w-full px-2 py-1 text-xs rounded border border-[#C59B38] bg-white dark:bg-[#081322]"
                      />
                    ) : (
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{co.name}</p>
                        {co.phone && (
                          <p className="text-[11px] font-mono-tabular text-slate-400">{co.phone}</p>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {editingCoId === co.id ? (
                      <select
                        value={editCoData.channelId}
                        onChange={(e) => setEditCoData({ ...editCoData, channelId: e.target.value })}
                        className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#081322]"
                      >
                        <option value="">{t.noLinkedChannel}</option>
                        {channels.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-slate-600 dark:text-slate-300">
                        {co.channelName || '—'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {editingCoId === co.id ? (
                      <input
                        type="text"
                        value={editCoData.region}
                        onChange={(e) => setEditCoData({ ...editCoData, region: e.target.value })}
                        className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#081322]"
                      />
                    ) : (
                      <span className="text-slate-600 dark:text-slate-400">{co.region || '—'}</span>
                    )}
                  </td>
                  {canManageCo && (
                    <td className="px-3 py-2.5 text-end">
                      <div className="inline-flex items-center gap-1">
                        {editingCoId === co.id ? (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                await onUpdateCorrespondent(co.id, {
                                  name: editCoData.name,
                                  nameEn: editCoData.nameEn,
                                  channelId: editCoData.channelId ? Number(editCoData.channelId) : null,
                                  phone: editCoData.phone,
                                  region: editCoData.region,
                                });
                                setEditingCoId(null);
                              }}
                              className="p-1.5 rounded text-emerald-600"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCoId(null)}
                              className="p-1.5 rounded text-slate-400"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCoId(co.id);
                                setEditCoData({
                                  name: co.name,
                                  nameEn: co.nameEn,
                                  channelId: co.channelId ? String(co.channelId) : '',
                                  phone: co.phone,
                                  region: co.region,
                                });
                              }}
                              className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateCorrespondent(co.id, { isActive: !co.isActive })
                              }
                              className="p-1.5 rounded text-slate-500 hover:text-amber-600"
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteConfirm({
                                  kind: 'correspondent',
                                  id: co.id,
                                  label: co.name,
                                })
                              }
                              className="p-1.5 rounded text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmModal
        open={Boolean(deleteConfirm)}
        title={t.confirmDeleteTitle}
        description={`${t.delete}: ${deleteConfirm?.label ?? ''}`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={async () => {
          if (!deleteConfirm) return;
          if (deleteConfirm.kind === 'channel') {
            await onDeleteChannel(deleteConfirm.id);
          } else {
            await onDeleteCorrespondent(deleteConfirm.id);
          }
          setDeleteConfirm(null);
        }}
      />
    </div>
  );
}
