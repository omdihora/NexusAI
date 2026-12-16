import React, { useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';
import { detectTextDirection } from '../utils/languages';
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

const DEFAULT_COLORS = ['#8B5CF6', '#22D3EE', '#6366F1', '#10B981', '#F59E0B'];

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
    <div className="my-4 p-4 rounded-2xl border border-[var(--border-color)] nexus-surface">
      {spec.title && <div className="text-xs font-semibold mb-3">{spec.title}</div>}
      <div className="w-full h-64">
        <ResponsiveContainer width="100%" height="100%">
          {type === 'line' ? (
            <LineChart data={spec.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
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
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              {series.map((s, idx) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  stroke={s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
                  fill={(s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]) + '33'}
                />
              ))}
            </AreaChart>
          ) : (
            <BarChart data={spec.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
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
    <div className="relative group my-3 rounded-xl overflow-hidden border border-[var(--border-color)] bg-[#0d1117] text-slate-100">
      <div className="flex items-center justify-between px-3 py-1.5 text-xs text-slate-400 border-b border-slate-800 bg-slate-900/70">
        <span>{className?.replace('language-', '') || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 hover:text-white transition"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-sm leading-relaxed" {...props}>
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

export default function MarkdownView({ content, dir: explicitDir = '', lang = '' }) {
  const resolvedDir = explicitDir || detectTextDirection(content, lang);
  return (
    <div
      dir={resolvedDir}
      lang={lang || undefined}
      className={`prose max-w-none text-inherit break-words ${resolvedDir === 'rtl' ? 'nexus-rtl' : ''}`}
    >
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          pre({ children }) {
            const codeChild = React.Children.toArray(children)[0];
            const cls = codeChild?.props?.className || '';
            return <CodeBlock className={cls}>{children}</CodeBlock>;
          },
          table({ children }) {
            return (
              <div className="my-3 overflow-x-auto rounded-xl border border-[var(--border-color)]">
                <table className="w-full text-xs text-left border-collapse">{children}</table>
              </div>
            );
          },
          th({ children }) {
            return (
              <th className="px-3 py-2 font-semibold border-b border-[var(--border-color)] bg-violet-500/10 whitespace-nowrap">
                {children}
              </th>
            );
          },
          td({ children }) {
            return (
              <td className="px-3 py-2 border-b border-[var(--border-color)]/60 align-top">
                {children}
              </td>
            );
          },
          code({ inline, className, children, ...props }) {
            if (inline) {
              return (
                <code className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-400 text-[0.9em]" {...props}>
                  {children}
                </code>
              );
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content || ''}
      </Markdown>
    </div>
  );
}
