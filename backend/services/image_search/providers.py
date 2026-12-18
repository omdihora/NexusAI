import re
from typing import Any
from urllib.parse import urlparse

import httpx

from services.web_search.config import get_search_config, is_circuit_open, record_provider_outcome
from services.web_search.providers import _cache_get, _cache_set, _domain_of
from services.web_search.security import sanitize_untrusted_web_text, validate_public_url

WIKIMEDIA_UA = 'NexusAIBot/2.0 (https://github.com/omdihora/NexusAI; omdihora62@gmail.com)'

WATERMARKED_STOCK_DOMAINS = (
    'alamy.com',
    'shutterstock.com',
    'depositphotos.com',
    'gettyimages.com',
    'istockphoto.com',
    'dreamstime.com',
    '123rf.com',
    'vecteezy.com',
    'freepik.com',
    'stock.adobe.com',
    'pond5.com',
)

CLEAN_SOURCE_DOMAINS = (
    'wikimedia.org',
    'wikipedia.org',
    'openverse.org',
    'unsplash.com',
    'pexels.com',
    'pixabay.com',
    'nasa.gov',
    'staticflickr.com',
    'britannica.com',
    'smithsonianmag.com',
    'nationalgeographic.com',
    'behance.net',
    'dribbble.com',
    'archdaily.com',
    'dezeen.com',
)

NSFW_OR_SPAM_RE = re.compile(
    r'\b(?:nsfw|porn|xxx|nude|nudity|cleavage|lingerie|bikini\s+hot|erotic|sexy\s+actress|boudoir|onlyfans|hentai|adult\s+only|gambling|casino\s+bonus)\b',
    re.I,
)

LOW_VALUE_EXT_RE = re.compile(r'\.(?:svg|ico|bmp|tiff?)(?:\?|$)', re.I)

QUERY_STOPWORDS = {
    'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'and', 'or',
    'image', 'images', 'photo', 'photos', 'picture', 'pictures', 'pic', 'pics', 'wallpaper', 'wallpapers',
    'show', 'me', 'find', 'give', 'get', 'search', 'look', 'like', 'similar', 'related', 'more',
    'design', 'ideas', 'inspiration', 'reference', 'references', 'please', 'can', 'you',
}


def _extract_query_terms(query: str) -> list[str]:
    toks = re.findall(r'[A-Za-z0-9\u0900-\u0d7f]{2,}', str(query or '').lower())
    return [t for t in toks if t not in QUERY_STOPWORDS][:12]


def _relevance_score(query_terms: list[str], title: str, image_url: str, domain: str, width: int | None, height: int | None, provider: str) -> float:
    hay = f'{title} {urlparse(image_url).path} {domain}'.lower()
    if NSFW_OR_SPAM_RE.search(hay):
        return -1.0

    score = 0.0
    if query_terms:
        hits = sum(1 for t in query_terms if t in hay)
        ratio = hits / len(query_terms)
        score += ratio * 4.5
        # Guard against completely off-topic spam results (especially from DDGS/Bing when query terms are 2+)
        if len(query_terms) >= 2 and hits == 0 and provider.startswith('ddgs'):
            return -0.5
        if len(query_terms) == 1 and hits == 0 and provider.startswith('ddgs'):
            return -0.3

    if any(domain == d or domain.endswith('.' + d) for d in CLEAN_SOURCE_DOMAINS):
        score += 1.6
    if any(domain == d or domain.endswith('.' + d) for d in WATERMARKED_STOCK_DOMAINS):
        score -= 1.8

    if width and height:
        min_dim = min(width, height)
        if min_dim >= 600:
            score += 0.9
        elif min_dim >= 300:
            score += 0.45
        elif min_dim < 120:
            score -= 2.0

    if provider == 'openverse':
        score += 0.65
    elif provider in ('wikimedia', 'wikipedia'):
        score += 0.85

    if LOW_VALUE_EXT_RE.search(image_url):
        score -= 0.7

    return round(score, 3)


