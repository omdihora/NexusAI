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

export async function downloadGeneratedDocument({ content, format, title }) {
  const resolvedTitle = title || deriveTitle(content);
  const res = await rootHttp.post(
    '/api/v1/documents/generate/',
    { content, format, title: resolvedTitle },
    { responseType: 'blob' }
  );
  const disposition = res.headers?.['content-disposition'] || '';
  const nameMatch = disposition.match(/filename="([^"]+)"/i);
  const fallbackName = `${resolvedTitle.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'NexusAI_Document'}.${format}`;
  const fileName = nameMatch ? nameMatch[1] : fallbackName;

  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return fileName;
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
      onError?.(err?.response?.data?.error || err?.message || `Failed to export as ${fmt.toUpperCase()}.`);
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
