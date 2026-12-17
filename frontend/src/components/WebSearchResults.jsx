import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudSun,
  ExternalLink,
  Globe,
  Newspaper,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';

function fmtTime(val) {
  if (!val) return '';
  try {
    return new Date(val).toLocaleString();
  } catch {
    return String(val);
  }
}

function RichCards({ richCards }) {
  if (!Array.isArray(richCards) || richCards.length === 0) return null;

  return (
    <div className="mt-3 grid gap-2.5">
      {richCards.map((card, idx) => {
        if (card.type === 'weather') {
          return (
            <div
              key={`wx-${idx}`}
              className="p-3.5 rounded-xl bg-gradient-to-br from-cyan-500/10 to-violet-500/10 border border-cyan-500/30 text-xs space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold flex items-center gap-1.5 text-cyan-300">
                  <CloudSun className="w-4 h-4" />
                  <span>{card.title}</span>
                </div>
                {card.observed_at && (
                  <span className="text-[10px] nexus-muted">
                    Observed: {card.observed_at} ({card.timezone || 'local'})
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <div className="text-2xl font-bold text-white">{card.temperature_c ?? '—'}°C</div>
                <div className="text-[11px] nexus-muted flex flex-wrap gap-3">
                  <span>Feels like: <strong className="text-slate-200">{card.feels_like_c ?? '—'}°C</strong></span>
                  <span>Humidity: <strong className="text-slate-200">{card.humidity_pct ?? '—'}%</strong></span>
                  <span>Wind: <strong className="text-slate-200">{card.wind_kmh ?? '—'} km/h</strong></span>
                </div>
              </div>
              {Array.isArray(card.forecast) && card.forecast.length > 0 && (
                <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-white/10">
                  {card.forecast.map((d) => (
                    <div key={d.date} className="p-1.5 rounded-lg bg-black/20 text-[10px]">
                      <div className="font-medium text-slate-300">{d.date}</div>
                      <div className="text-cyan-300 font-semibold">
                        {d.max_c ?? '—'}° / {d.min_c ?? '—'}°C
                      </div>
                      {d.rain_pct != null && <div className="nexus-muted">Rain: {d.rain_pct}%</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'finance' && Array.isArray(card.rows) && card.rows.length > 0) {
          return (
            <div
              key={`fin-${idx}`}
              className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-500/10 to-cyan-500/10 border border-emerald-500/30 text-xs space-y-2 overflow-x-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold flex items-center gap-1.5 text-emerald-300">
                  <TrendingUp className="w-4 h-4" />
                  <span>{card.title}</span>
                </div>
                {card.retrieved_at && (
                  <span className="text-[10px] nexus-muted">Retrieved: {fmtTime(card.retrieved_at)}</span>
                )}
              </div>
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-left nexus-muted border-b border-white/10">
                    <th className="py-1">Asset / Pair</th>
                    <th className="py-1">Type</th>
                    <th className="py-1">Rate / USD</th>
                    <th className="py-1">INR</th>
                    <th className="py-1">24h / Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {card.rows.map((r, ri) => (
                    <tr key={ri} className="border-b border-white/5">
                      <td className="py-1.5 font-semibold text-white">{r.asset}</td>
                      <td className="py-1.5 nexus-muted">{r.kind}</td>
                      <td className="py-1.5 font-mono text-cyan-300">{r.price}</td>
                      <td className="py-1.5 font-mono text-slate-300">{r.price_inr || '—'}</td>
                      <td className={`py-1.5 font-mono ${String(r.change_24h || '').startsWith('-') ? 'text-rose-300' : 'text-emerald-300'}`}>
                        {r.change_24h || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (card.type === 'sports_scorecard' && Array.isArray(card.rows) && card.rows.length > 0) {
          return (
            <div
              key={`sc-${idx}`}
              className="p-3.5 rounded-xl bg-gradient-to-br from-violet-500/10 to-cyan-500/10 border border-cyan-500/30 text-xs space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-cyan-300 truncate max-w-[80%]">{card.title}</span>
                {card.source_url && (
                  <a
                    href={card.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] text-violet-300 hover:underline inline-flex items-center gap-1"
                  >
                    {card.source_domain} <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {card.rows.map((r, ri) => (
                  <div key={ri} className="p-2 rounded-lg bg-black/20 border border-white/10 flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{r.team}</span>
                    <span className="font-mono text-cyan-300 font-bold">
                      {r.score}{r.overs ? <span className="text-[10px] nexus-muted ml-1">({r.overs})</span> : null}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if ((card.type === 'news' || card.type === 'sports_sources') && Array.isArray(card.items) && card.items.length > 0) {
          return (
            <div
              key={`ns-${idx}`}
              className="p-3 rounded-xl nexus-surface border border-[var(--border-color)] text-xs space-y-1.5"
            >
              <div className="font-semibold flex items-center gap-1.5 text-violet-300">
                <Newspaper className="w-3.5 h-3.5" />
                <span>{card.title}</span>
              </div>
              <div className="grid sm:grid-cols-2 gap-1.5">
                {card.items.map((it) => (
                  <a
                    key={it.index}
                    href={it.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-lg nexus-card border border-[var(--border-color)] hover:border-cyan-500/50 transition flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium truncate">
                        [{it.index}] {it.title}
                      </div>
                      <div className="text-[10px] nexus-muted">
                        {it.domain}{it.published_at ? ` · ${it.published_at}` : ''}
                      </div>
                    </div>
                    <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 text-cyan-400" />
                  </a>
                ))}
              </div>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}

export default function WebSearchResults({ citations = [], routingInfo = null }) {
  const [expanded, setExpanded] = useState(false);

  const webCitations = Array.isArray(citations)
    ? citations.filter((c) => c && (c.type === 'web' || c.url))
    : [];
  const docCitations = Array.isArray(citations)
    ? citations.filter((c) => c && c.type !== 'web' && !c.url && c.filename)
    : [];
  const richCards = Array.isArray(routingInfo?.rich_cards) ? routingInfo.rich_cards : [];
  const queries = Array.isArray(routingInfo?.search_queries) ? routingInfo.search_queries : [];
  const providers = Array.isArray(routingInfo?.search_providers) ? routingInfo.search_providers : [];

  if (webCitations.length === 0 && docCitations.length === 0 && richCards.length === 0) {
    if (routingInfo?.web_search_used) {
      return (
        <div className="mt-3 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>
            Live web search ran{queries.length ? ` (${queries[0]})` : ''} but no accessible public pages were returned right now. Answer relies on verified fallback/general context.
          </span>
        </div>
      );
    }
    return null;
  }

  return (
    <div className="mt-3 space-y-2.5">
      <RichCards richCards={richCards} />

      {webCitations.length > 0 && (
        <div className="rounded-xl nexus-surface border border-[var(--border-color)] p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider font-semibold text-cyan-400 mr-1">
                <Globe className="w-3 h-3" /> Web Sources ({webCitations.length})
              </span>
              {providers.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                  {providers.join(' + ')}{routingInfo?.search_duration_ms ? ` · ${routingInfo.search_duration_ms}ms` : ''}
                </span>
              )}
              {webCitations.slice(0, 6).map((c, idx) => (
                <a
                  key={`${c.url}-${idx}`}
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={c.title}
                  className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/25 hover:border-cyan-400 transition"
                >
                  <span className="font-mono text-[10px]">[{c.index || idx + 1}]</span>
                  <span className="truncate max-w-[130px]">{c.domain || c.title}</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-[11px] text-violet-300 hover:text-white inline-flex items-center gap-1"
            >
              {expanded ? 'Hide details' : 'Expand sources'}
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {expanded && (
            <div className="space-y-2 pt-2 border-t border-[var(--border-color)]/60">
              {queries.length > 0 && (
                <div className="text-[10px] nexus-muted">
                  Queries: <span className="font-mono text-slate-300">{queries.join(' · ')}</span>
                  {routingInfo?.search_duration_ms ? ` · ${routingInfo.search_duration_ms}ms` : ''}
                  {routingInfo?.search_cache_hit ? ' · Cached' : ''}
                </div>
              )}
              <div className="grid gap-2">
                {webCitations.map((c, idx) => (
                  <div
                    key={`exp-${c.url}-${idx}`}
                    className="p-2.5 rounded-xl nexus-card border border-[var(--border-color)] text-xs space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-cyan-300 hover:underline inline-flex items-center gap-1"
                      >
                        <span className="font-mono text-[11px]">[{c.index || idx + 1}]</span>
                        <span>{c.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {c.credibility === 'high' && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] inline-flex items-center gap-0.5">
                            <ShieldCheck className="w-2.5 h-2.5" /> High Trust
                          </span>
                        )}
                        {c.verified_multi_source && (
                          <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] inline-flex items-center gap-0.5">
                            <CheckCircle2 className="w-2.5 h-2.5" /> Corroborated
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-[10px] nexus-muted flex flex-wrap items-center gap-2">
                      <span>{c.domain}</span>
                      {c.published_at && <span>· Published: {c.published_at}</span>}
                      {c.retrieved_at && (
                        <span className="inline-flex items-center gap-0.5">
                          · <Clock className="w-2.5 h-2.5" /> Retrieved: {fmtTime(c.retrieved_at)}
                        </span>
                      )}
                      {c.provider && <span>· via {c.provider}</span>}
                    </div>
                    {c.snippet && <p className="text-[11px] text-slate-300 leading-relaxed">{c.snippet}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {docCitations.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider nexus-muted mr-1">Document Sources:</span>
          {docCitations.slice(0, 6).map((c, idx) => (
            <span
              key={`${c.filename}-${idx}`}
              className="text-[11px] px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-300 border border-violet-500/20"
            >
              {c.filename} · {c.section_label || (c.page_number ? `Page ${c.page_number}` : 'Excerpt')}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