def _safe_int(val: Any) -> int | None:
    try:
        n = int(val)
        return n if 0 < n <= 20000 else None
    except (TypeError, ValueError):
        return None


def _normalize_candidate(
    *,
    title: str,
    image_url: str,
    thumbnail_url: str = '',
    source_url: str = '',
    attribution: str = '',
    license_name: str = '',
    license_url: str = '',
    width: int | None = None,
    height: int | None = None,
    provider: str = 'ddgs_images',
    query: str = '',
) -> dict[str, Any] | None:
    ok_img, clean_img, _ = validate_public_url(image_url)
    if not ok_img:
        return None

    clean_thumb = clean_img
    if thumbnail_url:
        ok_th, parsed_th, _ = validate_public_url(thumbnail_url)
        if ok_th:
            clean_thumb = parsed_th

    clean_src = clean_img
    if source_url:
        ok_sr, parsed_sr, _ = validate_public_url(source_url)
        if ok_sr:
            clean_src = parsed_sr

    dom = _domain_of(clean_src) or _domain_of(clean_img)
    safe_title = sanitize_untrusted_web_text(title or dom or 'Visual Reference', max_chars=180)
    if NSFW_OR_SPAM_RE.search(f'{safe_title} {dom} {clean_img}'):
        return None

    w = _safe_int(width)
    h = _safe_int(height)
    if w and h and (w < 140 or h < 140):
        return None

    aspect = round(w / h, 2) if (w and h) else 1.33
    return {
        'title': safe_title,
        'image_url': clean_img,
        'thumbnail_url': clean_thumb,
        'source_url': clean_src,
        'source_domain': dom,
        'attribution': sanitize_untrusted_web_text(attribution or dom, max_chars=140),
        'license': sanitize_untrusted_web_text(license_name, max_chars=64),
        'license_url': license_url if validate_public_url(license_url)[0] else '',
        'width': w,
        'height': h,
        'aspect_ratio': aspect,
        'provider': provider,
        'query': query,
    }


def search_ddgs_images(
    queries: list[str],
    *,
    max_results: int = 10,
    safesearch: str = 'moderate',
    color_hint: str | None = None,
    layout_hint: str | None = None,
) -> list[dict[str, Any]]:
    if not queries or is_circuit_open('ddgs_images'):
        return []
    from ddgs import DDGS

    out: list[dict[str, Any]] = []
    any_ok = False
    last_err = ''
    per_q = max(4, min(12, max_results))

    for q in queries[:1]:
        try:
            kwargs: dict[str, Any] = {
                'max_results': per_q,
                'safesearch': safesearch if safesearch in ('on', 'moderate', 'off') else 'moderate',
                'region': 'us-en',
            }
            if color_hint:
                kwargs['color'] = color_hint
            if layout_hint in ('Square', 'Tall', 'Wide'):
                kwargs['layout'] = layout_hint

            with DDGS(timeout=4) as ddgs:
                rows = list(ddgs.images(q, **kwargs))
            any_ok = True
            for r in rows or []:
                cand = _normalize_candidate(
                    title=str(r.get('title') or ''),
                    image_url=str(r.get('image') or ''),
                    thumbnail_url=str(r.get('thumbnail') or ''),
                    source_url=str(r.get('url') or ''),
                    attribution=str(r.get('source') or ''),
                    license_name='Web Source (Check Rights)',
                    width=r.get('width'),
                    height=r.get('height'),
                    provider='ddgs_images',
                    query=q,
                )
                if cand:
                    out.append(cand)
        except Exception as exc:
            last_err = str(exc)

    record_provider_outcome('ddgs_images', any_ok, last_err if not any_ok else '')
    return out


