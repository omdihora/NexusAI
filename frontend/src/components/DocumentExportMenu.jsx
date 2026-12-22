import React, { useEffect, useRef, useState } from 'react';
import {
  Braces,
  ChevronDown,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType,
  Globe,
  Loader2,
  Presentation,
  Table2,
} from 'lucide-react';
import { rootHttp } from '../services/api';

export const DOCUMENT_FORMATS = [
  { id: 'pdf', label: 'PDF Document', ext: '.pdf', icon: FileText, color: 'text-rose-600' },
  { id: 'docx', label: 'Word Document', ext: '.docx', icon: FileType, color: 'text-blue-600' },
  { id: 'xlsx', label: 'Excel Workbook', ext: '.xlsx', icon: FileSpreadsheet, color: 'text-emerald-600' },
  { id: 'pptx', label: 'PowerPoint Slides', ext: '.pptx', icon: Presentation, color: 'text-orange-600' },
  { id: 'csv', label: 'CSV Spreadsheet', ext: '.csv', icon: Table2, color: 'text-teal-600' },
  { id: 'html', label: 'Web Page (HTML)', ext: '.html', icon: Globe, color: 'text-indigo-600' },
  { id: 'md', label: 'Markdown', ext: '.md', icon: FileCode2, color: 'text-violet-600' },
  { id: 'json', label: 'JSON Data', ext: '.json', icon: Braces, color: 'text-amber-600' },
  { id: 'txt', label: 'Plain Text', ext: '.txt', icon: FileText, color: 'text-slate-600' },
];

export function detectRequestedDocFormat(userText) {
  const s = String(userText || '').toLowerCase();
  if (!s) return null;
  const intent = /\b(generate|create|make|export|download|save|convert|build|prepare|give\s+me|write)\b/.test(s);
  if (!intent) return null;
  if (/\b(?:excel|xlsx|xls|spreadsheet)\b/.test(s)) return 'xlsx';
  if (/\b(?:powerpoint|pptx|ppt|presentation|slides?)\b/.test(s)) return 'pptx';
  if (/\b(?:word|docx|\.doc\b|google\s+doc)\b/.test(s)) return 'docx';
  if (/\bpdf\b/.test(s)) return 'pdf';
  if (/\bcsv\b/.test(s)) return 'csv';
  if (/\bhtml\b/.test(s)) return 'html';
  if (/\b(?:markdown|\.md\b)\b/.test(s)) return 'md';
  if (/\bjson\b/.test(s)) return 'json';
  return null;
}

function deriveTitle(content) {
  const lines = String(content || '').split('\n');
  for (const line of lines) {
    const m = line.trim().match(/^#{1,3}\s+(.+)$/);
    if (m) return m[1].replace(/[*_`]/g, '').trim().slice(0, 70);
  }
  const first = String(content || '').replace(/[#*_`>]/g, '').trim().split(/[.!?\n]/)[0];
  return (first || 'NexusAI_Document').slice(0, 60);
}

function safeBaseName(title) {
  return String(title || 'NexusAI_Document')
    .replace(/[^A-Za-z0-9._ -]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 60) || 'NexusAI_Document';
}

function triggerBlobDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 5000);
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extractMarkdownTables(content) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const tables = [];
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i].trim();
    const nxt = (lines[i + 1] || '').trim();
    if (cur.includes('|') && nxt.includes('|') && /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(nxt)) {
      const headers = cur.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim()) {
        rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        i++;
      }
      tables.push({ headers, rows });
      i--;
    }
  }
  return tables;
}

