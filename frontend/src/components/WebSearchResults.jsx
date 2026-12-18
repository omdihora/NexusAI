import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  ExternalLink,
  FileText,
  Globe,
  MapPin,
  Newspaper,
  RefreshCw,
  Sun,
  Sunrise,
  Sunset,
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

function fmtShortTime(val) {
  if (!val) return '';
  try {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return String(val);
  }
}

function fmtMatchDate(val) {
  if (!val) return '';
  try {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return '';
  }
}

function TeamFlagBadge({ team }) {
  const n = String(team || '').toLowerCase();
  const baseCls = 'w-7 h-7 rounded-full border border-[#E5E7EB] overflow-hidden shrink-0 flex items-center justify-center bg-[#F8F9FC] shadow-2xs';

  if (n.includes('england')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="28" height="28" fill="#FFFFFF" />
          <rect x="11.5" width="5" height="28" fill="#CE1124" />
          <rect y="11.5" width="28" height="5" fill="#CE1124" />
        </svg>
      </span>
    );
  }
  if (n.includes('south africa')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="28" height="14" fill="#E03C31" />
          <rect y="14" width="28" height="14" fill="#001489" />
          <path d="M0 0 L15 14 L0 28 Z" fill="#000000" />
          <path d="M0 4 L11 14 L0 24 M11 14 L28 14" stroke="#007749" strokeWidth="5.5" fill="none" />
          <path d="M0 6.5 L8.5 14 L0 21.5" stroke="#FFB81C" strokeWidth="2" fill="none" />
        </svg>
      </span>
    );
  }
  if (n.includes('india')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="28" height="9.3" fill="#FF9933" />
          <rect y="9.3" width="28" height="9.4" fill="#FFFFFF" />
          <rect y="18.7" width="28" height="9.3" fill="#138808" />
          <circle cx="14" cy="14" r="3.4" fill="none" stroke="#000080" strokeWidth="1.2" />
        </svg>
      </span>
    );
  }
  if (n.includes('australia')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="28" height="28" fill="#00008B" />
          <circle cx="20" cy="10" r="1.4" fill="#FFFFFF" />
          <circle cx="22" cy="16" r="1.2" fill="#FFFFFF" />
          <circle cx="18" cy="20" r="1.2" fill="#FFFFFF" />
          <circle cx="8" cy="19" r="2.2" fill="#FFFFFF" />
          <rect x="0" y="0" width="13" height="12" fill="#012169" />
          <rect x="5" y="0" width="3" height="12" fill="#FFFFFF" />
          <rect x="0" y="4.5" width="13" height="3" fill="#FFFFFF" />
          <rect x="5.7" y="0" width="1.6" height="12" fill="#C8102E" />
          <rect x="0" y="5.2" width="13" height="1.6" fill="#C8102E" />
        </svg>
      </span>
    );
  }
  if (n.includes('new zealand')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="28" height="28" fill="#00247D" />
          <circle cx="20" cy="9" r="1.3" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.6" />
          <circle cx="22" cy="15" r="1.3" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.6" />
          <circle cx="18" cy="20" r="1.5" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.6" />
          <path d="M5 18 Q14 14 21 19" stroke="#FFFFFF" strokeWidth="1.2" fill="none" />
        </svg>
      </span>
    );
  }
  if (n.includes('pakistan')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="8" height="28" fill="#FFFFFF" />
          <rect x="8" width="20" height="28" fill="#01411C" />
          <circle cx="18" cy="14" r="5" fill="#FFFFFF" />
          <circle cx="19.5" cy="13" r="4.3" fill="#01411C" />
        </svg>
      </span>
    );
  }
  if (n.includes('sri lanka')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="28" height="28" fill="#8D153A" />
          <rect width="5" height="28" fill="#00534E" />
          <rect x="5" width="5" height="28" fill="#EB7400" />
          <circle cx="19" cy="14" r="4.5" fill="#FFBE29" />
        </svg>
      </span>
    );
  }
  if (n.includes('bangladesh')) {
    return (
      <span className={baseCls} aria-hidden="true">
        <svg viewBox="0 0 28 28" className="w-full h-full">
          <rect width="28" height="28" fill="#006A4E" />
          <circle cx="13" cy="14" r="6" fill="#F42A41" />
        </svg>
      </span>
    );
  }

  const abbr = String(team || 'TM')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 3);
  return (
    <span className={`${baseCls} text-[10px] font-bold text-[#4B5563] tracking-tight`} aria-hidden="true">
      {abbr}
    </span>
  );
}