def search_openverse_images(queries: list[str], *, max_results: int = 8, timeout_s: float = 3.5) -> list[dict[str, Any]]:
    if not queries or is_circuit_open('openverse'):
        return []

    out: list[dict[str, Any]] = []
    any_ok = False
    last_err = ''
    headers = {'User-Agent': WIKIMEDIA_UA}

    with httpx.Client(timeout=timeout_s, follow_redirects=False, headers=headers) as client:
        for q in queries[:1]:
            try:
                resp = client.get(
                    'https://api.openverse.org/v1/images/',
                    params={
                        'q': q,
                        'mature': 'false',
                        'page_size': max(4, min(12, max_results)),
                    },
                )
                if resp.status_code != 200:
                    last_err = f'Openverse HTTP {resp.status_code}'
                    continue
                any_ok = True
                data = resp.json() or {}
                for row in data.get('results') or []:
                    if row.get('mature'):
                        continue
                    lic = str(row.get('license') or '').upper()
                    ver = str(row.get('license_version') or '').strip()
                    lic_lbl = f'CC {lic} {ver}'.strip() if lic else 'Open License'
                    creator = str(row.get('creator') or row.get('source') or 'Openverse Contributor').strip()
                    cand = _normalize_candidate(
                        title=str(row.get('title') or q),
                        image_url=str(row.get('url') or ''),
                        thumbnail_url=str(row.get('thumbnail') or row.get('url') or ''),
                        source_url=str(row.get('foreign_landing_url') or row.get('url') or ''),
                        attribution=creator,
                        license_name=lic_lbl,
                        license_url=str(row.get('license_url') or ''),
                        width=row.get('width'),
                        height=row.get('height'),
                        provider='openverse',
                        query=q,
                    )
                    if cand:
                        out.append(cand)
            except Exception as exc:
                last_err = str(exc)

    record_provider_outcome('openverse', any_ok, last_err if not any_ok else '')
    return out


def _strip_html(raw: str) -> str:
    return re.sub(r'<[^>]+>', ' ', str(raw or '')).strip()


