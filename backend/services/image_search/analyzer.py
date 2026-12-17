import json
import os
import re
from typing import Any

from services.web_search.security import scrub_sensitive_from_query

EXPLICIT_IMAGE_REQUEST_RE = re.compile(
    r'\b(?:'
    r'images?|photos?|photographs?|pictures?|pics|wallpapers?|backgrounds?|posters?|thumbnails?|'
    r'visuals?|visual\s+references?|design\s+inspiration|ui\s+inspiration|moodboard|lookbook|'
    r'screenshots?|illustrations?|artworks?|logos?|icons?|banners?|infographics?|diagrams?|'
    r'what\s+does\s+.{2,50}\s+look\s+like|how\s+does\s+.{2,50}\s+look\s+like|'
    r'show\s+me\s+(?:pictures|photos|images|visuals|examples|designs|logos|outfits|interiors|wallpapers)|'
    r'तस्वीर(?:ें)?|फोटो|चित्र|છબી|ફોટો|ચિત્ર'
    r')\b',
    re.I,
)

VISUAL_DISCOVERY_NOUN_RE = re.compile(
    r'^\s*(?:show|find|search|get|give)\s+(?:me\s+)?(?:some\s+|few\s+|more\s+)?'
    r'(?:aesthetic\s+|minimal(?:ist)?\s+|modern\s+|luxury\s+|vintage\s+|dark\s+|white\s+)?'
    r'(?:interior\s+design|ui\s+design|web\s+design|logo\s+design|architecture|travel\s+destinations?|places?\s+to\s+visit|'
    r'fashion\s+outfits?|cars?|supercars?|sneakers?|watches?|landscapes?|mountains?|beaches?|temples?|monuments?)\b',
    re.I,
)

IMAGE_GENERATION_RE = re.compile(
    r'\b(?:generate|create|draw|paint|sketch|render|make|design)\s+(?:me\s+)?(?:an?\s+)?'
    r'(?:[a-z0-9-]+\s+){0,4}'
    r'(?:image|photo|picture|illustration|artwork|painting|logo|poster|wallpaper|avatar|portrait|3d\s+render|banner|icon)\b',
    re.I,
)

SIMILAR_UPLOAD_RE = re.compile(
    r'\b(?:similar\s+(?:images?|photos?|pictures?|designs?|styles?|looks?|ones?|products?|wallpapers?)|'
    r'find\s+(?:me\s+)?(?:more\s+)?like\s+(?:this|that|it|the\s+uploaded)|'
    r'look\s+like\s+this|inspired\s+by\s+this|match(?:ing)?\s+(?:images?|designs?|styles?)|'
    r'alternatives?\s+to\s+this|variations?\s+of\s+this)\b',
    re.I,
)

ORDINAL_MAP = {
    'first': 0, '1st': 0,
    'second': 1, '2nd': 1,
    'third': 2, '3rd': 2,
    'fourth': 3, '4th': 3,
    'fifth': 4, '5th': 4,
    'sixth': 5, '6th': 5,
    'last': -1,
}

FOLLOWUP_VISUAL_RE = re.compile(
    r'\b(?:show\s+more\s+like\s+(?:this|these|that)|more\s+like\s+(?:this|the\s+(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last))|'
    r'find\s+(?:similar\s+)?(?:images?|photos?|designs?)?\s*like\s+(?:this|that|the\s+(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|last)(?:\s+one)?)|'
    r'show\s+(?:another|more|different)\s+(?:design|designs|style|styles|option|options|angle|angles|color|colours?)|'
    r'similar\s+(?:images?|ones?)\s+in\s+[a-z]+|'
    r'in\s+(?:white|black|dark|blue|red|green|gold|pastel|minimalist|modern|vintage)(?:\s+instead|\s+too)?)\b',
    re.I,
)

COLOR_WORDS = {
    'red': 'Red', 'orange': 'Orange', 'yellow': 'Yellow', 'green': 'Green',
    'teal': 'Teal', 'blue': 'Blue', 'purple': 'Purple', 'pink': 'Pink',
    'white': 'White', 'gray': 'Gray', 'grey': 'Gray', 'black': 'Black', 'brown': 'Brown',
}