function WeatherIcon({ kind, className = 'w-4 h-4 text-[#7C3AED]' }) {
  if (kind === 'sun') return <Sun className={className} />;
  if (kind === 'cloud') return <Cloud className={className} />;
  if (kind === 'fog') return <CloudFog className={className} />;
  if (kind === 'rain') return <CloudRain className={className} />;
  if (kind === 'snow') return <CloudSnow className={className} />;
  if (kind === 'storm') return <CloudLightning className={className} />;
  return <CloudSun className={className} />;
}

function RichCards({
  richCards,
  onFindSimilar,
  onRefreshCard,
  refreshing,
  autoRefresh,
  onToggleAutoRefresh,
  onEnableLocation,
  enablingLocation,
}) {
  if (!Array.isArray(richCards) || richCards.length === 0) return null;

  const renderRefreshControls = (lastTs, allowAuto = false) => (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#6B7280]">
      <span>{lastTs ? `Last updated: ${lastTs}` : 'Latest verified data'}</span>
      {onRefreshCard && (
        <div className="flex items-center gap-1.5">
          {allowAuto && onToggleAutoRefresh && (
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              className={`px-2 py-0.5 rounded-lg border text-[11px] font-medium transition ${
                autoRefresh
                  ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]'
                  : 'bg-white border-[#E5E7EB] hover:border-[#D1D5DB] text-[#6B7280]'
              }`}
              title="Toggle 30-second live scoreboard refresh (up to 4 minutes)"
            >
              {autoRefresh ? 'Auto: ON' : 'Auto'}
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => onRefreshCard()}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border border-[#E5E7EB] bg-white hover:border-[#7C3AED] hover:text-[#6D28D9] text-[#374151] font-medium transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin text-[#7C3AED]' : ''}`} />
            <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="mt-3 grid gap-2.5">
      {richCards.map((card, idx) => {
        if (card.type === 'image_gallery') {
          return <ImageGalleryCard key={`img-${idx}`} card={card} onFindSimilar={onFindSimilar} />;
        }
        if (card.type === 'location_permission_required') {
          return (
            <div
              key={`loc-${idx}`}
              className="p-4 rounded-xl bg-white border border-[#DDD6FE] text-xs space-y-3 shadow-2xs"
            >
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-[#7C3AED]" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-semibold text-[#111827] text-sm">{card.title || 'Enable Location'}</div>
                  <p className="text-[#4B5563] leading-relaxed">{card.message}</p>
                </div>
              </div>
              {onEnableLocation && (
                <div className="flex flex-wrap items-center gap-2 pl-11">
                  <button
                    type="button"
                    disabled={enablingLocation}
                    onClick={() => onEnableLocation(card)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold transition disabled:opacity-60"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{enablingLocation ? 'Requesting Location…' : 'Enable Location'}</span>
                  </button>
                </div>
              )}
            </div>
          );
        }
        if (card.type === 'weather') {
          return (
            <div
              key={`wx-${idx}`}
              className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold flex items-center gap-1.5 text-[#111827] text-sm">
                  <WeatherIcon kind={card.icon_kind} className="w-4 h-4 text-[#7C3AED]" />
                  <span>{card.title}</span>
                  {card.condition && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white border border-[#E5E7EB] text-[#4B5563]">
                      {card.condition}
                    </span>
                  )}
                </div>
                {card.observed_at && (
                  <span className="text-[11px] text-[#6B7280]">
                    Updated {card.observed_at} ({card.timezone || 'local'})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-center shrink-0">
                    <WeatherIcon kind={card.icon_kind} className="w-6 h-6 text-[#7C3AED]" />
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-[#111827] leading-tight">
                      {card.temperature_c ?? '—'}°C
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      Feels like <strong className="text-[#111827]">{card.feels_like_c ?? '—'}°C</strong>
                    </div>
                  </div>
                </div>
                <div className="text-xs text-[#6B7280] flex flex-wrap gap-x-4 gap-y-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-[#7C3AED]" />
                    Humidity: <strong className="text-[#111827]">{card.humidity_pct ?? '—'}%</strong>
                  </span>
                  <span>Wind: <strong className="text-[#111827]">{card.wind_kmh ?? '—'} km/h</strong></span>
                  {card.precipitation_mm != null && (
                    <span>Precip: <strong className="text-[#111827]">{card.precipitation_mm} mm</strong></span>
                  )}
                  {card.us_aqi != null && (
                    <span>AQI (US): <strong className="text-[#111827]">{card.us_aqi}</strong></span>
                  )}
                  {card.sunrise && (
                    <span className="inline-flex items-center gap-1">
                      <Sunrise className="w-3.5 h-3.5 text-amber-500" />
                      <strong className="text-[#111827]">{card.sunrise}</strong>
                    </span>
                  )}
                  {card.sunset && (
                    <span className="inline-flex items-center gap-1">
                      <Sunset className="w-3.5 h-3.5 text-orange-500" />
                      <strong className="text-[#111827]">{card.sunset}</strong>
                    </span>
                  )}
                </div>
              </div>

              {Array.isArray(card.hourly) && card.hourly.length > 0 && (
                <div className="pt-2 border-t border-[#E5E7EB]">
                  <div className="text-[11px] font-semibold text-[#4B5563] mb-1.5">Hourly Forecast</div>
                  <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
                    {card.hourly.map((h, hIdx) => (
                      <div
                        key={`${h.time}-${hIdx}`}
                        className="min-w-[74px] p-2 rounded-lg bg-white border border-[#E5E7EB] flex flex-col items-center gap-1 text-center shrink-0"
                      >
                        <span className="text-[11px] text-[#6B7280] font-medium">{h.time}</span>
                        <WeatherIcon kind={h.icon_kind} className="w-4 h-4 text-[#7C3AED]" />
                        <span className="font-semibold text-[#111827]">{h.temp_c ?? '—'}°C</span>
                        {h.rain_pct != null && (
                          <span className="text-[10px] text-[#6B7280]">{h.rain_pct}% rain</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {Array.isArray(card.forecast) && card.forecast.length > 0 && (
                <div className="pt-2 border-t border-[#E5E7EB]">
                  <div className="text-[11px] font-semibold text-[#4B5563] mb-1.5">
                    {card.forecast.length}-Day Forecast
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                    {card.forecast.map((d) => (
                      <div key={d.date} className="p-2 rounded-lg bg-white border border-[#E5E7EB] text-[11px] space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-medium text-[#111827]">{d.date.slice(5)}</span>
                          <WeatherIcon kind={d.icon_kind} className="w-3.5 h-3.5 text-[#7C3AED]" />
                        </div>
                        <div className="text-[#7C3AED] font-semibold">
                          {d.max_c ?? '—'}° / {d.min_c ?? '—'}°C
                        </div>
                        {d.rain_pct != null && <div className="text-[#6B7280]">Rain: {d.rain_pct}%</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {renderRefreshControls(fmtShortTime(card.observed_at), false)}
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
              {renderRefreshControls(fmtShortTime(card.retrieved_at), false)}
            </div>
          );
        }

        if (card.type === 'sports_scorecard' && Array.isArray(card.rows) && card.rows.length > 0) {
          const dateLabel = fmtMatchDate(card.verified_at);
          const timeLabel = fmtShortTime(card.verified_at);
          const headerTop = card.match_meta || card.title;
          const headerSub = [dateLabel, card.venue].filter(Boolean).join(' · ');
          const isMatchLive = /^live$/i.test(String(card.status_badge || ''));
          return (
            <div
              key={`sc-${idx}`}
              className="rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs overflow-hidden text-sm"
            >
              <div className="px-5 py-3.5 border-b border-[#E5E7EB]/80 flex items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-medium text-[#6B7280] truncate">{headerTop}</div>
                  {headerSub && <div className="text-xs text-[#6B7280]">{headerSub}</div>}
                </div>
                {isMatchLive && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live
                  </span>
                )}
              </div>
              <div className="px-5 py-2 divide-y divide-[#E5E7EB]/70">
                {card.rows.map((r, ri) => {
                  const isYet = /yet to bat|scheduled/i.test(String(r.score || ''));
                  return (
                    <div key={ri} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <TeamFlagBadge team={r.team} />
                        <span className="font-semibold text-[#111827] text-[15px] truncate">{r.team}</span>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={isYet ? 'text-sm font-medium text-[#6B7280]' : 'text-xl font-bold tracking-tight text-[#111827] tabular-nums'}>
                          {r.score}
                        </div>
                        {r.overs && (
                          <div className="text-[11px] text-[#6B7280] mt-0.5">{r.overs}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="px-5 py-3 border-t border-[#E5E7EB]/80 bg-[#F8F9FC]/45 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  {card.status_badge && !isMatchLive && (
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F3F4F6] border border-[#E5E7EB] text-[11px] font-semibold text-[#111827]">
                      {card.status_badge}
                    </span>
                  )}
                  {card.run_rate && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-[#E5E7EB] text-[11px] text-[#4B5563]">
                      Current run rate <strong className="text-[#111827] font-mono">{card.run_rate}</strong>
                    </span>
                  )}
                </div>
                {card.status_note && (
                  <div className="text-xs font-medium text-[#111827]">{card.status_note}</div>
                )}
                {card.toss && (
                  <div className="text-[11px] text-[#6B7280]">{card.toss}</div>
                )}
                {renderRefreshControls(timeLabel, isMatchLive)}
              </div>
            </div>
          );
        }

        if (card.type === 'live_news_brief' && Array.isArray(card.items) && card.items.length > 0) {
          const dateLabel = fmtMatchDate(card.verified_at);
          const timeLabel = fmtShortTime(card.verified_at);
          return (
            <div
              key={`lnb-${idx}`}
              className="rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs overflow-hidden text-sm"
            >
              <div className="px-5 py-3.5 border-b border-[#E5E7EB]/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#7C3AED] flex items-center justify-center shrink-0">
                    <Newspaper className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#111827] truncate">{card.title}</div>
                    {dateLabel && <div className="text-[11px] text-[#6B7280]">{dateLabel}</div>}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live
                </span>
              </div>
              <div className="px-5 py-2 divide-y divide-[#E5E7EB]/70">
                {card.items.map((item, ii) => (
                  <div key={ii} className="py-2.5 space-y-1">
                    <div className="text-[13px] font-semibold text-[#111827] leading-snug">{item.headline}</div>
                    {item.summary && (
                      <div className="text-xs text-[#6B7280] leading-relaxed line-clamp-2">{item.summary}</div>
                    )}
                  </div>
                ))}
              </div>
              <div className="px-5 py-2.5 border-t border-[#E5E7EB]/80 bg-[#F8F9FC]/45">
                {renderRefreshControls(timeLabel, false)}
              </div>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}

export default function WebSearchResults({
  citations = [],
  routingInfo = null,
  onFindSimilar = null,
  onRefreshCard = null,
  onEnableLocation = null,
  enablingLocation = false,
  showSources = false,
  cardMode = 'all',
}) {
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [autoCount, setAutoCount] = useState(0);

  const handleRefresh = async () => {
    if (!onRefreshCard || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshCard();
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!autoRefresh || !onRefreshCard || autoCount >= 8) {
      if (autoCount >= 8 && autoRefresh) setAutoRefresh(false);
      return undefined;
    }
    const id = window.setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      setAutoCount((c) => c + 1);
      await handleRefresh();
    }, 30000);
    return () => window.clearInterval(id);
  }, [autoRefresh, autoCount, onRefreshCard]);

  const docCitations =
    cardMode === 'data'
      ? []
      : Array.isArray(citations)
      ? citations.filter((c) => c && c.type !== 'web' && !c.url && c.filename)
      : [];
  const webCitations = showSources && Array.isArray(citations)
    ? citations.filter((c) => c && c.url)
    : [];
  const allRich = Array.isArray(routingInfo?.rich_cards)
    ? routingInfo.rich_cards.filter((rc) => rc && rc.type !== 'news' && rc.type !== 'sports_sources')
    : [];
  const richCards = allRich.filter((rc) => {
    if (cardMode === 'data') return rc.type !== 'image_gallery';
    if (cardMode === 'media') return rc.type === 'image_gallery';
    return true;
  });

  if (docCitations.length === 0 && richCards.length === 0 && webCitations.length === 0) {
    return null;
  }

  return (
    <div className="my-2.5 space-y-2">
      <RichCards
        richCards={richCards}
        onFindSimilar={onFindSimilar}
        onRefreshCard={onRefreshCard ? handleRefresh : null}
        onEnableLocation={onEnableLocation}
        enablingLocation={enablingLocation}
        refreshing={refreshing}
        autoRefresh={autoRefresh}
        onToggleAutoRefresh={() => {
          setAutoCount(0);
          setAutoRefresh((v) => !v);
        }}
      />

      {showSources && webCitations.length > 0 && (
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