def search_wikimedia_images(queries: list[str], *, max_results: int = 8, timeout_s: float = 3.5) -> list[dict[str, Any]]:
    """
    Retrieves high-res public-domain / CC images from Wikimedia Commons API, falling back
    to Wikipedia PageImages API if Commons CirrusSearch experiences transient load.
    """
    if not queries or is_circuit_open('wikimedia'):
        return []

    out: list[dict[str, Any]] = []
    any_ok = False
    last_err = ''
    headers = {'User-Agent': WIKIMEDIA_UA}
    commons_busy = bool(_cache_get('nexus:img:commons_busy'))

    with httpx.Client(timeout=min(3.5, timeout_s), follow_redirects=False, headers=headers) as client:
        for q in queries[:1]:
            got_from_commons = False
            if not commons_busy:
                try:
                    resp = client.get(
                        'https://commons.wikimedia.org/w/api.php',
                        params={
                            'action': 'query',
                            'generator': 'search',
                            'gsrsearch': q,
                            'gsrnamespace': 6,
                            'gsrlimit': max(4, min(10, max_results)),
                            'prop': 'imageinfo',
                            'iiprop': 'url|size|mime|extmetadata',
                            'iiurlwidth': 960,
                            'format': 'json',
                        },
                    )
                    if resp.status_code == 200:
                        payload = resp.json() or {}
                        if not payload.get('error'):
                            any_ok = True
                            pages = (payload.get('query') or {}).get('pages') or {}
                            for page in pages.values():
                                infos = page.get('imageinfo') or []
                                if not infos:
                                    continue
                                ii = infos[0]
                                mime = str(ii.get('mime') or '').lower()
                                if mime and not mime.startswith('image/'):
                                    continue
                                if 'svg' in mime or 'tiff' in mime:
                                    continue
                                meta = ii.get('extmetadata') or {}
                                lic = _strip_html((meta.get('LicenseShortName') or {}).get('value') or 'Wikimedia Commons')
                                artist = _strip_html((meta.get('Artist') or {}).get('value') or 'Wikimedia Commons')
                                lic_url = str((meta.get('LicenseUrl') or {}).get('value') or '')
                                raw_title = str(page.get('title') or '').replace('File:', '', 1).rsplit('.', 1)[0].replace('_', ' ')
                                cand = _normalize_candidate(
                                    title=raw_title or q,
                                    image_url=str(ii.get('url') or ''),
                                    thumbnail_url=str(ii.get('thumburl') or ii.get('url') or ''),
                                    source_url=str(ii.get('descriptionurl') or ii.get('url') or ''),
                                    attribution=artist or 'Wikimedia Commons',
                                    license_name=lic or 'Wikimedia Commons',
                                    license_url=lic_url,
                                    width=ii.get('width'),
                                    height=ii.get('height'),
                                    provider='wikimedia',
                                    query=q,
                                )
                                if cand:
                                    out.append(cand)
                                    got_from_commons = True
                        else:
                            err_code = str((payload.get('error') or {}).get('code') or 'commons_error')
                            last_err = err_code
                            if 'busy' in err_code.lower():
                                _cache_set('nexus:img:commons_busy', 1, 180)
                    else:
                        last_err = f'Wikimedia HTTP {resp.status_code}'
                except Exception as exc:
                    last_err = str(exc)

            # Fallback to Wikipedia PageImages (does not depend on heavy CirrusSearch File: index)
            if not got_from_commons:
                try:
                    r_wp = client.get(
                        'https://en.wikipedia.org/w/api.php',
                        params={
                            'action': 'query',
                            'generator': 'search',
                            'gsrsearch': q,
                            'gsrlimit': 5,
                            'prop': 'pageimages|info',
                            'piprop': 'original|thumbnail',
                            'pithumbsize': 960,
                            'inprop': 'url',
                            'format': 'json',
                        },
                    )
                    if r_wp.status_code == 200:
                        any_ok = True
                        wp_pages = (r_wp.json().get('query') or {}).get('pages') or {}
                        for wp in wp_pages.values():
                            orig = wp.get('original') or {}
                            th = wp.get('thumbnail') or {}
                            img_u = orig.get('source') or th.get('source') or ''
                            th_u = th.get('source') or img_u
                            if not img_u:
                                continue
                            cand = _normalize_candidate(
                                title=str(wp.get('title') or q),
                                image_url=str(img_u),
                                thumbnail_url=str(th_u),
                                source_url=str(wp.get('fullurl') or img_u),
                                attribution='Wikipedia / Wikimedia Commons',
                                license_name='Wikimedia / Wikipedia',
                                width=orig.get('width') or th.get('width'),
                                height=orig.get('height') or th.get('height'),
                                provider='wikimedia',
                                query=q,
                            )
                            if cand:
                                out.append(cand)
                except Exception as exc:
                    last_err = last_err or str(exc)

    record_provider_outcome('wikimedia', any_ok, last_err if not any_ok else '')
    return out


