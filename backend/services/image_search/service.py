import datetime
import hashlib
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor, wait as futures_wait
from typing import Any

from .analyzer import analyze_reference_image_for_search, detect_image_search_intent
from .providers import (
    probe_image_accessibility,
    rank_and_deduplicate_images,
    search_ddgs_images,
    search_openverse_images,
    search_wikimedia_images,
)
from services.web_search.config import get_search_config
from services.web_search.orchestrator import _record_web_search_log, check_user_search_rate_limit
from services.web_search.providers import deduplicated_cached_search

_logger = logging.getLogger('nexus.image_search')
_IMG_EXEC = ThreadPoolExecutor(max_workers=3, thread_name_prefix='nexus-img')

IMAGE_RETRIEVAL_SYSTEM_RULES = (
    'VISUAL IMAGE RETRIEVAL GROUNDING:\n'
    '- Relevant web images have been retrieved and are already displayed in a visual gallery card alongside your reply.\n'
    '- NEVER list raw image URLs or say "here are some links" as the primary answer.\n'
    '- Briefly summarize what the retrieved visuals illustrate, highlight key visual styles/variants/licensing notes when helpful, and answer the user question naturally.\n'
    '- CRITICAL TRUTHFULNESS:\n'
    '  1. Always be honest that images shown are retrieved from public web sources (never claim NexusAI generated them).\n'
    '  2. If the user uploaded a reference image and requested similar images, describe the visual characteristics extracted and note that results are visually related web matches (not exact pixel reverse-image search).\n'
    '  3. If the user asked to generate an original AI image and no free image generator is active, clearly explain that original image generation is unavailable on the current free-tier setup and offer the displayed real-world visual references instead.'
)


