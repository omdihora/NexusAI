import React from 'react';
import {
  CloudSun,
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
              <div className="font-semibold text-cyan-300 truncate">{card.title}</div>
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

        return null;
      })}
    </div>
  );
}

export default function WebSearchResults({ citations = [], routingInfo = null }) {
  const docCitations = Array.isArray(citations)
    ? citations.filter((c) => c && c.type !== 'web' && !c.url && c.filename)
    : [];
  const richCards = Array.isArray(routingInfo?.rich_cards)
    ? routingInfo.rich_cards.filter((rc) => rc && rc.type !== 'news' && rc.type !== 'sports_sources')
    : [];

  if (docCitations.length === 0 && richCards.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2.5">
      <RichCards richCards={richCards} />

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
