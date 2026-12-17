import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  CloudSun,
  ExternalLink,
  Newspaper,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { api } from '../services/api';

const DEFAULT_CATEGORIES = [
  'All News',
  'India',
  'World',
  'Technology',
  'Business',
  'Sports',
  'Entertainment',
  'Science',
];

const FRESHNESS_OPTIONS = [
  { id: '1h', label: 'Past Hour' },
  { id: '24h', label: '24 Hours' },
  { id: '7d', label: '7 Days' },
];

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

function NewsArticleCard({ article }) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImg = Boolean(article?.thumbnail_url) && !imgFailed;

  const isBreaking = article.freshness_status === 'live_breaking';
  const isRecent = article.freshness_status === 'live_recent';

  return (
    <div className="rounded-xl nexus-surface border border-[var(--border-color)] hover:border-cyan-500/45 transition overflow-hidden flex flex-col justify-between">
      <div>
        {showImg && (
          <div className="h-36 w-full bg-black/30 overflow-hidden border-b border-[var(--border-color)]/60">
            <img
              src={article.thumbnail_url}
              alt={article.headline}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/25 font-medium max-w-[170px] truncate">
              {!showImg && <Newspaper className="w-3 h-3 shrink-0" />}
              <span className="truncate">{article.publisher || article.domain}</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-medium ${
                isBreaking
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : isRecent
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25'
                  : 'bg-slate-500/15 text-slate-300 border-slate-500/25'
              }`}
              title={article.published_at ? fmtTime(article.published_at) : ''}
            >
              <Clock className="w-2.5 h-2.5" />
              {article.age_label || fmtTime(article.published_at) || 'Recent'}
            </span>
          </div>

          <h4 className="text-xs sm:text-[13px] font-semibold leading-snug text-white line-clamp-2">
            {article.headline}
          </h4>

          {article.summary && (
            <p className="text-[11px] nexus-muted leading-relaxed line-clamp-3">
              {article.summary}
            </p>
          )}
        </div>
      </div>

      <div className="px-3 pb-3 pt-1 flex items-center justify-between gap-2 text-[10px]">
        <span className="nexus-muted truncate">
          {article.published_at ? fmtTime(article.published_at) : article.domain}
        </span>
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 font-medium shrink-0 transition"
        >
          Read Full Article <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}

function LiveNewsCardPanel({ card }) {
  const [liveCard, setLiveCard] = useState(card);
  const [activeCat, setActiveCat] = useState(card?.category || 'All News');
  const [freshness, setFreshness] = useState(card?.freshness || '24h');
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    setLiveCard(card);
    setActiveCat(card?.category || 'All News');
    setFreshness(card?.freshness || '24h');
  }, [card]);

  const fetchUpdate = async (nextCat, nextFresh, force = false) => {
    setLoading(true);
    setErrMsg('');
    try {
      const updated = await api('news/live/', 'POST', {
        query: nextCat === 'All News' ? (liveCard?.query || '') : `${nextCat} news`,
        category: nextCat,
        freshness: nextFresh,
        force_refresh: force,
      });
      if (updated && updated.type === 'news') {
        setLiveCard(updated);
      }
    } catch (e) {
      setErrMsg(e?.message || 'Unable to refresh live news right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => {
      fetchUpdate(activeCat, freshness, true);
    }, 60000);
    return () => clearInterval(timer);
  }, [autoRefresh, activeCat, freshness]);

  const categories = Array.isArray(liveCard?.categories) && liveCard.categories.length
    ? liveCard.categories
    : DEFAULT_CATEGORIES;

  const articles = Array.isArray(liveCard?.articles) ? liveCard.articles : [];
  const filteredLocal = useMemo(() => {
    if (activeCat === 'All News') return articles;
    const sub = articles.filter(
      (a) => String(a?.category || '').toLowerCase() === activeCat.toLowerCase()
    );
    return sub.length > 0 ? sub : articles;
  }, [articles, activeCat]);

  const handleCategoryClick = (cat) => {
    setActiveCat(cat);
    const hasMatch =
      cat === 'All News'
        ? articles.length > 0
        : articles.some((a) => String(a?.category || '').toLowerCase() === cat.toLowerCase());
    if (!hasMatch || cat !== (liveCard?.category || 'All News')) {
      fetchUpdate(cat, freshness, false);
    }
  };

  const handleFreshnessClick = (fw) => {
    setFreshness(fw);
    fetchUpdate(activeCat, fw, true);
  };

  return (
    <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-cyan-500/10 via-slate-900/60 to-violet-500/10 border border-cyan-500/30 space-y-3">
      {/* Header + Live Status + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <Newspaper className="w-4 h-4 text-cyan-300" />
          <span className="text-xs sm:text-sm font-semibold text-white">
            {liveCard?.title || 'Live Verified News Coverage'}
          </span>
          {liveCard?.rejected_outdated_count > 0 && (
            <span
              className="hidden sm:inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/25"
              title="Outdated articles automatically filtered by freshness guard"
            >
              <ShieldCheck className="w-3 h-3" /> {liveCard.rejected_outdated_count} stale filtered
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          {liveCard?.last_updated && (
            <span className="nexus-muted">
              Updated: {fmtTime(liveCard.last_updated)}
            </span>
          )}
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-2 py-1 rounded-lg border transition ${
              autoRefresh
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'nexus-surface text-slate-300 border-[var(--border-color)] hover:border-cyan-500/40'
            }`}
            title="Toggle automatic 60s shared-cache refresh"
          >
            Auto: {autoRefresh ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => fetchUpdate(activeCat, freshness, true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Category & Freshness Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              disabled={loading}
              onClick={() => handleCategoryClick(cat)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition border ${
                activeCat === cat
                  ? 'bg-violet-600/80 text-white border-violet-400/60'
                  : 'nexus-surface nexus-muted border-[var(--border-color)] hover:text-white hover:border-violet-500/40'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          {FRESHNESS_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={loading}
              onClick={() => handleFreshnessClick(opt.id)}
              className={`px-2 py-0.5 rounded-lg text-[10px] font-medium border transition ${
                freshness === opt.id
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'nexus-surface nexus-muted border-[var(--border-color)] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {(liveCard?.notice || errMsg) && (
        <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[11px]">
          {errMsg || liveCard.notice}
        </div>
      )}

      {/* Loading Skeleton or Responsive News Grid */}
      {loading ? (
        <div className="grid sm:grid-cols-2 gap-3">
          {[1, 2, 3, 4].map((k) => (
            <div
              key={k}
              className="p-3 rounded-xl nexus-surface border border-[var(--border-color)] space-y-2.5 animate-pulse"
            >
              <div className="h-24 rounded-lg bg-cyan-500/10" />
              <div className="h-3 bg-violet-500/20 rounded w-3/4" />
              <div className="h-3 bg-violet-500/10 rounded w-full" />
              <div className="h-3 bg-violet-500/10 rounded w-2/3" />
            </div>
          ))}
        </div>
      ) : filteredLocal.length > 0 ? (
        <div className="grid sm:grid-cols-2 gap-3">
          {filteredLocal.slice(0, 8).map((art, i) => (
            <NewsArticleCard key={art.url || `${art.headline}-${i}`} article={art} />
          ))}
        </div>
      ) : (
        <div className="p-4 rounded-xl nexus-surface border border-[var(--border-color)] text-xs nexus-muted text-center">
          No verified current articles matched this category and timeframe. Try expanding freshness to 7 Days or clicking Refresh.
        </div>
      )}

      {/* Verified Source Citations Strip */}
      {filteredLocal.length > 0 && (
        <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="uppercase tracking-wider nexus-muted mr-1">Verified Sources:</span>
          {filteredLocal.slice(0, 8).map((a, idx) => (
            <a
              key={`${a.url}-${idx}`}
              href={a.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full nexus-surface border border-[var(--border-color)] hover:border-cyan-400 text-cyan-300 transition"
            >
              <span>[{idx + 1}]</span>
              <span className="max-w-[130px] truncate">{a.publisher || a.domain}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function RichCards({ richCards }) {
  if (!Array.isArray(richCards) || richCards.length === 0) return null;

  return (
    <div className="mt-3 grid gap-2.5">
      {richCards.map((card, idx) => {
        if (card.type === 'news') {
          return <LiveNewsCardPanel key={`news-${idx}`} card={card} />;
        }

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
  const webCitations = Array.isArray(citations)
    ? citations.filter((c) => c && c.url)
    : [];
  const richCards = Array.isArray(routingInfo?.rich_cards)
    ? routingInfo.rich_cards.filter((rc) => rc && rc.type !== 'sports_sources')
    : [];
  const hasNewsCard = richCards.some((rc) => rc.type === 'news');

  if (docCitations.length === 0 && richCards.length === 0 && webCitations.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2.5">
      <RichCards richCards={richCards} />

      {!hasNewsCard && webCitations.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[10px] uppercase tracking-wider nexus-muted mr-1">Sources:</span>
          {webCitations.slice(0, 6).map((c, idx) => (
            <a
              key={`${c.url}-${idx}`}
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full nexus-surface border border-[var(--border-color)] hover:border-cyan-400 text-cyan-300 transition"
              title={c.title}
            >
              <span>[{c.index || idx + 1}]</span>
              <span className="max-w-[140px] truncate">{c.publisher || c.domain || c.title}</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          ))}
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