async function generateClientPdf(content, title) {
  const { jsPDF } = await import('jspdf');
  const autoTableMod = await import('jspdf-autotable');
  const autoTable = autoTableMod.default || autoTableMod.autoTable;

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 42;
  const maxW = pageW - margin * 2;
  let y = margin;

  const ensureSpace = (needed = 24) => {
    if (y + needed > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(124, 58, 237);
  doc.text('NEXUSAI DOCUMENT STUDIO', margin, y);
  y += 18;

  doc.setFontSize(18);
  doc.setTextColor(17, 24, 39);
  const titleLines = doc.splitTextToSize(title, maxW);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(107, 114, 128);
  doc.text(`Generated on ${new Date().toLocaleString()}`, margin, y);
  y += 10;
  doc.setDrawColor(124, 58, 237);
  doc.setLineWidth(1.5);
  doc.line(margin, y, pageW - margin, y);
  y += 18;

  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const s = raw.trim();
    if (!s) {
      y += 6;
      continue;
    }
    const nxt = (lines[i + 1] || '').trim();
    if (s.includes('|') && nxt.includes('|') && /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(nxt)) {
      const headers = s.replace(/^\||\|$/g, '').split('|').map((c) => c.trim().replace(/\*\*/g, ''));
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim()) {
        rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim().replace(/\*\*/g, '')));
        i++;
      }
      i--;
      if (typeof autoTable === 'function') {
        autoTable(doc, {
          head: [headers],
          body: rows,
          startY: y,
          margin: { left: margin, right: margin },
          styles: { fontSize: 9, cellPadding: 5 },
          headStyles: { fillColor: [124, 58, 237], textColor: 255 },
        });
        y = (doc.lastAutoTable?.finalY || y) + 14;
      }
      continue;
    }
    if (s.startsWith('```')) {
      i++;
      const codeLines = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      doc.setFont('courier', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(31, 41, 55);
      const wrapped = doc.splitTextToSize(codeLines.join('\n'), maxW - 12);
      ensureSpace(wrapped.length * 11 + 14);
      doc.setFillColor(243, 244, 246);
      doc.rect(margin, y - 8, maxW, wrapped.length * 11 + 12, 'F');
      doc.text(wrapped, margin + 6, y + 2);
      y += wrapped.length * 11 + 16;
      continue;
    }
    const hm = s.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const size = hm[1].length === 1 ? 14 : hm[1].length === 2 ? 12.5 : 11;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(size);
      doc.setTextColor(76, 29, 149);
      const wrapped = doc.splitTextToSize(hm[2].replace(/[*_`]/g, ''), maxW);
      ensureSpace(wrapped.length * (size + 4) + 8);
      y += 4;
      doc.text(wrapped, margin, y);
      y += wrapped.length * (size + 4) + 4;
      continue;
    }
    const clean = s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(17, 24, 39);
    const wrapped = doc.splitTextToSize(clean, maxW);
    ensureSpace(wrapped.length * 14 + 4);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 14 + 2;
  }

  return doc.output('blob');
}

function generateClientFallbackBlob(content, format, title) {
  if (format === 'md') {
    return new Blob([`# ${title}\n\n${content}\n`], { type: 'text/markdown;charset=utf-8' });
  }
  if (format === 'txt') {
    const clean = String(content || '').replace(/[#*_`>]/g, '');
    return new Blob([`${title}\n${'='.repeat(title.length)}\n\n${clean}\n`], { type: 'text/plain;charset=utf-8' });
  }
  if (format === 'json') {
    const payload = {
      title,
      generated_at: new Date().toISOString(),
      tables: extractMarkdownTables(content),
      markdown: content,
    };
    return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  }
  if (format === 'csv') {
    const tables = extractMarkdownTables(content);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    let csv = '';
    if (tables.length) {
      csv = tables
        .map((t) => [t.headers, ...t.rows].map((r) => r.map(esc).join(',')).join('\n'))
        .join('\n\n');
    } else {
      csv = 'Line\n' + String(content || '').split('\n').filter(Boolean).map(esc).join('\n');
    }
    return new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  }
  if (format === 'html') {
    const doc = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 20px;line-height:1.6;color:#111827}pre{white-space:pre-wrap;background:#F8F9FC;border:1px solid #E5E7EB;padding:16px;border-radius:12px}</style></head><body><h1>${escapeHtml(title)}</h1><pre>${escapeHtml(content)}</pre></body></html>`;
    return new Blob([doc], { type: 'text/html;charset=utf-8' });
  }
  return null;
}

export async function downloadGeneratedDocument({ content, format, title }) {
  const resolvedTitle = title || deriveTitle(content);
  const baseName = safeBaseName(resolvedTitle);
  const fallbackName = `${baseName}.${format}`;

  // Try authoritative backend Document Studio first (supports all 9 formats including DOCX/XLSX/PPTX)
  try {
    const res = await rootHttp.post(
      '/api/v1/documents/generate/',
      { content, format, title: resolvedTitle },
      { responseType: 'blob', timeout: 45000 }
    );
    const contentType = String(res.headers?.['content-type'] || '');
    if (res.data instanceof Blob && res.data.size > 0 && !contentType.includes('application/json')) {
      const disposition = res.headers?.['content-disposition'] || '';
      const nameMatch = disposition.match(/filename="([^"]+)"/i);
      const fileName = nameMatch ? nameMatch[1] : fallbackName;
      triggerBlobDownload(res.data, fileName);
      return fileName;
    }
    throw new Error('Server returned an unexpected response.');
  } catch (serverErr) {
    // Seamless client-side fallback for PDF, CSV, HTML, MD, JSON, and TXT
    if (format === 'pdf') {
      const pdfBlob = await generateClientPdf(content, resolvedTitle);
      triggerBlobDownload(pdfBlob, fallbackName);
      return fallbackName;
    }
    const localBlob = generateClientFallbackBlob(content, format, resolvedTitle);
    if (localBlob) {
      triggerBlobDownload(localBlob, fallbackName);
      return fallbackName;
    }
    throw serverErr;
  }
}

export default function DocumentExportMenu({ content, title, suggestedFormat = null, onNotice, onError }) {
  const [open, setOpen] = useState(false);
  const [busyFmt, setBusyFmt] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const handleExport = async (fmt) => {
    if (busyFmt || !content) return;
    setBusyFmt(fmt);
    setOpen(false);
    try {
      const name = await downloadGeneratedDocument({ content, format: fmt, title });
      onNotice?.(`Downloaded ${name}`);
    } catch (err) {
      onError?.(err?.message || `Failed to export as ${fmt.toUpperCase()}.`);
    } finally {
      setBusyFmt(null);
    }
  };

  const suggested = suggestedFormat ? DOCUMENT_FORMATS.find((f) => f.id === suggestedFormat) : null;
  const SuggestedIcon = suggested?.icon || Download;

  return (
    <div ref={ref} className="relative inline-flex items-center gap-1.5">
      {suggested && (
        <button
          type="button"
          disabled={Boolean(busyFmt)}
          onClick={() => handleExport(suggested.id)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-[11px] font-semibold disabled:opacity-50 transition"
        >
          {busyFmt === suggested.id ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <SuggestedIcon className="w-3 h-3" />
          )}
          Download {suggested.ext.toUpperCase().slice(1)}
        </button>
      )}
      <button
        type="button"
        disabled={Boolean(busyFmt)}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 hover:text-[#7C3AED] disabled:opacity-50 transition"
        title="Export as PDF, Word, Excel, PowerPoint, CSV, HTML, Markdown, JSON, or TXT"
      >
        {busyFmt ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7C3AED]" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
        <span>{busyFmt ? 'Exporting…' : 'Export'}</span>
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>

      {open && (
        <div className="absolute bottom-full left-0 mb-2 z-50 w-56 p-1.5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-lg text-[#111827]">
          <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
            Generate &amp; Download
          </div>
          {DOCUMENT_FORMATS.map((f) => {
            const Icon = f.icon;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => handleExport(f.id)}
                className="w-full px-2.5 py-1.5 rounded-xl hover:bg-[#F5F3FF] text-left text-xs flex items-center justify-between gap-2 transition"
              >
                <span className="inline-flex items-center gap-2 font-medium text-[#111827]">
                  <Icon className={`w-3.5 h-3.5 ${f.color}`} />
                  {f.label}
                </span>
                <span className="text-[10px] font-mono text-[#6B7280]">{f.ext}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
