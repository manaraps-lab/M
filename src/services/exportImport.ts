import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import {
  ActivityStatus,
  MaterialType,
  MediaActivity,
  formatSecondsToDuration,
} from '../shared/types.ts';
import { Lang, translations } from '../i18n/translations.ts';

function getTypeLabel(type: MaterialType, lang: Lang): string {
  const t = translations[lang];
  return t[`type_${type}`];
}

function getStatusLabel(status: ActivityStatus, lang: Lang): string {
  const t = translations[lang];
  return t[`status_${status}`];
}

export function exportActivitiesToExcel(
  activities: MediaActivity[],
  lang: Lang,
  filenamePrefix = 'almanara-activities'
): void {
  const t = translations[lang];
  const rows = activities.map((a) => ({
    [t.colSerial]: a.serialNumber,
    [t.colDate]: a.activityDate,
    [t.colChannel]: a.channelName,
    [t.colCorrespondent]: a.correspondentName,
    [t.colTitle]: a.title,
    [t.colType]: getTypeLabel(a.materialType, lang),
    [t.colDuration]: a.durationFormatted,
    [t.colStatus]: getStatusLabel(a.status, lang),
    [t.colVideoEditor]: a.videoEditorName,
    [t.colCreatedBy]: a.createdByName,
    [t.colCreatedAt]: a.createdAt,
    [t.colUpdatedBy]: a.updatedByName,
    [t.colUpdatedAt]: a.updatedAt,
    [t.colNotes]: a.notes,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 12 },
    { wch: 12 },
    { wch: 24 },
    { wch: 20 },
    { wch: 36 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 18 },
    { wch: 22 },
    { wch: 19 },
    { wch: 22 },
    { wch: 19 },
    { wch: 30 },
  ];
  if (lang === 'ar') {
    ws['!views'] = [{ RTL: true }];
  }

  XLSX.utils.book_append_sheet(wb, ws, lang === 'ar' ? 'حركات العمل' : 'Activities');

  const totalSeconds = activities.reduce((sum, a) => sum + a.durationSeconds, 0);
  const summaryRows = [
    {
      [lang === 'ar' ? 'البند' : 'Metric']: t.kpiTotalActivities,
      [lang === 'ar' ? 'القيمة' : 'Value']: activities.length,
    },
    {
      [lang === 'ar' ? 'البند' : 'Metric']: t.kpiTotalDuration,
      [lang === 'ar' ? 'القيمة' : 'Value']: formatSecondsToDuration(totalSeconds),
    },
    {
      [lang === 'ar' ? 'البند' : 'Metric']: t.kpiCompleted,
      [lang === 'ar' ? 'القيمة' : 'Value']: activities.filter((a) => a.status === 'completed').length,
    },
    {
      [lang === 'ar' ? 'البند' : 'Metric']: t.kpiInProgress,
      [lang === 'ar' ? 'القيمة' : 'Value']: activities.filter((a) => a.status === 'in_progress').length,
    },
  ];
  const summaryWs = XLSX.utils.json_to_sheet(summaryRows);
  summaryWs['!cols'] = [{ wch: 26 }, { wch: 18 }];
  if (lang === 'ar') summaryWs['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, summaryWs, lang === 'ar' ? 'الملخص' : 'Summary');

  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${filenamePrefix}-${stamp}.xlsx`);
}

export function exportActivitiesToCsv(
  activities: MediaActivity[],
  lang: Lang,
  filenamePrefix = 'almanara-activities'
): void {
  const t = translations[lang];
  const headers = [
    t.colSerial,
    t.colDate,
    t.colChannel,
    t.colCorrespondent,
    t.colTitle,
    t.colType,
    t.colDuration,
    t.colStatus,
    t.colVideoEditor,
    t.colCreatedBy,
    t.colCreatedAt,
    t.colUpdatedBy,
    t.colUpdatedAt,
    t.colNotes,
  ];

  const escapeCsv = (val: string) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [
    headers.map(escapeCsv).join(','),
    ...activities.map((a) =>
      [
        a.serialNumber,
        a.activityDate,
        a.channelName,
        a.correspondentName,
        a.title,
        getTypeLabel(a.materialType, lang),
        a.durationFormatted,
        getStatusLabel(a.status, lang),
        a.videoEditorName,
        a.createdByName,
        a.createdAt,
        a.updatedByName,
        a.updatedAt,
        a.notes,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  // UTF-8 BOM guarantees Excel opens Arabic text cleanly
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function copyActivitiesAsExcelTsv(activities: MediaActivity[], lang: Lang): string {
  const t = translations[lang];
  const header = [
    t.colSerial,
    t.colDate,
    t.colChannel,
    t.colCorrespondent,
    t.colTitle,
    t.colType,
    t.colDuration,
    t.colStatus,
    t.colVideoEditor,
    t.colNotes,
  ].join('\t');

  const lines = activities.map((a) =>
    [
      a.serialNumber,
      a.activityDate,
      a.channelName,
      a.correspondentName,
      a.title,
      getTypeLabel(a.materialType, lang),
      a.durationFormatted,
      getStatusLabel(a.status, lang),
      a.videoEditorName,
      a.notes,
    ]
      .map((s) => String(s ?? '').replace(/[\t\r\n]+/g, ' '))
      .join('\t')
  );

  return [header, ...lines].join('\n');
}

export interface ParsedImportRow {
  activityDate: string;
  channelName: string;
  correspondentName: string;
  title: string;
  materialType: string;
  duration: string;
  status: string;
  videoEditorName: string;
  notes: string;
}

export function parseTsvFromExcel(rawText: string): ParsedImportRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const result: ParsedImportRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split('\t').map((c) => c.trim());
    if (cols.length < 2) continue;

    // Skip obvious header row
    if (
      i === 0 &&
      (cols[0].includes('التاريخ') ||
        cols[0].toLowerCase() === 'date' ||
        cols[0].includes('الرقم') ||
        cols[0].toLowerCase().includes('serial'))
    ) {
      continue;
    }

    // Support both with Serial column (10+ cols) or without Serial column (4..9 cols)
    const hasSerial = /^MN-\d+$/i.test(cols[0]) || /^\d{1,5}$/.test(cols[0]);
    const offset = hasSerial ? 1 : 0;

    const activityDate = normalizeExcelDate(cols[offset] || '');
    const channelName = cols[offset + 1] || '';
    const correspondentName = cols[offset + 2] || '';
    const title = cols[offset + 3] || '';
    const materialType = cols[offset + 4] || 'report';
    const duration = cols[offset + 5] || '00:00:00';
    const status = cols[offset + 6] || 'new';
    const videoEditorName = cols[offset + 7] || '';
    const notes = cols[offset + 8] || '';

    if (!title && !channelName) continue;
    result.push({
      activityDate,
      channelName,
      correspondentName,
      title: title || channelName,
      materialType,
      duration,
      status,
      videoEditorName,
      notes,
    });
  }
  return result;
}

export async function parseSpreadsheetFile(file: File): Promise<ParsedImportRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  const sheet = wb.Sheets[sheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  return rawObjects
    .map((row) => {
      const getVal = (keys: string[]): string => {
        for (const k of keys) {
          if (row[k] !== undefined && String(row[k]).trim() !== '') {
            return String(row[k]).trim();
          }
        }
        return '';
      };

      const title = getVal(['عنوان المادة الإعلامية', 'عنوان المادة', 'العنوان', 'Media Title', 'Title', 'title']);
      const channelName = getVal(['اسم القناة', 'القناة', 'Channel', 'Channel Name', 'channel']);
      if (!title && !channelName) return null;

      return {
        activityDate: normalizeExcelDate(
          getVal(['التاريخ', 'Date', 'activityDate', 'date'])
        ),
        channelName,
        correspondentName: getVal(['اسم المراسل', 'المراسل', 'Correspondent', 'correspondent']),
        title: title || channelName,
        materialType: getVal(['نوع المادة', 'النوع', 'Material Type', 'Type', 'type']) || 'report',
        duration: getVal(['مدة المادة', 'المدة', 'Duration', 'duration']) || '00:00:00',
        status: getVal(['الحالة', 'Status', 'status']) || 'new',
        videoEditorName: getVal(['اسم المونتير', 'المونتير', 'Video Editor', 'videoEditorName']),
        notes: getVal(['الملاحظات', 'ملاحظات', 'Notes', 'notes']),
      };
    })
    .filter((r): r is ParsedImportRow => r !== null);
}

function normalizeExcelDate(raw: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(s)) return s.replace(/\//g, '-');
  // Excel serial number fallback
  if (/^\d{5}$/.test(s)) {
    const num = Number(s);
    const utcDays = Math.floor(num - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Generates a crisp bilingual (Arabic RTL / English LTR) PDF via high-DPI Canvas + jsPDF,
 * ensuring flawless Arabic shaping without external font bundle bloat.
 */
export async function exportActivitiesToPdf(
  activities: MediaActivity[],
  lang: Lang,
  filterSummary: string
): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready;
  }

  const isRtl = lang === 'ar';
  const t = translations[lang];

  // A4 Landscape dimensions in px at ~150 DPI
  const W = 1754;
  const H = 1240;
  const margin = 56;
  const rowsPerPage = 17;
  const totalPages = Math.max(1, Math.ceil(activities.length / rowsPerPage));

  const totalSeconds = activities.reduce((sum, a) => sum + a.durationSeconds, 0);
  const completedCount = activities.filter((a) => a.status === 'completed').length;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidthPt = doc.internal.pageSize.getWidth();
  const pageHeightPt = doc.internal.pageSize.getHeight();

  for (let page = 0; page < totalPages; page++) {
    if (page > 0) doc.addPage();

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Header Navy Band
    ctx.fillStyle = '#0B192C';
    ctx.fillRect(0, 0, W, 128);
    // Gold hairline
    ctx.fillStyle = '#C59B38';
    ctx.fillRect(0, 128, W, 4);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 30px Cairo, "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillText(
      `${t.brandName} — ${t.systemSubtitle}`,
      isRtl ? W - margin : margin,
      54
    );

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '18px Cairo, "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      filterSummary || (isRtl ? 'تقرير حركات العمل الإعلامي الشامل' : 'Media Activity Report'),
      isRtl ? W - margin : margin,
      94
    );

    // KPI strip on opposite side
    ctx.textAlign = isRtl ? 'left' : 'right';
    ctx.fillStyle = '#EAB308';
    ctx.font = 'bold 20px "IBM Plex Mono", Cairo, sans-serif';
    const summaryText = isRtl
      ? `الإجمالي: ${activities.length}  |  المدة: ${formatSecondsToDuration(totalSeconds)}  |  المكتمل: ${completedCount}`
      : `Total: ${activities.length}  |  Duration: ${formatSecondsToDuration(totalSeconds)}  |  Completed: ${completedCount}`;
    ctx.fillText(summaryText, isRtl ? margin : W - margin, 60);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '16px "IBM Plex Mono", sans-serif';
    ctx.fillText(
      `${new Date().toISOString().slice(0, 16).replace('T', ' ')}  ·  ${page + 1}/${totalPages}`,
      isRtl ? margin : W - margin,
      94
    );

    // Columns definition (widths sum to W - margin * 2 = 1642)
    const cols: Array<{ label: string; width: number; mono?: boolean }> = [
      { label: t.colSerial, width: 105, mono: true },
      { label: t.colDate, width: 120, mono: true },
      { label: t.colChannel, width: 205 },
      { label: t.colCorrespondent, width: 170 },
      { label: t.colTitle, width: 345 },
      { label: t.colType, width: 100 },
      { label: t.colDuration, width: 115, mono: true },
      { label: t.colStatus, width: 120 },
      { label: t.colVideoEditor, width: 165 },
      { label: t.colCreatedBy, width: 197 },
    ];

    const tableTop = 166;
    const rowHeight = 52;

    // Draw header row
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(margin, tableTop, W - margin * 2, rowHeight);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.strokeRect(margin, tableTop, W - margin * 2, rowHeight);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 17px Cairo, "Plus Jakarta Sans", sans-serif';
    let cursorX = isRtl ? W - margin : margin;

    for (const col of cols) {
      const cellX = isRtl ? cursorX - 12 : cursorX + 12;
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillText(col.label, cellX, tableTop + 33);
      cursorX += isRtl ? -col.width : col.width;
    }

    // Draw rows
    const slice = activities.slice(page * rowsPerPage, (page + 1) * rowsPerPage);
    slice.forEach((act, idx) => {
      const y = tableTop + rowHeight * (idx + 1);
      ctx.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      ctx.fillRect(margin, y, W - margin * 2, rowHeight);

      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(margin, y + rowHeight);
      ctx.lineTo(W - margin, y + rowHeight);
      ctx.stroke();

      const values = [
        act.serialNumber,
        act.activityDate,
        act.channelName,
        act.correspondentName || '—',
        act.title,
        getTypeLabel(act.materialType, lang),
        act.durationFormatted,
        getStatusLabel(act.status, lang),
        act.videoEditorName || '—',
        act.createdByName,
      ];

      let cx = isRtl ? W - margin : margin;
      cols.forEach((col, cIdx) => {
        ctx.fillStyle = '#1E293B';
        ctx.font = col.mono
          ? '16px "IBM Plex Mono", monospace'
          : '16px Cairo, "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = isRtl ? 'right' : 'left';
        const val = truncateText(ctx, values[cIdx], col.width - 22);
        const textX = isRtl ? cx - 12 : cx + 12;
        ctx.fillText(val, textX, y + 33);
        cx += isRtl ? -col.width : col.width;
      });
    });

    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    doc.addImage(imgData, 'JPEG', 0, 0, pageWidthPt, pageHeightPt);
  }

  doc.save(`almanara-report-${new Date().toISOString().slice(0, 10)}.pdf`);
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const s = String(text || '');
  if (ctx.measureText(s).width <= maxWidth) return s;
  let truncated = s;
  while (truncated.length > 0 && ctx.measureText(truncated + '…').width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated + '…';
}
