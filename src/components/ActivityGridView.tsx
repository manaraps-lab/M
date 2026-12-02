import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Download,
  Upload,
  ClipboardPaste,
  Copy,
  Trash2,
  ArrowUpDown,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Check,
  X,
  AlertTriangle,
} from 'lucide-react';
import {
  ACTIVITY_STATUSES,
  ActivityStatus,
  Channel,
  Correspondent,
  MATERIAL_TYPES,
  MaterialType,
  MediaActivity,
  UserPublic,
  formatSecondsToDuration,
  parseDurationToSeconds,
} from '../shared/types.ts';
import { Lang, translations } from '../i18n/translations.ts';
import {
  ParsedImportRow,
  copyActivitiesAsExcelTsv,
  exportActivitiesToCsv,
  exportActivitiesToExcel,
  exportActivitiesToPdf,
  parseSpreadsheetFile,
  parseTsvFromExcel,
} from '../services/exportImport.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

type EditableField =
  | 'activityDate'
  | 'channelId'
  | 'correspondentId'
  | 'title'
  | 'materialType'
  | 'durationFormatted'
  | 'status'
  | 'videoEditorName'
  | 'notes';

type SortKey =
  | 'serialNumber'
  | 'activityDate'
  | 'channelName'
  | 'correspondentName'
  | 'title'
  | 'materialType'
  | 'durationSeconds'
  | 'status'
  | 'videoEditorName'
  | 'createdByName'
  | 'createdAt'
  | 'updatedByName'
  | 'updatedAt';

interface ActivityGridViewProps {
  user: UserPublic;
  lang: Lang;
  activities: MediaActivity[];
  channels: Channel[];
  correspondents: Correspondent[];
  flashedIds: Record<number, boolean>;
  onCreateActivity: (payload: Record<string, unknown>) => Promise<void>;
  onUpdateActivity: (
    id: number,
    payload: Record<string, unknown>
  ) => Promise<{ conflict?: MediaActivity }>;
  onDeleteActivity: (id: number) => Promise<void>;
  onImportActivities: (rows: Array<Record<string, unknown>>, autoCreateRefs: boolean) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const DEFAULT_WIDTHS: Record<string, number> = {
  select: 40,
  serialNumber: 98,
  activityDate: 122,
  channelName: 175,
  correspondentName: 155,
  title: 270,
  materialType: 112,
  durationSeconds: 112,
  status: 128,
  videoEditorName: 155,
  createdByName: 155,
  createdAt: 155,
  updatedByName: 155,
  updatedAt: 155,
  notes: 220,
  actions: 68,
};

export function ActivityGridView({
  user,
  lang,
  activities,
  channels,
  correspondents,
  flashedIds,
  onCreateActivity,
  onUpdateActivity,
  onDeleteActivity,
  onImportActivities,
  onNotify,
}: ActivityGridViewProps) {
  const t = translations[lang];

  // Filters
  const [search, setSearch] = useState('');
  const [filterChannelId, setFilterChannelId] = useState<string>('');
  const [filterCorrespondentId, setFilterCorrespondentId] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterCreatorId, setFilterCreatorId] = useState<string>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Sorting & Column Widths
  const [sortKey, setSortKey] = useState<SortKey>('activityDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [colWidths, setColWidths] = useState<Record<string, number>>(DEFAULT_WIDTHS);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Inline Editing State
  const [editingCell, setEditingCell] = useState<{
    id: number;
    field: EditableField;
    value: string;
    version: number;
  } | null>(null);
  const [savingCell, setSavingCell] = useState(false);

  // Conflict Modal
  const [conflictState, setConflictState] = useState<{
    id: number;
    field: EditableField;
    localValue: string;
    payload: Record<string, unknown>;
    latest: MediaActivity;
  } | null>(null);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<MediaActivity | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Quick Add Row Bar
  const [showAddForm, setShowAddForm] = useState(false);
  const activeChannels = useMemo(() => channels.filter((c) => c.isActive), [channels]);
  const activeCorrespondents = useMemo(
    () => correspondents.filter((c) => c.isActive),
    [correspondents]
  );

  const allowedMaterialTypes = useMemo(() => {
    if (user.role === 'super_admin' || user.permissions.allowedMaterialTypes.length === 0) {
      return MATERIAL_TYPES;
    }
    return user.permissions.allowedMaterialTypes;
  }, [user]);

  const [newRow, setNewRow] = useState({
    activityDate: new Date().toISOString().slice(0, 10),
    channelId: activeChannels[0]?.id ? String(activeChannels[0].id) : '',
    correspondentId: '',
    title: '',
    materialType: allowedMaterialTypes[0] || 'report',
    duration: '00:03:00',
    status: 'new' as ActivityStatus,
    videoEditorName: user.fullName,
    notes: '',
  });
  const [creating, setCreating] = useState(false);

  // Paste / Import Modals
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteRawText, setPasteRawText] = useState('');
  const [importPreviewRows, setImportPreviewRows] = useState<ParsedImportRow[] | null>(null);
  const [autoCreateRefs, setAutoCreateRefs] = useState(true);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Unique video editors for datalist autocomplete
  const videoEditorSuggestions = useMemo(() => {
    const set = new Set<string>();
    set.add(user.fullName);
    for (const a of activities) {
      if (a.videoEditorName) set.add(a.videoEditorName);
    }
    return Array.from(set);
  }, [activities, user.fullName]);