CODING_OR_CASUAL_SKIP_RE = re.compile(
    r'(?:\b(?:python|javascript|typescript|react|django|sql|html|css|dockerfile|json|regex|algorithm|error\s+traceback|stack\s*trace|def\s+\w+|function\s+\w+)\b|'
    r'^\s*(?:hi+|hello+|hey+|good\s+(?:morning|evening|night)|thanks?|thank\s+you|how\s+are\s+you|bye+)\b)',
    re.I,
)

PURE_TEXT_DOC_RE = re.compile(
    r'\b(?:translate\s+the\s+following|summarize\s+this|fix\s+(?:my|this)\s+code|write\s+(?:an?\s+)?(?:essay|email|poem|story|cover\s+letter))\b',
    re.I,
)


def _strip_visual_filler(text: str) -> str:
    clean = ' '.join(str(text or '').split()).strip()
    prefixes = [
        r'^(?:please\s+|can\s+you\s+|could\s+you\s+|hey\s+|hi\s+)*'
        r'(?:show\s+me\s+|find\s+(?:me\s+)?|search\s+(?:for\s+)?|get\s+(?:me\s+)?|give\s+(?:me\s+)?|look\s+up\s+|generate\s+(?:me\s+)?|create\s+(?:me\s+)?|draw\s+(?:me\s+)?|make\s+(?:me\s+)?)',
        r'^(?:some\s+|few\s+|high[\s-]?resolution\s+|hd\s+|4k\s+|best\s+|top\s+|beautiful\s+|realistic\s+)?'
        r'(?:images?|photos?|photographs?|pictures?|pics|wallpapers?|illustrations?|artworks?|references?|visuals?|examples?)\s+(?:of|for|about|showing|depicting)?\s*',
    ]
    for pat in prefixes:
        clean = re.sub(pat, '', clean, flags=re.I).strip()
    return scrub_sensitive_from_query(clean.strip(' ?.!'))


def _resolve_ordinal_from_history(query: str, prior_image_cards: list[dict[str, Any]] | None) -> dict[str, Any] | None:
    if not prior_image_cards:
        return None
    latest_card = prior_image_cards[-1]
    imgs = latest_card.get('images') or []
    if not imgs:
        return None

    low = (query or '').lower()
    m_num = re.search(r'#(\d+)|image\s*(\d+)', low)
    if m_num:
        n = int(m_num.group(1) or m_num.group(2)) - 1
        if 0 <= n < len(imgs):
            return imgs[n]
    for word, idx in ORDINAL_MAP.items():
        if re.search(rf'(?:^|\W){re.escape(word)}(?:\s+one|\s+image|\s+photo|\s+design|$|\W)', low):
            try:
                return imgs[idx]
            except IndexError:
                return imgs[0]
    return imgs[0]


def _extract_color_hint(query: str) -> tuple[str | None, str]:
    low = (query or '').lower()
    for w, ddgs_col in COLOR_WORDS.items():
        if re.search(rf'\b(?:in|with|using)?\s*{w}\b', low):
            return ddgs_col, w
    return None, ''


