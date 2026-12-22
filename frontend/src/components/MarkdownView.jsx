import React, { useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';
import { detectTextDirection } from '../utils/languages';
import { NEXUS_TOKENS } from '../styles/tokens';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const DEFAULT_COLORS = NEXUS_TOKENS.chartPalette;

function NexusChartBlock({ rawJson }) {
  let spec = null;
  try {
    spec = JSON.parse(rawJson);
  } catch {
    spec = null;
  }
  if (!spec || !Array.isArray(spec.data) || spec.data.length === 0) {
    return <CodeBlock className="language-json"><code>{rawJson}</code></CodeBlock>;
  }
  const type = String(spec.type || 'bar').toLowerCase();
  const xKey = spec.xKey || Object.keys(spec.data[0])[0] || 'label';
  const series = Array.isArray(spec.series) && spec.series.length
    ? spec.series
    : Object.keys(spec.data[0])
        .filter((k) => k !== xKey && typeof spec.data[0][k] === 'number')
        .slice(0, 4)
        .map((k, idx) => ({ key: k, color: DEFAULT_COLORS[idx % DEFAULT_COLORS.length] }));

  return (
    <div className="my-4 p-4 rounded-2xl border border-white/10 bg-[#121218]/90 backdrop-blur-md">
      {spec.title && <div className="text-xs font-semibold text-[#F4F4F8] mb-3">{spec.title}</div>}
      <div className="w-full h-64">
        <ResponsiveContainer width="100%" height="100%">
          {type === 'line' ? (
            <LineChart data={spec.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#9393A8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#9393A8' }} />
              <Tooltip contentStyle={{ backgroundColor: '#14141C', borderColor: 'rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 12, color: '#F4F4F8' }} />
              <Legend />
              {series.map((s, idx) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  stroke={s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
                  strokeWidth={2}
                />
              ))}
            </LineChart>
          ) : type === 'area' ? (
            <AreaChart data={spec.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#9393A8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#9393A8' }} />
              <Tooltip contentStyle={{ backgroundColor: '#14141C', borderColor: 'rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 12, color: '#F4F4F8' }} />
              <Legend />
              {series.map((s, idx) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  stroke={s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
                  fill={(s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]) + '2E'}
                />
              ))}
            </AreaChart>
          ) : (
            <BarChart data={spec.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#9393A8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#9393A8' }} />
              <Tooltip contentStyle={{ backgroundColor: '#14141C', borderColor: 'rgba(255,255,255,0.12)', borderRadius: 12, fontSize: 12, color: '#F4F4F8' }} />
              <Legend />
              {series.map((s, idx) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  fill={s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
                  radius={[6, 6, 0, 0]}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function CodeBlock({ children, className, ...props }) {
  const [copied, setCopied] = useState(false);
  const text = extractText(children);

  if (className?.includes('language-nexus-chart')) {
    return <NexusChartBlock rawJson={text} />;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="relative group my-3.5 rounded-xl overflow-hidden border border-[#E5E7EB] bg-[#F8F9FC] text-[#111827]">
      <div className="flex items-center justify-between px-3.5 py-2 text-xs text-[#6B7280] border-b border-[#E5E7EB] bg-white">
        <span className="font-mono text-[11px] font-medium">{className?.replace('language-', '') || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#F3F4F6] hover:text-[#111827] transition text-[11px] font-medium"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono bg-[#F8F9FC]" {...props}>
        {children}
      </pre>
    </div>
  );
}

function extractText(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (node?.props?.children) return extractText(node.props.children);
  return '';
}

function sanitizeMarkdownText(raw) {
  const input = String(raw || '');
  if (!input) return '';
  const parts = input.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      let s = part;
      s = s.replace(/<search>[\s\S]*?<\/search>/gi, '');
      s = s.replace(/<(?:untrusted_web_source|untrusted_web_info|live_verified_data|tool_code|tool_output)[^>]*>[\s\S]*?<\/(?:untrusted_web_source|untrusted_web_info|live_verified_data|tool_code|tool_output)>/gi, '');
      s = s.replace(/<\/?(?:untrusted_web_source|untrusted_web_info|live_verified_data|search)[^>]*>/gi, '');
      s = s.replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');
      s = s.replace(/<(?:strong|b)>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**');
      s = s.replace(/<(?:em|i)>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*');
      s = s.replace(/<li[^>]*>/gi, '\n- ');
      s = s.replace(/<\/li>/gi, '');
      s = s.replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n');
      s = s.replace(/<br\s*\/?>/gi, '\n');
      s = s.replace(/<p[^>]*>/gi, '\n\n');
      s = s.replace(/<\/p>/gi, '');
      s = s.replace(/(?:^|\n{1,2})(?:\*\*|__)?(?:Sources?|References?|Source\s+Citations?)(?:\*\*|__)?:[ \t]*(?:\n[\s\S]*|[^\n]*)$/i, '');
      s = s.replace(/(^|[^\w])(?:[ \t]*(?:\[\s*\d{1,2}(?:\s*[,;-]\s*\d{1,2})*\s*\]|【\s*\d{1,2}(?:\s*[,;-]\s*\d{1,2})*\s*】))+(?!\()/g, '$1');
      s = s.replace(/ +([.,;:!?])/g, '$1');
      return s.replace(/\n{3,}/g, '\n\n').trimStart();
    })
    .join('');
}

export default function MarkdownView({ content, dir: explicitDir = '', lang = '' }) {
  const cleanedContent = sanitizeMarkdownText(content);
  const resolvedDir = explicitDir || detectTextDirection(cleanedContent, lang);
  return (
    <div
      dir={resolvedDir}
      lang={lang || undefined}
      className={`prose max-w-none text-[#111827] break-words ${resolvedDir === 'rtl' ? 'nexus-rtl' : ''}`}
    >
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          a({ href, children, ...props }) {
            const raw = String(href || '').trim();
            const safe =
              raw.startsWith('#') ||
              raw.startsWith('/') ||
              /^https?:\/\//i.test(raw) ||
              /^mailto:/i.test(raw);
            if (!safe) {
              return <span className="font-medium break-words">{children}</span>;
            }
            return (
              <a
                href={raw}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#7C3AED] hover:text-[#6D28D9] underline underline-offset-2 font-medium break-words"
                {...props}
              >
                {children}
              </a>
            );
          },
          pre({ children }) {
            return <>{children}</>;
          },
          code({ inline, className, children, ...props }) {
            if (!inline && (className || String(children).includes('\n'))) {
              return <CodeBlock className={className} {...props}>{children}</CodeBlock>;
            }
            return (
              <code className="px-1.5 py-0.5 rounded bg-[#F3F4F6] text-[#6D28D9] border border-[#E5E7EB] text-[0.88em] font-mono" {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {cleanedContent}
      </Markdown>
    </div>
  );
}