  const creatorsList = useMemo(() => {
    const map = new Map<number, string>();
    for (const a of activities) {
      map.set(a.createdByUserId, a.createdByName);
    }
    return Array.from(map.entries());
  }, [activities]);

  // Client-side multi-filter + sort
  const filteredActivities = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = activities.filter((a) => {
      if (filterChannelId && String(a.channelId) !== filterChannelId) return false;
      if (filterCorrespondentId && String(a.correspondentId ?? '') !== filterCorrespondentId)
        return false;
      if (filterType && a.materialType !== filterType) return false;
      if (filterStatus && a.status !== filterStatus) return false;
      if (filterCreatorId && String(a.createdByUserId) !== filterCreatorId) return false;
      if (fromDate && a.activityDate < fromDate) return false;
      if (toDate && a.activityDate > toDate) return false;
      if (q) {
        const hay = [
          a.serialNumber,
          a.title,
          a.channelName,
          a.correspondentName,
          a.videoEditorName,
          a.createdByName,
          a.notes,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') {
        cmp = av - bv;
      } else {
        cmp = String(av ?? '').localeCompare(String(bv ?? ''), lang === 'ar' ? 'ar' : 'en');
      }
      if (cmp === 0) cmp = a.id - b.id;
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return filtered;
  }, [
    activities,
    search,
    filterChannelId,
    filterCorrespondentId,
    filterType,
    filterStatus,
    filterCreatorId,
    fromDate,
    toDate,
    sortKey,
    sortDir,
    lang,
  ]);

  const totalFilteredDuration = useMemo(
    () => filteredActivities.reduce((sum, a) => sum + a.durationSeconds, 0),
    [filteredActivities]
  );

  // Permission helpers
  const canEditRow = (row: MediaActivity) => {
    if (user.role === 'super_admin') return true;
    if (user.permissions.canEditAllActivities) return true;
    return user.permissions.canEditOwnActivity && row.createdByUserId === user.id;
  };

  const canDeleteRow = (row: MediaActivity) => {
    if (user.role === 'super_admin') return true;
    if (user.permissions.canDeleteAllActivities) return true;
    return user.permissions.canDeleteOwnActivity && row.createdByUserId === user.id;
  };

  const canCreate = user.role === 'super_admin' || user.permissions.canCreateActivity;
  const canExport = user.role === 'super_admin' || user.permissions.canExportData;
  const canImport = user.role === 'super_admin' || (user.permissions.canImportData && canCreate);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'activityDate' ? 'desc' : 'asc');
    }
  };

  // Column Resizing
  const startResize = (colKey: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = colWidths[colKey] || 140;
    const isRtl = lang === 'ar';

    const onMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      const adjusted = isRtl ? startWidth - delta : startWidth + delta;
      setColWidths((prev) => ({ ...prev, [colKey]: Math.max(70, Math.min(520, adjusted)) }));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const beginEdit = (row: MediaActivity, field: EditableField) => {
    if (!canEditRow(row)) return;
    let value = '';
    if (field === 'channelId') value = String(row.channelId);
    else if (field === 'correspondentId') value = row.correspondentId ? String(row.correspondentId) : '';
    else if (field === 'durationFormatted') value = row.durationFormatted;
    else value = String(row[field] ?? '');

    setEditingCell({ id: row.id, field, value, version: row.version });
  };

  const commitEdit = async (moveNextField?: EditableField) => {
    if (!editingCell || savingCell) return;
    const row = activities.find((a) => a.id === editingCell.id);
    if (!row) {
      setEditingCell(null);
      return;
    }

    const { id, field, value, version } = editingCell;
    const payload: Record<string, unknown> = { expectedVersion: version };
    let changed = false;

    if (field === 'activityDate') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        onNotify('error', lang === 'ar' ? 'صيغة التاريخ غير صحيحة' : 'Invalid date format');
        return;
      }
      changed = value !== row.activityDate;
      payload.activityDate = value;
    } else if (field === 'channelId') {
      changed = Number(value) !== row.channelId;
      payload.channelId = Number(value);
    } else if (field === 'correspondentId') {
      const nextCorr = value ? Number(value) : null;
      changed = nextCorr !== row.correspondentId;
      payload.correspondentId = nextCorr;
    } else if (field === 'title') {
      if (!value.trim()) {
        onNotify('error', lang === 'ar' ? 'العنوان لا يمكن أن يكون فارغاً' : 'Title cannot be empty');
        return;
      }
      changed = value.trim() !== row.title;
      payload.title = value.trim();
    } else if (field === 'materialType') {
      changed = value !== row.materialType;
      payload.materialType = value;
    } else if (field === 'durationFormatted') {
      const secs = parseDurationToSeconds(value);
      if (secs === null) {
        onNotify('error', lang === 'ar' ? 'المدة يجب أن تكون بصيغة HH:MM:SS' : 'Duration must be HH:MM:SS');
        return;
      }
      changed = secs !== row.durationSeconds;
      payload.durationSeconds = secs;
    } else if (field === 'status') {
      changed = value !== row.status;
      payload.status = value;
    } else if (field === 'videoEditorName') {
      changed = value.trim() !== row.videoEditorName;
      payload.videoEditorName = value.trim();
    } else if (field === 'notes') {
      changed = value.trim() !== row.notes;
      payload.notes = value.trim();
    }

    if (!changed) {
      setEditingCell(null);
      if (moveNextField) beginEdit(row, moveNextField);
      return;
    }

    setSavingCell(true);
    try {
      const res = await onUpdateActivity(id, payload);
      if (res.conflict) {
        setConflictState({
          id,
          field,
          localValue: value,
          payload,
          latest: res.conflict,
        });
      } else {
        setEditingCell(null);
        if (moveNextField) {
          const updatedRow = activities.find((a) => a.id === id) || row;
          beginEdit({ ...updatedRow, version: updatedRow.version + 1 }, moveNextField);
        }
      }
    } finally {
      setSavingCell(false);
    }
  };

  const handleCellKeyDown = (e: React.KeyboardEvent, field: EditableField) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setEditingCell(null);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void commitEdit();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const order: EditableField[] = [
        'activityDate',
        'channelId',
        'correspondentId',
        'title',
        'materialType',
        'durationFormatted',
        'status',
        'videoEditorName',
        'notes',
      ];
      const idx = order.indexOf(field);
      const next = e.shiftKey ? order[idx - 1] : order[idx + 1];
      void commitEdit(next);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const channelIdNum = Number(newRow.channelId || activeChannels[0]?.id);
    if (!channelIdNum) {
      onNotify('error', lang === 'ar' ? 'يرجى إضافة قناة أولاً' : 'Please create a channel first');
      return;
    }
    const secs = parseDurationToSeconds(newRow.duration);
    if (secs === null) {
      onNotify('error', lang === 'ar' ? 'صيغة المدة يجب أن تكون HH:MM:SS' : 'Duration must be HH:MM:SS');
      return;
    }

    setCreating(true);
    try {
      await onCreateActivity({
        activityDate: newRow.activityDate,
        channelId: channelIdNum,
        correspondentId: newRow.correspondentId ? Number(newRow.correspondentId) : null,
        title: newRow.title.trim(),
        materialType: newRow.materialType,
        durationSeconds: secs,
        status: newRow.status,
        videoEditorName: newRow.videoEditorName.trim() || user.fullName,
        notes: newRow.notes.trim(),
      });
      setNewRow((prev) => ({
        ...prev,
        title: '',
        notes: '',
      }));
      setShowAddForm(false);
    } finally {
      setCreating(false);
    }
  };

  const handleCopyExcel = async () => {
    const target =
      selectedIds.size > 0
        ? filteredActivities.filter((a) => selectedIds.has(a.id))
        : filteredActivities;
    const tsv = copyActivitiesAsExcelTsv(target, lang);
    try {
      await navigator.clipboard.writeText(tsv);
      onNotify(
        'success',
        lang === 'ar'
          ? `تم نسخ ${target.length} صفوف بصيغة Excel`
          : `Copied ${target.length} rows for Excel`
      );
    } catch {
      onNotify('error', lang === 'ar' ? 'تعذر النسخ إلى الحافظة' : 'Clipboard copy failed');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseSpreadsheetFile(file);
      if (parsed.length === 0) {
        onNotify('error', lang === 'ar' ? 'لم يتم العثور على صفوف صالحة في الملف' : 'No valid rows found in file');
      } else {
        setImportPreviewRows(parsed);
      }
    } catch {
      onNotify('error', lang === 'ar' ? 'فشل قراءة الملف' : 'Failed to parse spreadsheet');
    } finally {
      e.target.value = '';
    }
  };

  const handleParsePaste = () => {
    const parsed = parseTsvFromExcel(pasteRawText);
    if (parsed.length === 0) {
      onNotify('error', lang === 'ar' ? 'لم يتم التعرف على صفوف صالحة' : 'No valid tab-separated rows detected');
      return;
    }
    setPasteModalOpen(false);
    setImportPreviewRows(parsed);
  };

  const handleConfirmImport = async () => {
    if (!importPreviewRows || importPreviewRows.length === 0) return;
    setImporting(true);
    try {
      await onImportActivities(
        importPreviewRows as unknown as Array<Record<string, unknown>>,
        autoCreateRefs
      );
      setImportPreviewRows(null);
      setPasteRawText('');
    } finally {
      setImporting(false);
    }
  };

  const handlePdfExport = async () => {
    const parts: string[] = [];
    if (fromDate || toDate) parts.push(`${fromDate || '...'} → ${toDate || '...'}`);
    if (filterChannelId) {
      const ch = channels.find((c) => String(c.id) === filterChannelId);
      if (ch) parts.push(ch.name);
    }
    if (filterType) parts.push(t[`type_${filterType as MaterialType}`]);
    if (filterStatus) parts.push(t[`status_${filterStatus as ActivityStatus}`]);
    await exportActivitiesToPdf(filteredActivities, lang, parts.join(' · '));
    onNotify('success', t.exportedSuccess);
  };

  const statusTone = (status: ActivityStatus) => {
    switch (status) {
      case 'completed':
        return 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40';
      case 'in_progress':
        return 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40';
      case 'postponed':
        return 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/70';
      case 'cancelled':
        return 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40';
      default:
        return 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40';
    }
  };

  const resetFilters = () => {
    setSearch('');
    setFilterChannelId('');
    setFilterCorrespondentId('');
    setFilterType('');
    setFilterStatus('');
    setFilterCreatorId('');
    setFromDate('');
    setToDate('');
  };

  const allSelected =
    filteredActivities.length > 0 && filteredActivities.every((a) => selectedIds.has(a.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredActivities.map((a) => a.id)));
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Action & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setNewRow((prev) => ({
                  ...prev,
                  channelId: prev.channelId || (activeChannels[0]?.id ? String(activeChannels[0].id) : ''),
                }));
                setShowAddForm((v) => !v);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[#0B192C] hover:bg-[#152C4E] dark:bg-[#C59B38] dark:text-[#07111E] dark:hover:bg-[#d4aa48] text-white transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addRow}</span>
            </button>
          )}

          {canImport && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t.importExcelCsv}</span>
              </button>
              <button
                type="button"
                onClick={() => setPasteModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>{t.pasteFromExcel}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleCopyExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>
              {t.copySelectedExcel}
              {selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
            </span>
          </button>
        </div>

        {canExport && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                exportActivitiesToExcel(filteredActivities, lang, 'almanara-filtered');
                onNotify('success', t.exportedSuccess);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{t.exportExcelFiltered}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportActivitiesToExcel(activities, lang, 'almanara-all');
                onNotify('success', t.exportedSuccess);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.exportExcelAll}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportActivitiesToCsv(filteredActivities, lang);
                onNotify('success', t.exportedSuccess);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <span>{t.exportCsvFiltered}</span>
            </button>
            <button
              type="button"
              onClick={handlePdfExport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
              <span>{t.exportPdfFiltered}</span>
            </button>
          </div>
        )}
      </div>

      {/* Inline New Activity Entry Form */}
      {showAddForm && canCreate && (
        <form
          onSubmit={handleCreateSubmit}
          className="bg-white dark:bg-[#0D1B2E] border border-[#C59B38]/60 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t.addRow}</h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.colDate}
              </label>
              <input
                type="date"
                required
                value={newRow.activityDate}
                onChange={(e) => setNewRow({ ...newRow, activityDate: e.target.value })}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.colChannel}
              </label>
              <select
                required
                value={newRow.channelId}
                onChange={(e) => setNewRow({ ...newRow, channelId: e.target.value })}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
              >
                <option value="">{t.allChannels}</option>
                {activeChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.colCorrespondent}
              </label>
              <select
                value={newRow.correspondentId}
                onChange={(e) => setNewRow({ ...newRow, correspondentId: e.target.value })}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
              >
                <option value="">—</option>
                {activeCorrespondents.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.channelName ? ` (${c.channelName})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.colVideoEditor}
              </label>
              <input
                type="text"
                list="video-editors-list"
                required
                value={newRow.videoEditorName}
                onChange={(e) => setNewRow({ ...newRow, videoEditorName: e.target.value })}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
              />
              <datalist id="video-editors-list">
                {videoEditorSuggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.colTitle}
              </label>
              <input
                type="text"
                required
                value={newRow.title}
                onChange={(e) => setNewRow({ ...newRow, title: e.target.value })}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.colType}
              </label>
              <select
                value={newRow.materialType}
                onChange={(e) => setNewRow({ ...newRow, materialType: e.target.value as MaterialType })}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
              >
                {allowedMaterialTypes.map((mt) => (
                  <option key={mt} value={mt}>
                    {t[`type_${mt}`]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.colDuration}
                </label>
                <input
                  type="text"
                  required
                  placeholder="00:04:30"
                  value={newRow.duration}
                  onChange={(e) => setNewRow({ ...newRow, duration: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.colStatus}
                </label>
                <select
                  value={newRow.status}
                  onChange={(e) => setNewRow({ ...newRow, status: e.target.value as ActivityStatus })}
                  className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
                >
                  {ACTIVITY_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {t[`status_${st}`]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.colNotes}
              </label>
              <input
                type="text"
                value={newRow.notes}
                onChange={(e) => setNewRow({ ...newRow, notes: e.target.value })}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
              />
            </div>

            <div className="flex items-end justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-1.5 text-sm font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] hover:opacity-95 disabled:opacity-60"
              >
                {creating ? t.saving : t.create}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Multi-Filter Search Engine */}
      <div className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2.5">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full ps-9 pe-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] focus:outline-none focus:ring-2 focus:ring-[#C59B38]/50"
            />
          </div>

          <input
            type="date"
            aria-label={t.fromDate}
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            title={t.fromDate}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
          />

          <input
            type="date"
            aria-label={t.toDate}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            title={t.toDate}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
          />

          <select
            value={filterChannelId}
            onChange={(e) => setFilterChannelId(e.target.value)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
          >
            <option value="">{t.allChannels}</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>

          <select
            value={filterCorrespondentId}
            onChange={(e) => setFilterCorrespondentId(e.target.value)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
          >
            <option value="">{t.allCorrespondents}</option>
            {correspondents.map((co) => (
              <option key={co.id} value={co.id}>
                {co.name}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
          >
            <option value="">{t.allTypes}</option>
            {MATERIAL_TYPES.map((mt) => (
              <option key={mt} value={mt}>
                {t[`type_${mt}`]}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
            >
              <option value="">{t.allStatuses}</option>
              {ACTIVITY_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {t[`status_${st}`]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={resetFilters}
              title={t.clearFilters}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span>{t.quickAddHint}</span>
            {creatorsList.length > 1 && (
              <select
                value={filterCreatorId}
                onChange={(e) => setFilterCreatorId(e.target.value)}
                className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
              >
                <option value="">{t.allCreators}</option>
                {creatorsList.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-4 font-mono-tabular">
            <span>
              {t.countLabel}: <strong className="text-slate-900 dark:text-white">{filteredActivities.length}</strong>
            </span>
            <span>
              {t.durationLabel}:{' '}
              <strong className="text-[#A67F24] dark:text-[#E5C56D]">
                {formatSecondsToDuration(totalFilteredDuration)}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Excel-Style Interactive Data Grid */}
      <div className="bg-white dark:bg-[#0D1B2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full border-collapse text-xs table-fixed">
            <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-[#091526] border-b border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200">
              <tr>
                <th style={{ width: colWidths.select }} className="p-2 border-e border-slate-200 dark:border-slate-800 text-center">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all"
                    className="rounded border-slate-300"
                  />
                </th>
                {(
                  [
                    ['serialNumber', t.colSerial],
                    ['activityDate', t.colDate],
                    ['channelName', t.colChannel],
                    ['correspondentName', t.colCorrespondent],
                    ['title', t.colTitle],
                    ['materialType', t.colType],
                    ['durationSeconds', t.colDuration],
                    ['status', t.colStatus],
                    ['videoEditorName', t.colVideoEditor],
                    ['createdByName', t.colCreatedBy],
                    ['createdAt', t.colCreatedAt],
                    ['updatedByName', t.colUpdatedBy],
                    ['updatedAt', t.colUpdatedAt],
                  ] as Array<[SortKey, string]>
                ).map(([key, label]) => (
                  <th
                    key={key}
                    style={{ width: colWidths[key] }}
                    className="relative select-none border-e border-slate-200 dark:border-slate-800 font-semibold text-start"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(key)}
                      className="w-full flex items-center justify-between gap-1 px-2.5 py-2.5 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <span className="truncate">{label}</span>
                      <ArrowUpDown
                        className={`w-3 h-3 shrink-0 ${
                          sortKey === key ? 'text-[#C59B38]' : 'text-slate-400'
                        }`}
                      />
                    </button>
                    <div
                      onMouseDown={(e) => startResize(key, e)}
                      className="absolute top-0 bottom-0 end-0 w-1.5 cursor-col-resize hover:bg-[#C59B38]/60"
                      title="Resize column"
                    />
                  </th>
                ))}
                <th
                  style={{ width: colWidths.notes }}
                  className="relative select-none border-e border-slate-200 dark:border-slate-800 px-2.5 py-2.5 font-semibold text-start"
                >
                  <span className="truncate block">{t.colNotes}</span>
                  <div
                    onMouseDown={(e) => startResize('notes', e)}
                    className="absolute top-0 bottom-0 end-0 w-1.5 cursor-col-resize hover:bg-[#C59B38]/60"
                  />
                </th>
                <th style={{ width: colWidths.actions }} className="px-2 py-2.5 font-semibold text-center">
                  {t.colActions}
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredActivities.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    <p className="text-sm mb-3">{t.emptyActivities}</p>
                    {canCreate && (
                      <button
                        type="button"
                        onClick={() => setShowAddForm(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.addFirstActivity}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredActivities.map((row) => {
                  const editable = canEditRow(row);
                  const deletable = canDeleteRow(row);
                  const isEditing = (field: EditableField) =>
                    editingCell?.id === row.id && editingCell.field === field;

                  return (
                    <tr
                      key={row.id}
                      className={`h-10 hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors ${
                        flashedIds[row.id] ? 'animate-row-flash' : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="p-2 border-e border-slate-200 dark:border-slate-800 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(row.id)}
                          onChange={() => {
                            const next = new Set(selectedIds);
                            if (next.has(row.id)) next.delete(row.id);
                            else next.add(row.id);
                            setSelectedIds(next);
                          }}
                          className="rounded border-slate-300"
                        />
                      </td>

                      {/* Serial Number */}
                      <td className="px-2.5 py-1.5 border-e border-slate-200 dark:border-slate-800 font-mono-tabular font-semibold text-slate-700 dark:text-slate-300 truncate">
                        {row.serialNumber}
                      </td>

                      {/* Date */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'activityDate')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 font-mono-tabular ${
                          editable ? 'cursor-cell' : ''
                        }`}
                      >
                        {isEditing('activityDate') ? (
                          <input
                            autoFocus
                            type="date"
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'activityDate')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs font-mono-tabular focus:outline-none"
                          />
                        ) : (
                          <span className="block truncate">{row.activityDate}</span>
                        )}
                      </td>

                      {/* Channel */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'channelId')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 ${
                          editable ? 'cursor-cell' : ''
                        }`}
                      >
                        {isEditing('channelId') ? (
                          <select
                            autoFocus
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'channelId')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs focus:outline-none"
                          >
                            {activeChannels.map((ch) => (
                              <option key={ch.id} value={ch.id}>
                                {ch.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="block truncate font-medium text-slate-800 dark:text-slate-200">
                            {row.channelName}
                          </span>
                        )}
                      </td>

                      {/* Correspondent */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'correspondentId')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 ${
                          editable ? 'cursor-cell' : ''
                        }`}
                      >
                        {isEditing('correspondentId') ? (
                          <select
                            autoFocus
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'correspondentId')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs focus:outline-none"
                          >
                            <option value="">—</option>
                            {activeCorrespondents.map((co) => (
                              <option key={co.id} value={co.id}>
                                {co.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="block truncate text-slate-700 dark:text-slate-300">
                            {row.correspondentName || '—'}
                          </span>
                        )}
                      </td>

                      {/* Title */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'title')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 ${
                          editable ? 'cursor-cell' : ''
                        }`}
                        title={row.title}
                      >
                        {isEditing('title') ? (
                          <input
                            autoFocus
                            type="text"
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'title')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs focus:outline-none"
                          />
                        ) : (
                          <span className="block truncate font-medium text-slate-900 dark:text-slate-100">
                            {row.title}
                          </span>
                        )}
                      </td>

                      {/* Material Type */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'materialType')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 ${
                          editable ? 'cursor-cell' : ''
                        }`}
                      >
                        {isEditing('materialType') ? (
                          <select
                            autoFocus
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'materialType')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs focus:outline-none"
                          >
                            {allowedMaterialTypes.map((mt) => (
                              <option key={mt} value={mt}>
                                {t[`type_${mt}`]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="block truncate text-slate-700 dark:text-slate-300">
                            {t[`type_${row.materialType}`]}
                          </span>
                        )}
                      </td>

                      {/* Duration HH:MM:SS */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'durationFormatted')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 font-mono-tabular ${
                          editable ? 'cursor-cell' : ''
                        }`}
                      >
                        {isEditing('durationFormatted') ? (
                          <input
                            autoFocus
                            type="text"
                            placeholder="HH:MM:SS"
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'durationFormatted')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs font-mono-tabular focus:outline-none"
                          />
                        ) : (
                          <span className="block truncate text-slate-900 dark:text-slate-100">
                            {row.durationFormatted}
                          </span>
                        )}
                      </td>

                      {/* Status */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'status')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 ${
                          editable ? 'cursor-cell' : ''
                        }`}
                      >
                        {isEditing('status') ? (
                          <select
                            autoFocus
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'status')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs focus:outline-none"
                          >
                            {ACTIVITY_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {t[`status_${st}`]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-medium truncate max-w-full ${statusTone(
                              row.status
                            )}`}
                          >
                            {t[`status_${row.status}`]}
                          </span>
                        )}
                      </td>

                      {/* Video Editor (المونتير) */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'videoEditorName')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 ${
                          editable ? 'cursor-cell' : ''
                        }`}
                        title={row.videoEditorName}
                      >
                        {isEditing('videoEditorName') ? (
                          <input
                            autoFocus
                            type="text"
                            list="video-editors-list"
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'videoEditorName')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs focus:outline-none"
                          />
                        ) : (
                          <span className="block truncate text-slate-700 dark:text-slate-300">
                            {row.videoEditorName || '—'}
                          </span>
                        )}
                      </td>

                      {/* Created By */}
                      <td className="px-2.5 py-1.5 border-e border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 truncate" title={row.createdByName}>
                        {row.createdByName}
                      </td>

                      {/* Created At */}
                      <td className="px-2.5 py-1.5 border-e border-slate-200 dark:border-slate-800 font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                        {row.createdAt}
                      </td>

                      {/* Updated By */}
                      <td className="px-2.5 py-1.5 border-e border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 truncate" title={row.updatedByName}>
                        {row.updatedByName}
                      </td>

                      {/* Updated At */}
                      <td className="px-2.5 py-1.5 border-e border-slate-200 dark:border-slate-800 font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                        {row.updatedAt}
                      </td>

                      {/* Notes */}
                      <td
                        onDoubleClick={() => beginEdit(row, 'notes')}
                        className={`px-2 py-1 border-e border-slate-200 dark:border-slate-800 ${
                          editable ? 'cursor-cell' : ''
                        }`}
                        title={row.notes}
                      >
                        {isEditing('notes') ? (
                          <input
                            autoFocus
                            type="text"
                            value={editingCell!.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell!, value: e.target.value })
                            }
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => handleCellKeyDown(e, 'notes')}
                            className="w-full px-1.5 py-1 rounded border border-[#C59B38] bg-white dark:bg-[#07111E] text-xs focus:outline-none"
                          />
                        ) : (
                          <span className="block truncate text-slate-600 dark:text-slate-400">
                            {row.notes || '—'}
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-2 py-1 text-center">
                        {deletable && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(row)}
                            title={t.deleteRow}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Paste from Excel Modal */}
      {pasteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.pasteModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">{t.pasteModalHint}</p>
              <textarea
                rows={8}
                value={pasteRawText}
                onChange={(e) => setPasteRawText(e.target.value)}
                placeholder={t.pastePlaceholder}
                className="w-full p-3 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] focus:outline-none focus:ring-2 focus:ring-[#C59B38]/60"
              />
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#091526] border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={handleParsePaste}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E]"
              >
                {t.previewRows}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Preview Modal */}
      {importPreviewRows && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-4xl rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.previewRows} ({importPreviewRows.length})
              </h3>
              <button
                type="button"
                onClick={() => setImportPreviewRows(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCreateRefs}
                  onChange={(e) => setAutoCreateRefs(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>{t.autoCreateMissingRefs}</span>
              </label>

              <div className="max-h-72 overflow-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 dark:bg-[#091526] sticky top-0">
                    <tr>
                      <th className="p-2 text-start">{t.colDate}</th>
                      <th className="p-2 text-start">{t.colChannel}</th>
                      <th className="p-2 text-start">{t.colCorrespondent}</th>
                      <th className="p-2 text-start">{t.colTitle}</th>
                      <th className="p-2 text-start">{t.colType}</th>
                      <th className="p-2 text-start">{t.colDuration}</th>
                      <th className="p-2 text-start">{t.colStatus}</th>
                      <th className="p-2 text-start">{t.colVideoEditor}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {importPreviewRows.map((r, i) => (
                      <tr key={i}>
                        <td className="p-2 font-mono-tabular">{r.activityDate}</td>
                        <td className="p-2">{r.channelName}</td>
                        <td className="p-2">{r.correspondentName || '—'}</td>
                        <td className="p-2 font-medium">{r.title}</td>
                        <td className="p-2">{r.materialType}</td>
                        <td className="p-2 font-mono-tabular">{r.duration}</td>
                        <td className="p-2">{r.status}</td>
                        <td className="p-2">{r.videoEditorName || user.fullName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#091526] border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setImportPreviewRows(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E] disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{importing ? '...' : t.importCommit}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Concurrent Edit Conflict Resolution Modal */}
      {conflictState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.conflictTitle}
              </h3>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <p className="text-slate-600 dark:text-slate-300">{t.conflictDesc}</p>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]">
                  <p className="font-semibold text-slate-500 mb-1">{t.conflictServerVersion}</p>
                  <p className="text-slate-900 dark:text-white font-medium">
                    {String(conflictState.latest[conflictState.field] ?? '')}
                  </p>
                  <p className="text-slate-400 mt-1">
                    {conflictState.latest.updatedByName} · {conflictState.latest.updatedAt}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-[#C59B38]/60 bg-amber-50/40 dark:bg-amber-950/20">
                  <p className="font-semibold text-[#A67F24] dark:text-[#E5C56D] mb-1">
                    {t.conflictYourValue}
                  </p>
                  <p className="text-slate-900 dark:text-white font-medium">
                    {conflictState.localValue}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#091526] border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setConflictState(null);
                  setEditingCell(null);
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {t.keepServerVersion}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { id, payload } = conflictState;
                  setConflictState(null);
                  setEditingCell(null);
                  await onUpdateActivity(id, { ...payload, forceOverwrite: true });
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E]"
              >
                {t.overwriteWithMine}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.confirmDeleteTitle}
        description={`${t.confirmDeleteActivity} (${deleteTarget?.serialNumber ?? ''}: ${
          deleteTarget?.title ?? ''
        })`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await onDeleteActivity(deleteTarget.id);
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