def analyze_reference_image_for_search(
    visual_parts: list[dict[str, Any]],
    user_refinement: str = '',
    prior_summary: str = '',
) -> dict[str, Any]:
    """
    Uses existing configured GEMINI_API_KEY multimodal model to describe visible objects,
    colors, composition, and style in an uploaded image and convert them into optimized
    web image search queries. Never claims exact pixel reverse-image matching.
    """
    api_key = os.getenv('GEMINI_API_KEY', '').strip()
    if not visual_parts or not api_key or os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() != 'true':
        fallback_q = _strip_visual_filler(user_refinement or prior_summary or 'aesthetic photography visual reference')
        return {
            'description': prior_summary or 'Visual features extracted from text refinement',
            'queries': [fallback_q] if fallback_q else ['design inspiration photography'],
            'method': 'text_fallback',
        }

    try:
        from google import genai
        from google.genai import types

        part0 = visual_parts[0]
        raw_bytes = part0.get('image_bytes')
        mime = part0.get('mime_type') or 'image/jpeg'
        if not raw_bytes:
            raise ValueError('Empty visual bytes')

        client = genai.Client(api_key=api_key, http_options={'timeout': 14000})
        prompt = (
            'Analyze this reference image objectively for visual search discovery.\n'
            'Return ONLY compact JSON with keys:\n'
            '- "subject": concise 3-8 word main subject\n'
            '- "objects": list of visible key items/elements\n'
            '- "colors": list of dominant colors/tones\n'
            '- "style": art/photography/design style and lighting\n'
            '- "composition": framing/angle\n'
            '- "search_queries": array of 3 crisp English web image search queries to find visually similar real-world photographs or designs\n'
            + (f'User refinement modifier to incorporate: "{user_refinement}"\n' if user_refinement else '')
        )
        resp = client.models.generate_content(
            model='gemini-2.5-flash',
            contents=[types.Part.from_bytes(data=raw_bytes, mime_type=mime), prompt],
            config=types.GenerateContentConfig(temperature=0.2, max_output_tokens=450),
        )
        raw_txt = (getattr(resp, 'text', '') or '').strip()
        m = re.search(r'\{[\s\S]*\}', raw_txt)
        parsed = json.loads(m.group(0) if m else raw_txt)
        qs = [scrub_sensitive_from_query(str(q)) for q in (parsed.get('search_queries') or []) if str(q).strip()]
        if not qs:
            subj = str(parsed.get('subject') or user_refinement or 'visual inspiration').strip()
            qs = [subj]
        ref_mod = _strip_visual_filler(user_refinement)
        if ref_mod and not any(ref_mod.lower() in q.lower() for q in qs):
            qs[0] = f"{qs[0]} {ref_mod}".strip()
        desc = (
            f"Subject: {parsed.get('subject', '')}; "
            f"Colors: {', '.join(parsed.get('colors') or [])}; "
            f"Style: {parsed.get('style', '')}; "
            f"Composition: {parsed.get('composition', '')}"
        ).strip('; ')
        return {
            'description': desc[:320],
            'queries': qs[:3],
            'method': 'gemini_multimodal_description',
        }
    except Exception:
        fallback_q = _strip_visual_filler(user_refinement or prior_summary or 'visual design photography')
        return {
            'description': 'Visual attributes derived from conversation refinement',
            'queries': [fallback_q or 'design reference photo'],
            'method': 'fallback',
        }