def execute_image_search(
    query: str,
    *,
    user=None,
    search_mode: str | None = None,
    selected_provider: str = 'auto',
    selected_model: str = '',
    history: list[dict] | None = None,
    visual_parts: list[dict[str, Any]] | None = None,
    prior_image_cards: list[dict[str, Any]] | None = None,
    has_non_image_doc: bool = False,
    max_results: int = 8,
    verify_urls: bool = True,
    force_search: bool = False,
    explicit_intent: str | None = None,
) -> dict[str, Any] | None:
    """
    Executes multi-source keyless visual retrieval (DDGS images, Openverse, Wikimedia Commons/Wikipedia).
    Returns a structured visual bundle with an `image_gallery` rich card, or None if not applicable.
    """
    cfg = get_search_config()
    eff_mode = (search_mode or cfg['default_search_mode'] or 'auto').strip().lower()
    if eff_mode == 'off' or not cfg['enable_web_search']:
        return None

    has_img_att = bool(visual_parts)
    if force_search:
        clean_q = ' '.join(str(query or '').split()).strip()
        if not clean_q:
            return None
        decision = {
            'should_search_images': True,
            'mode': explicit_intent or 'visual_discovery',
            'intent': 'similar_image' if explicit_intent == 'similar_image' else 'image_search',
            'generation_requested_no_model': False,
            'needs_vision_analysis': has_img_att and explicit_intent == 'similar_image',
            'queries': [clean_q],
            'color_hint': None,
            'color_word': '',
            'layout_hint': None,
            'reason': 'Explicit visual search endpoint request.',
        }
    else:
        decision = detect_image_search_intent(
            query,
            history=history,
            has_image_attachment=has_img_att,
            prior_image_cards=prior_image_cards,
            has_non_image_doc=has_non_image_doc,
        )
        if not decision.get('should_search_images'):
            return None

    ok_rpm, rpm_err = check_user_search_rate_limit(user)
    if not ok_rpm:
        return {
            'used_image_search': False,
            'intent': decision.get('intent', 'image_search'),
            'error': rpm_err,
            'rich_cards': [],
            'context_prompt': f'<visual_search_notice>\n{rpm_err}\n</visual_search_notice>',
            'providers_used': [],
            'queries': decision.get('queries') or [],
            'citations': [],
            'cache_hit': False,
            'duration_ms': 0,
        }

    t0 = time.monotonic()
    queries = list(decision.get('queries') or [])
    visual_analysis_summary = ''

    if decision.get('needs_vision_analysis') and visual_parts:
        vis = analyze_reference_image_for_search(visual_parts, user_refinement=query)
        visual_analysis_summary = vis.get('description') or ''
        if vis.get('queries'):
            queries = vis['queries']

    if not queries:
        return None

    primary_topic = queries[0]
    raw_seed = json.dumps({
        'qs': queries,
        'c': decision.get('color_hint'),
        'l': decision.get('layout_hint'),
        'm': min(12, max(4, int(max_results))),
    }, sort_keys=True)
    cache_key = 'nexus:imgsearch:v1:' + hashlib.sha256(raw_seed.encode('utf-8')).hexdigest()[:24]

    def _run_fetch():
        futs: dict[str, Any] = {}
        if cfg['enable_ddgs']:
            futs['ddgs_images'] = _IMG_EXEC.submit(
                search_ddgs_images,
                queries,
                max_results=max(8, max_results + 2),
                safesearch='moderate',
                color_hint=decision.get('color_hint'),
                layout_hint=decision.get('layout_hint'),
            )
        futs['openverse'] = _IMG_EXEC.submit(search_openverse_images, queries, max_results=8, timeout_s=3.2)
        futs['wikimedia'] = _IMG_EXEC.submit(search_wikimedia_images, queries, max_results=6, timeout_s=3.2)

        if futs:
            futures_wait(list(futs.values()), timeout=3.4)
            for f in futs.values():
                if not f.done():
                    f.cancel()

        collected: list[dict[str, Any]] = []
        used: list[str] = []
        for pname, fut in futs.items():
            if not fut.done() or fut.cancelled():
                continue
            try:
                rows = fut.result() or []
                if rows:
                    used.append(pname)
                    collected.extend(rows)
            except Exception as exc:
                _logger.warning('Image provider %s failed: %s', pname, exc)

        ranked, rejected_cnt = rank_and_deduplicate_images(
            collected,
            query=' '.join(queries),
            max_results=max_results,
        )
        if verify_urls and ranked:
            ranked = probe_image_accessibility(ranked, timeout_s=1.5)[:max_results]
        return {
            'images': ranked,
            'providers_used': used,
            'rejected_count': rejected_cnt,
            'raw_count': len(collected),
        }

    batch = deduplicated_cached_search(cache_key, max(90, cfg['cache_ttl_seconds']), _run_fetch)
    images = list(batch.get('images') or [])
    providers_used = list(batch.get('providers_used') or [])
    cache_hit = bool(batch.get('cache_hit', False))
    rejected_cnt = int(batch.get('rejected_count') or 0)
    dur_ms = max(0, int((time.monotonic() - t0) * 1000))

    mode_key = decision.get('mode') or 'visual_discovery'
    is_gen_alt = bool(decision.get('generation_requested_no_model'))
    is_similar = mode_key in ('similar_to_upload', 'followup_visual') or explicit_intent == 'similar_image'

    if is_gen_alt:
        badge = 'Web Reference Alternative'
        disclaimer = (
            'Original AI image generation is not enabled on the current free-tier model catalog. '
            'Showing retrieved real-world visual references from public web sources instead.'
        )
        card_title = f'Visual Reference Inspiration · {primary_topic}'
    elif mode_key == 'similar_to_upload':
        badge = 'Visually Related Web Matches'
        disclaimer = (
            'Visually related web images discovered by analyzing visible objects, colors, and style '
            '(AI-described semantic match, not pixel-exact reverse-image lookup).'
        )
        card_title = f'Visually Similar References · {primary_topic}'
    elif mode_key == 'followup_visual':
        badge = 'Contextual Visual Refinement'
        disclaimer = 'Refined visual results retrieved from public web sources.'
        card_title = f'Related Visuals · {primary_topic}'
    else:
        badge = 'Retrieved from the Web'
        disclaimer = 'Images retrieved from public web & open-license repositories with creator attribution.'
        card_title = f'Visual Results · {primary_topic}'

    gallery_card = {
        'type': 'image_gallery',
        'title': card_title,
        'topic': primary_topic,
        'query': query,
        'queries': queries,
        'badge': badge,
        'disclaimer': disclaimer,
        'layout': 'carousel' if mode_key == 'followup_visual' else 'bento',
        'is_reference_for_generation': is_gen_alt,
        'is_similar_visual_search': is_similar,
        'visual_analysis_summary': visual_analysis_summary,
        'providers_used': providers_used,
        'retrieved_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'images': images,
    }

    web_citations = [
        {
            'type': 'web',
            'index': idx + 1,
            'title': im.get('title') or im.get('source_domain'),
            'publisher': im.get('attribution') or im.get('source_domain'),
            'url': im.get('source_url') or im.get('image_url'),
            'domain': im.get('source_domain'),
            'snippet': f"{im.get('license', 'Web Source')} · {im.get('width') or '?'}×{im.get('height') or '?'}",
            'retrieved_at': gallery_card['retrieved_at'],
            'thumbnail_url': im.get('thumbnail_url'),
            'provider': im.get('provider'),
            'credibility': 'high' if im.get('provider') in ('openverse', 'wikimedia') else 'standard',
        }
        for idx, im in enumerate(images[:6])
    ]

    ctx_lines = [
        '=== VISUAL IMAGE SEARCH CONTEXT (DISPLAYED AUTOMATICALLY IN CHAT GALLERY) ===',
        f'Mode: {mode_key}',
        f'Search queries used: {"; ".join(queries)}',
        f'Retrieved image count: {len(images)} from {", ".join(providers_used) or "none"}',
    ]
    if visual_analysis_summary:
        ctx_lines.append(f'Gemini Reference Image Description: {visual_analysis_summary}')
    if is_gen_alt:
        ctx_lines.append(
            'IMPORTANT DISCLOSURE: The user asked to generate/create an image, which is not active on the free-tier catalog. '
            'State clearly that these are real-world retrieved web references rather than AI-generated creations.'
        )
    if images:
        ctx_lines.append('Retrieved visual items shown in the gallery card above:')
        for idx, im in enumerate(images[:8], 1):
            ctx_lines.append(
                f"  [{idx}] Title: {im['title']} | Source: {im['source_domain']} | License: {im.get('license', 'Web')}"
            )
    else:
        ctx_lines.append(
            'NOTE: Visual image search found no verifiable safe images for this query right now. '
            'Be honest about that limitation and do not invent image URLs.'
        )

    intent_log = 'similar_image' if is_similar else 'image_search'
    _record_web_search_log(
        user=user,
        provider_used=','.join(providers_used) or 'none',
        model_id=selected_model or selected_provider,
        bundle={
            'intent': intent_log,
            'search_mode': mode_key[:16],
            'queries': queries,
            'citations': images,
            'cache_hit': cache_hit,
            'diagnostics': {'rejected_count': rejected_cnt},
        },
        duration_ms=dur_ms,
        success=bool(images),
        err='' if images else 'No safe verified images returned',
    )

    return {
        'used_image_search': True,
        'mode': mode_key,
        'intent': intent_log,
        'queries': queries,
        'providers_used': providers_used,
        'images': images,
        'rich_cards': [gallery_card] if images else [],
        'citations': web_citations,
        'context_prompt': '\n'.join(ctx_lines),
        'cache_hit': cache_hit,
        'duration_ms': dur_ms,
        'visual_analysis_summary': visual_analysis_summary,
        'generation_requested_no_model': is_gen_alt,
    }