def rank_and_deduplicate_images(
    candidates: list[dict[str, Any]],
    *,
    query: str,
    max_results: int = 8,
) -> tuple[list[dict[str, Any]], int]:
    """
    Validates relevance, deduplicates across providers/URLs/titles, demotes watermarked
    stock sites, and ranks cleanly. Returns (ranked_images, rejected_count).
    """
    terms = _extract_query_terms(query)
    seen_urls: set[str] = set()
    seen_titles: set[str] = set()
    scored: list[tuple[float, dict[str, Any]]] = []
    rejected = 0

    for item in candidates:
        img_u = str(item.get('image_url') or '').strip()
        th_u = str(item.get('thumbnail_url') or img_u).strip()
        norm_key = img_u.split('?', 1)[0].rstrip('/').lower()
        th_key = th_u.split('?', 1)[0].rstrip('/').lower()
        t_key = re.sub(r'[^a-z0-9]+', ' ', str(item.get('title') or '').lower()).strip()[:60]
        if not img_u or norm_key in seen_urls or th_key in seen_urls:
            continue

        sc = _relevance_score(
            terms,
            str(item.get('title') or ''),
            img_u,
            str(item.get('source_domain') or ''),
            item.get('width'),
            item.get('height'),
            str(item.get('provider') or ''),
        )
        if sc < 0.0:
            rejected += 1
            continue

        if t_key and len(t_key) > 12 and t_key in seen_titles and not item.get('provider') == 'wikimedia':
            continue

        seen_urls.add(norm_key)
        if th_key:
            seen_urls.add(th_key)
        if t_key:
            seen_titles.add(t_key)

        scored.append((sc, {**item, 'relevance_score': sc}))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    # Cap duplicate domain noise at max 2 images per domain unless pool is small
    final: list[dict[str, Any]] = []
    dom_counts: dict[str, int] = {}
    deferred: list[dict[str, Any]] = []

    for _, row in scored:
        d = row.get('source_domain') or ''
        if dom_counts.get(d, 0) >= 2:
            deferred.append(row)
            continue
        dom_counts[d] = dom_counts.get(d, 0) + 1
        final.append(row)
        if len(final) >= max_results:
            break

    if len(final) < max_results and deferred:
        for row in deferred:
            final.append(row)
            if len(final) >= max_results:
                break

    for idx, row in enumerate(final, 1):
        row['index'] = idx
    return final, rejected


def probe_image_accessibility(images: list[dict[str, Any]], timeout_s: float = 1.6) -> list[dict[str, Any]]:
    """
    Parallel best-effort verification that candidate image URLs return valid 2xx/image headers
    so broken links are replaced cleanly by verified thumbnails or dropped before UI render.
    Trusts already-verified Wikimedia/Openverse CDNs and Bing thumbnail proxies without blocking.
    """
    if not images:
        return []
    from concurrent.futures import ThreadPoolExecutor, wait as futures_wait

    headers = {'User-Agent': WIKIMEDIA_UA, 'Accept': 'image/*,*/*;q=0.8'}
    trusted_hosts = ('upload.wikimedia.org', 'thumb.wikimedia.org', 'api.openverse.org', 'mm.bing.net', 'images.unsplash.com')

    def _probe_one(img: dict[str, Any]) -> dict[str, Any] | None:
        target = img.get('thumbnail_url') or img.get('image_url') or ''
        if not target:
            return None
        dom = _domain_of(target)
        if img.get('provider') in ('wikimedia', 'openverse') or any(dom.endswith(h) for h in trusted_hosts):
            return img
        try:
            with httpx.Client(timeout=timeout_s, follow_redirects=False, headers=headers) as client:
                r = client.head(target)
                if r.status_code in (405, 403):
                    r = client.get(target, headers={**headers, 'Range': 'bytes=0-64'})
                if r.status_code < 400 or r.status_code == 416:
                    ctype = (r.headers.get('content-type') or '').lower()
                    if not ctype or ctype.startswith('image/') or 'octet-stream' in ctype:
                        return img
                if img.get('thumbnail_url') and img['thumbnail_url'] != img['image_url']:
                    return {**img, 'image_url': img['thumbnail_url']}
                return None
        except Exception:
            if img.get('thumbnail_url') and img['thumbnail_url'] != img['image_url']:
                return {**img, 'image_url': img['thumbnail_url']}
            return img

    slice_imgs = images[:10]
    checked: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=6, thread_name_prefix='nexus-imgprobe') as pool:
        futs = [pool.submit(_probe_one, im) for im in slice_imgs]
        futures_wait(futs, timeout=max(1.2, timeout_s + 0.3))
        for im, f in zip(slice_imgs, futs):
            if f.done() and not f.cancelled():
                try:
                    res = f.result()
                    if res is not None:
                        checked.append(res)
                except Exception:
                    checked.append(im)
            else:
                f.cancel()
                checked.append(im)
    return checked or images