def detect_image_search_intent(
    query: str,
    *,
    history: list[dict] | None = None,
    has_image_attachment: bool = False,
    prior_image_cards: list[dict[str, Any]] | None = None,
    has_non_image_doc: bool = False,
) -> dict[str, Any]:
    """
    Determines whether visual web image search genuinely improves the response, handles
    contextual follow-ups ("like the second one", "in white"), distinguishes AI image
    generation requests when no generator model is active, and skips greetings/coding/text.
    """
    raw = ' '.join(str(query or '').split()).strip()
    if not raw:
        return {'should_search_images': False, 'reason': 'Empty prompt'}

    # Never inject unwanted images for coding/math/translation/greetings unless explicitly asked
    explicit_img = bool(EXPLICIT_IMAGE_REQUEST_RE.search(raw) or VISUAL_DISCOVERY_NOUN_RE.search(raw))
    similar_upload = has_image_attachment and bool(SIMILAR_UPLOAD_RE.search(raw))
    followup_visual = bool(prior_image_cards) and bool(FOLLOWUP_VISUAL_RE.search(raw))
    generation_req = bool(IMAGE_GENERATION_RE.search(raw))

    if (CODING_OR_CASUAL_SKIP_RE.search(raw) or PURE_TEXT_DOC_RE.search(raw)) and not (
        explicit_img or similar_upload or followup_visual or generation_req
    ):
        return {'should_search_images': False, 'reason': 'Conversational/coding/text query does not need image search'}

    if has_non_image_doc and not (explicit_img or followup_visual or generation_req):
        return {'should_search_images': False, 'reason': 'Query targets non-image document'}

    color_hint, color_word = _extract_color_hint(raw)

    # 1. Uploaded reference image -> Gemini multimodal visual search
    if similar_upload:
        mod = _strip_visual_filler(raw)
        return {
            'should_search_images': True,
            'mode': 'similar_to_upload',
            'intent': 'similar_image',
            'generation_requested_no_model': False,
            'needs_vision_analysis': True,
            'queries': [mod] if mod else ['visually similar design photography'],
            'color_hint': color_hint,
            'color_word': color_word,
            'layout_hint': None,
            'reason': 'User uploaded a reference image and requested visually similar images.',
        }

    # 2. Contextual follow-up referencing previous image gallery results
    if followup_visual:
        target_img = _resolve_ordinal_from_history(raw, prior_image_cards)
        prev_card = (prior_image_cards or [{}])[-1]
        base_topic = ''
        if target_img and target_img.get('title'):
            base_topic = re.sub(r'\b(white|black|dark|blue|red|green|photo|image|jpg|png|pexels|unsplash)\b', '', target_img['title'], flags=re.I)
            base_topic = ' '.join(base_topic.split())[:80]
        if not base_topic:
            base_topic = prev_card.get('topic') or prev_card.get('query') or _strip_visual_filler(raw)

        mod = _strip_visual_filler(raw)
        # Strip ordinal words from modifier
        mod_clean = re.sub(r'\b(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|one|this|that|another|different|more)\b', '', mod, flags=re.I)
        mod_clean = ' '.join(mod_clean.split()).strip()
        if color_word and color_word not in mod_clean.lower():
            mod_clean = f'{mod_clean} {color_word}'.strip()
        q_built = f'{base_topic} {mod_clean}'.strip() or base_topic or 'visual inspiration'
        q_alt = f'{base_topic} {color_word or "alternative"} design'.strip()

        return {
            'should_search_images': True,
            'mode': 'followup_visual',
            'intent': 'similar_image',
            'generation_requested_no_model': False,
            'needs_vision_analysis': False,
            'referenced_title': (target_img or {}).get('title', ''),
            'queries': [scrub_sensitive_from_query(q_built), scrub_sensitive_from_query(q_alt)],
            'color_hint': color_hint,
            'color_word': color_word,
            'layout_hint': None,
            'reason': 'Contextual follow-up refining previously retrieved images.',
        }

    # 3. User asked to generate an original image/logo/poster while no free AI image generator is active
    if generation_req:
        topic = _strip_visual_filler(raw) or raw[:80]
        return {
            'should_search_images': True,
            'mode': 'generation_alternative',
            'intent': 'image_search',
            'generation_requested_no_model': True,
            'needs_vision_analysis': False,
            'queries': [scrub_sensitive_from_query(topic), scrub_sensitive_from_query(f'{topic} reference design')],
            'color_hint': color_hint,
            'color_word': color_word,
            'layout_hint': 'Wide' if 'wallpaper' in raw.lower() or 'banner' in raw.lower() else None,
            'reason': 'Original image generation requested without active free generator; retrieving clearly labeled web references instead.',
        }

    # 4. Explicit visual discovery (photos, wallpapers, logos, travel places, UI design, what does X look like)
    if explicit_img:
        topic = _strip_visual_filler(raw)
        if not topic or len(topic) < 2:
            return {'should_search_images': False, 'reason': 'No specific visual subject'}
        qs = [topic]
        if 'wallpaper' in raw.lower() and 'wallpaper' not in topic.lower():
            qs.append(f'{topic} high resolution wallpaper')
        elif 'logo' in raw.lower() and 'logo' not in topic.lower():
            qs.append(f'{topic} official logo brand')
        elif 'ui' in raw.lower() or 'design' in raw.lower():
            qs.append(f'{topic} UI design inspiration')
        else:
            qs.append(f'{topic} photography')
        layout = 'Wide' if any(k in raw.lower() for k in ('wallpaper', 'banner', 'landscape', 'desktop')) else None
        return {
            'should_search_images': True,
            'mode': 'visual_discovery',
            'intent': 'image_search',
            'generation_requested_no_model': False,
            'needs_vision_analysis': False,
            'queries': [scrub_sensitive_from_query(q) for q in qs[:2] if q.strip()],
            'color_hint': color_hint,
            'color_word': color_word,
            'layout_hint': layout,
            'reason': 'Explicit visual/image discovery request detected.',
        }

    return {'should_search_images': False, 'reason': 'Standard text response optimal without images'}
