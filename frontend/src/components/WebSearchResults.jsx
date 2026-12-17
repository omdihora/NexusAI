import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CloudSun,
  ExternalLink,
  FileText,
  Globe,
  TrendingUp,
} from 'lucide-react';

import ImageGalleryCard from './ImageGalleryCard';

function fmtTime(val) {
  if (!val) return '';
  try {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString();
  } catch {
    return String(val);
  }
}

function RichCards({ richCards, onFindSimilar }) {
  if (!Array.isArray(richCards) || richCards.length === 0) return null;

  return (
    <div className="mt-3 grid gap-2.5">
      {richCards.map((card, idx) => {
        if (card.type === 'image_gallery') {
          return <ImageGalleryCard key={`img-${idx}`} card={card} onFindSimilar={onFindSimilar} />;
        }
        if (card.type === 'weather') {
          return (
            <div
              key={`wx-${idx}`}
              className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold flex items-center gap-1.5 text-[#111827]">
                  <CloudSun className="w-4 h-4 text-[#7C3AED]" />
                  <span>{card.title}</span>
                </div>
                {card.observed_at && (
                  <span className="text-[11px] text-[#6B7280]">
                    Observed: {card.observed_at} ({card.timezone || 'local'})
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <div className="text-2xl font-bold text-[#111827]">{card.temperature_c ?? '—'}°C</div>
                <div className="text-xs text-[#6B7280] flex flex-wrap gap-3">
                  <span>Feels like: <strong className="text-[#111827]">{card.feels_like_c ?? '—'}°C</strong></span>
                  <span>Humidity: <strong className="text-[#111827]">{card.humidity_pct ?? '—'}%</strong></span>
                  <span>Wind: <strong className="text-[#111827]">{card.wind_kmh ?? '—'} km/h</strong></span>
                </div>
              </div>
              {Array.isArray(card.forecast) && card.forecast.length > 0 && (
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#E5E7EB]">
                  {card.forecast.map((d) => (
                    <div key={d.date} className="p-2 rounded-lg bg-white border border-[#E5E7EB] text-[11px]">
                      <div className="font-medium text-[#111827]">{d.date}</div>
                      <div className="text-[#7C3AED] font-semibold">
                        {d.max_c ?? '—'}° / {d.min_c ?? '—'}°C
                      </div>
                      {d.rain_pct != null && <div className="text-[#6B7280]">Rain: {d.rain_pct}%</div>}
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
              className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs space-y-2.5 overflow-x-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold flex items-center gap-1.5 text-[#111827]">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  <span>{card.title}</span>
                </div>
                {card.retrieved_at && (
                  <span className="text-[11px] text-[#6B7280]">Retrieved: {fmtTime(card.retrieved_at)}</span>
                )}
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                    <th className="py-1.5 pr-3">Asset / Pair</th>
                    <th className="py-1.5 pr-3">Type</th>
                    <th className="py-1.5 pr-3">Rate / USD</th>
                    <th className="py-1.5 pr-3">INR</th>
                    <th className="py-1.5">24h / Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {card.rows.map((r, ri) => (
                    <tr key={ri} className="border-b border-[#E5E7EB]/60 last:border-0">
                      <td className="py-1.5 pr-3 font-semibold text-[#111827]">{r.asset}</td>
                      <td className="py-1.5 pr-3 text-[#6B7280]">{r.kind}</td>
                      <td className="py-1.5 pr-3 font-mono text-[#111827]">{r.price}</td>
                      <td className="py-1.5 pr-3 font-mono text-[#6B7280]">{r.price_inr || '—'}</td>
                      <td className={`py-1.5 font-mono font-medium ${String(r.change_24h || '').startsWith('-') ? 'text-rose-600' : 'text-emerald-600'}`}>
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
              className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs space-y-2.5"
            >
              <div className="font-semibold text-[#111827] truncate">{card.title}</div>
              <div className="grid sm:grid-cols-2 gap-2">
                {card.rows.map((r, ri) => (
                  <div key={ri} className="p-2.5 rounded-lg bg-white border border-[#E5E7EB] flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#111827]">{r.team}</span>
                    <span className="font-mono text-[#7C3AED] font-bold">
                      {r.score}{r.overs ? <span className="text-[11px] font-normal text-[#6B7280] ml-1">({r.overs})</span> : null}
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

export default function WebSearchResults({ citations = [], routingInfo = null, onFindSimilar = null }) {
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const docCitations = Array.isArray(citations)
    ? citations.filter((c) => c && c.type !== 'web' && !c.url && c.filename)
    : [];
  const webCitations = Array.isArray(citations)
    ? citations.filter((c) => c && c.url)
    : [];
  const richCards = Array.isArray(routingInfo?.rich_cards)
    ? routingInfo.rich_cards.filter((rc) => rc && rc.type !== 'news' && rc.type !== 'sports_sources')
    : [];

  if (docCitations.length === 0 && richCards.length === 0 && webCitations.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2">
      <RichCards richCards={richCards} onFindSimilar={onFindSimilar} />

      {webCitations.length > 0 && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setSourcesOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F8F9FC] border border-[#E5E7EB] hover:border-[#D1D5DB] text-xs text-[#6B7280] hover:text-[#111827] transition font-medium"
          >
            <Globe className="w-3.5 h-3.5 text-[#7C3AED]" />
            <span>Sources ({webCitations.length})</span>
            {sourcesOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {sourcesOpen && (
            <div className="mt-2 p-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-1">
              {webCitations.slice(0, 8).map((c, idx) => (
                <a
                  key={`${c.url}-${idx}`}
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white text-xs transition group"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#7C3AED] shrink-0">[{c.index || idx + 1}]</span>
                    <span className="font-medium text-[#111827] group-hover:text-[#7C3AED] truncate">
                      {c.title || c.publisher || c.domain}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[11px] text-[#6B7280]">
                    <span className="max-w-[120px] truncate">{c.publisher || c.domain}</span>
                    {c.published_at && <span className="hidden sm:inline">· {fmtTime(c.published_at)}</span>}
                    <ExternalLink className="w-3 h-3 text-[#7C3AED]" />
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {docCitations.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {docCitations.map((c, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9]"
            >
              <FileText className="w-3 h-3" />
              {c.filename} {c.page ? `· p.${c.page}` : ''}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
