import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns,
  Download,
  ExternalLink,
  Grid3X3,
  Image as ImageIcon,
  LayoutGrid,
  Maximize2,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { resolveApiUrl } from '../services/api';

function buildProxyUrl(rawUrl, download = false) {
  if (!rawUrl) return '';
  const q = `url=${encodeURIComponent(rawUrl)}${download ? '&download=1' : ''}`;
  return resolveApiUrl(`/api/v1/images/proxy/?${q}`);
}

function ImageTile({
  img,
  idx,
  isHero = false,
  carousel = false,
  onPreview,
  onFindSimilar,
  onBroken,
}) {
  // Progressive source fallback: thumbnail -> direct image -> backend SSRF-safe proxy -> hide cleanly
  const [stage, setStage] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const candidates = [
    img.thumbnail_url || img.image_url,
    img.image_url,
    buildProxyUrl(img.image_url || img.thumbnail_url, false),
  ].filter((u, i, arr) => Boolean(u) && arr.indexOf(u) === i);

  const activeSrc = candidates[stage] || '';

  const handleError = () => {
    if (stage + 1 < candidates.length) {
      setStage((s) => s + 1);
    } else {
      onBroken?.(img.image_url || idx);
    }
  };

  if (!activeSrc) return null;

  return (
    <div
      className={`group relative overflow-hidden rounded-xl border border-[#E5E7EB] bg-white transition-all hover:border-[#7C3AED]/50 hover:shadow-sm ${
        carousel
          ? 'shrink-0 w-[210px] sm:w-[236px] aspect-[4/3] snap-start'
          : isHero
          ? 'sm:col-span-2 sm:row-span-2 aspect-[4/3] sm:aspect-auto sm:min-h-[260px]'
          : 'aspect-[4/3]'
      }`}
    >
      {!loaded && (
        <div className="absolute inset-0 bg-[#F3F4F6] animate-pulse flex items-center justify-center">
          <ImageIcon className="w-5 h-5 text-[#9CA3AF]" />
        </div>
      )}

      <img
        src={activeSrc}
        alt={img.title || 'Retrieved visual'}
        loading="lazy"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={handleError}
        onClick={() => onPreview(idx)}
        className={`w-full h-full object-cover cursor-pointer transition-transform duration-300 group-hover:scale-[1.03] ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Index & license pill */}
      <div className="absolute top-2 left-2 flex items-center gap-1 pointer-events-none">
        <span className="px-1.5 py-0.5 rounded-md bg-white/90 backdrop-blur-sm border border-[#E5E7EB] text-[10px] font-semibold text-[#111827] shadow-xs">
          #{idx + 1}
        </span>
        {img.provider === 'openverse' || img.provider === 'wikimedia' ? (
          <span className="px-1.5 py-0.5 rounded-md bg-emerald-50/95 backdrop-blur-sm border border-emerald-200 text-[10px] font-medium text-emerald-700">
            {img.license || 'Open License'}
          </span>
        ) : null}
      </div>

      {/* Top-right expand button */}
      <button
        type="button"
        onClick={() => onPreview(idx)}
        title="Full-screen preview"
        aria-label="Full-screen preview"
        className="absolute top-2 right-2 p-1.5 rounded-lg bg-white/90 hover:bg-white border border-[#E5E7EB] text-[#374151] hover:text-[#7C3AED] opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition shadow-xs"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>

      {/* Bottom caption + quick action bar */}
      <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/75 via-black/45 to-transparent text-white flex flex-col gap-1">
        <div className="text-[11px] font-medium leading-tight line-clamp-1">{img.title}</div>
        <div className="flex items-center justify-between gap-1.5 text-[10px] text-white/85">
          <span className="truncate max-w-[110px]">{img.source_domain}</span>
          <div className="flex items-center gap-1 shrink-0">
            {typeof onFindSimilar === 'function' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFindSimilar(img, idx);
                }}
                title="Find visually similar images"
                className="px-1.5 py-0.5 rounded bg-white/20 hover:bg-[#7C3AED] text-white backdrop-blur-sm inline-flex items-center gap-1 transition"
              >
                <Search className="w-2.5 h-2.5" /> Similar
              </button>
            )}
            <a
              href={buildProxyUrl(img.image_url || img.thumbnail_url, true)}
              download
              onClick={(e) => e.stopPropagation()}
              title="Download image"
              aria-label="Download image"
              className="p-1 rounded bg-white/20 hover:bg-white/35 text-white backdrop-blur-sm transition"
            >
              <Download className="w-2.5 h-2.5" />
            </a>
            <a
              href={img.source_url || img.image_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Open original source"
              aria-label="Open original source"
              className="p-1 rounded bg-white/20 hover:bg-white/35 text-white backdrop-blur-sm transition"
            >
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ImageGalleryCard({ card, onFindSimilar }) {
  const [layout, setLayout] = useState(card?.layout === 'carousel' ? 'carousel' : 'bento');
  const [brokenUrls, setBrokenUrls] = useState({});
  const [lightboxIdx, setLightboxIdx] = useState(null);
  const carouselRef = useRef(null);

  const rawImages = Array.isArray(card?.images) ? card.images : [];
  const visibleImages = rawImages.filter((im, idx) => !brokenUrls[im.image_url || idx]);

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      else if (e.key === 'ArrowRight') {
        setLightboxIdx((i) => (i === null ? null : (i + 1) % visibleImages.length));
      } else if (e.key === 'ArrowLeft') {
        setLightboxIdx((i) => (i === null ? null : (i - 1 + visibleImages.length) % visibleImages.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, visibleImages.length]);

  if (visibleImages.length === 0) return null;

  const activeImg = lightboxIdx !== null ? visibleImages[lightboxIdx] : null;
  const scrollCarousel = (dir) => {
    if (!carouselRef.current) return;
    carouselRef.current.scrollBy({ left: dir * 280, behavior: 'smooth' });
  };

  return (
    <div className="mt-3 p-3.5 sm:p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-3">
      {/* Header & Transparency Bar */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <ImageIcon className="w-4 h-4 text-[#7C3AED] shrink-0" />
              <span className="truncate max-w-[320px]">{card.title || 'Retrieved Visuals'}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-white border border-[#E5E7EB] text-[#6D28D9]">
              <ShieldCheck className="w-3 h-3 text-[#7C3AED]" />
              {card.badge || 'Retrieved from the Web'}
            </span>
          </div>
          {card.disclaimer && (
            <p className="text-[11px] text-[#6B7280] leading-snug">{card.disclaimer}</p>
          )}
          {card.visual_analysis_summary && (
            <p className="text-[11px] text-[#374151] bg-white border border-[#E5E7EB] rounded-lg px-2.5 py-1.5">
              <strong className="text-[#6D28D9]">Visual traits extracted:</strong> {card.visual_analysis_summary}
            </p>
          )}
        </div>

        {/* Layout Selector */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-[#E5E7EB] shrink-0">
          {[
            ['bento', LayoutGrid, 'Bento'],
            ['carousel', Columns, 'Carousel'],
            ['grid', Grid3X3, 'Grid'],
          ].map(([key, Icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLayout(key)}
              title={`${label} layout`}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition ${
                layout === key
                  ? 'bg-[#7C3AED] text-white shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Responsive Image Views */}
      {layout === 'carousel' ? (
        <div className="relative group/car">
          <button
            type="button"
            onClick={() => scrollCarousel(-1)}
            aria-label="Scroll left"
            className="hidden sm:flex absolute left-1.5 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-white/95 border border-[#E5E7EB] shadow-md text-[#111827] hover:text-[#7C3AED] opacity-85 hover:opacity-100"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div
            ref={carouselRef}
            className="flex gap-2.5 overflow-x-auto pb-1.5 snap-x snap-mandatory scroll-smooth"
          >
            {visibleImages.map((im, idx) => (
              <ImageTile
                key={`${im.image_url}-${idx}`}
                img={im}
                idx={idx}
                carousel
                onPreview={setLightboxIdx}
                onFindSimilar={onFindSimilar}
                onBroken={(k) => setBrokenUrls((p) => ({ ...p, [k]: true }))}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => scrollCarousel(1)}
            aria-label="Scroll right"
            className="hidden sm:flex absolute right-1.5 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-white/95 border border-[#E5E7EB] shadow-md text-[#111827] hover:text-[#7C3AED] opacity-85 hover:opacity-100"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      ) : layout === 'bento' ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 auto-rows-[minmax(125px,auto)]">
          {visibleImages.map((im, idx) => (
            <ImageTile
              key={`${im.image_url}-${idx}`}
              img={im}
              idx={idx}
              isHero={idx === 0 && visibleImages.length >= 3}
              onPreview={setLightboxIdx}
              onFindSimilar={onFindSimilar}
              onBroken={(k) => setBrokenUrls((p) => ({ ...p, [k]: true }))}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {visibleImages.map((im, idx) => (
            <ImageTile
              key={`${im.image_url}-${idx}`}
              img={im}
              idx={idx}
              onPreview={setLightboxIdx}
              onFindSimilar={onFindSimilar}
              onBroken={(k) => setBrokenUrls((p) => ({ ...p, [k]: true }))}
            />
          ))}
        </div>
      )}

      {/* Compact attribution footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7280] pt-0.5">
        <span>
          Sources: {(card.providers_used || []).join(', ') || 'web_search'} · Click any image to preview, download, or find similar designs.
        </span>
        {typeof onFindSimilar === 'function' && (
          <button
            type="button"
            onClick={() => onFindSimilar(visibleImages[0], 0)}
            className="text-[#7C3AED] hover:text-[#6D28D9] font-medium inline-flex items-center gap-1"
          >
            <Search className="w-3 h-3" /> Show more like this
          </button>
        )}
      </div>

      {/* Fullscreen Lightbox Preview Modal */}
      {activeImg && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setLightboxIdx(null)}
        >
          <div
            className="bg-white border border-[#E5E7EB] rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111827] truncate">{activeImg.title}</div>
                <div className="text-xs text-[#6B7280] flex flex-wrap items-center gap-2">
                  <span>{activeImg.attribution || activeImg.source_domain}</span>
                  {activeImg.license && <span>· {activeImg.license}</span>}
                  {activeImg.width && activeImg.height && (
                    <span>· {activeImg.width}×{activeImg.height}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                aria-label="Close preview"
                className="p-1.5 rounded-lg hover:bg-[#F3F4F6] text-[#6B7280] hover:text-[#111827]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative bg-[#F8F9FC] flex-1 flex items-center justify-center p-3 sm:p-5 overflow-hidden min-h-[260px]">
              <img
                src={activeImg.image_url || activeImg.thumbnail_url}
                alt={activeImg.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const proxied = buildProxyUrl(activeImg.image_url || activeImg.thumbnail_url, false);
                  if (e.currentTarget.src !== proxied) e.currentTarget.src = proxied;
                }}
                className="max-h-[64vh] max-w-full object-contain rounded-xl shadow-sm"
              />

              {visibleImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setLightboxIdx((lightboxIdx - 1 + visibleImages.length) % visibleImages.length)}
                    aria-label="Previous image"
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/90 hover:bg-white border border-[#E5E7EB] text-[#111827] shadow"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxIdx((lightboxIdx + 1) % visibleImages.length)}
                    aria-label="Next image"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/90 hover:bg-white border border-[#E5E7EB] text-[#111827] shadow"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 bg-white text-xs">
              <div className="text-[#6B7280]">
                Image {lightboxIdx + 1} of {visibleImages.length} · Source: {activeImg.source_domain}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {typeof onFindSimilar === 'function' && (
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = activeImg;
                      const chosenIdx = lightboxIdx;
                      setLightboxIdx(null);
                      onFindSimilar(chosen, chosenIdx);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] text-[#6D28D9] font-semibold inline-flex items-center gap-1.5"
                  >
                    <Search className="w-3.5 h-3.5" /> Find similar images
                  </button>
                )}
                <a
                  href={buildProxyUrl(activeImg.image_url || activeImg.thumbnail_url, true)}
                  download
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#F8F9FC] border border-[#E5E7EB] text-[#111827] font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </a>
                <a
                  href={activeImg.source_url || activeImg.image_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Visit Source
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
