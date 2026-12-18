import datetime
import re
from typing import Any

_MONTHS = {
    'jan': 1, 'january': 1, 'feb': 2, 'february': 2, 'mar': 3, 'march': 3,
    'apr': 4, 'april': 4, 'may': 5, 'jun': 6, 'june': 6,
    'jul': 7, 'july': 7, 'aug': 8, 'august': 8, 'sep': 9, 'sept': 9, 'september': 9,
    'oct': 10, 'october': 10, 'nov': 11, 'november': 11, 'dec': 12, 'december': 12,
}

_REL_AGE_RE = re.compile(r'\b(\d+)\s+(minute|min|mins|hour|hours|hr|hrs|day|days|week|weeks|month|months|year|years)\s+ago\b', re.I)
_MDY_RE = re.compile(r'\b(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\s+(\d{1,2}),?\s+(\d{4})\b', re.I)
_DMY_RE = re.compile(r'\b(\d{1,2})\s+(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december),?\s+(\d{4})\b', re.I)
_ISO_DATETIME_RE = re.compile(r'(?<!\d)(20\d{2})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:Z|[+-]\d{2}:?\d{2})?')
_ISO_RE = re.compile(r'(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)')

_LIVE_SCORE_EVIDENCE_RE = re.compile(
    r'(?:\b\d{1,3}/\d{1,2}\b|\b\d{1,2}\.\d\s*(?:ov|overs?)\b|\bwon\s+by\s+\d+|\btrail(?:s|ing)?\s+by\b|\blead(?:s|ing)?\s+by\b|\blive\s+score(?:card)?\b|\bfull\s+scorecard\b)',
    re.I,
)
_OUTDATED_PREVIEW_RE = re.compile(
    r'\b(?:squad\s+announcement|announced?\s+squad|probable\s+xi|playing\s+xi|why\s+is\b|not\s+playing|how\s+to\s+follow|how\s+to\s+watch|when\s+and\s+where|live\s+streaming|pitch\s+report|fantasy\s+tips?|dream11|preview)\b',
    re.I,
)
_CRICKET_TEAM_SCORE_RE = re.compile(
    r'\b([A-Z]{2,5}|India|Sri\s+Lanka|Australia|Pakistan|England|South\s+Africa|New\s+Zealand|Bangladesh|Afghanistan)\b[:\s-]*(\d{2,3}/\d{1,2})(?:\s*\((\d{1,2}(?:\.\d)?)\s*(?:ov|overs?)?\))?',
)


def extract_source_age_days(src: dict[str, Any], now_utc: datetime.datetime | None = None) -> tuple[float | None, str]:
    """
    Extracts actual publication age in days from BOTH `published_at` and DDGS relative/human
    date strings embedded in title/snippet (e.g. '3 days ago', '12 hours ago', 'Aug 7, 2026').
    Returns (age_days_or_None, parsed_date_label).
    """
    now_utc = now_utc or datetime.datetime.now(datetime.timezone.utc)
    text_blob = f"{src.get('published_at', '')} {src.get('title', '')} {src.get('snippet', '')}"

    m_rel = _REL_AGE_RE.search(text_blob)
    if m_rel:
        n = int(m_rel.group(1))
        unit = m_rel.group(2).lower()
        if unit.startswith(('min',)):
            return max(0.0, n / 1440.0), f'{n}m ago'
        if unit.startswith(('h',)):
            return max(0.0, n / 24.0), f'{n}h ago'
        if unit.startswith('day'):
            return float(n), f'{n}d ago'
        if unit.startswith('week'):
            return float(n * 7), f'{n}w ago'
        if unit.startswith('month'):
            return float(n * 30), f'{n}mo ago'
        if unit.startswith('year'):
            return float(n * 365), f'{n}y ago'

    pub = str(src.get('published_at', '') or '').strip()
    for target in (pub, text_blob):
        if not target:
            continue
        m_iso_dt = _ISO_DATETIME_RE.search(target)
        if m_iso_dt:
            try:
                dt = datetime.datetime(
                    int(m_iso_dt.group(1)), int(m_iso_dt.group(2)), int(m_iso_dt.group(3)),
                    int(m_iso_dt.group(4)), int(m_iso_dt.group(5)), int(m_iso_dt.group(6) or 0),
                    tzinfo=datetime.timezone.utc,
                )
                return max(0.0, (now_utc - dt).total_seconds() / 86400.0), m_iso_dt.group(0)[:19]
            except ValueError:
                pass
        m_iso = _ISO_RE.search(target)
        if m_iso:
            try:
                dt = datetime.datetime(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)), tzinfo=datetime.timezone.utc)
                return float((now_utc - dt).days), m_iso.group(0)
            except ValueError:
                pass
        m_mdy = _MDY_RE.search(target)
        if m_mdy:
            try:
                dt = datetime.datetime(int(m_mdy.group(3)), _MONTHS[m_mdy.group(1).lower()], int(m_mdy.group(2)), tzinfo=datetime.timezone.utc)
                return float((now_utc - dt).days), dt.strftime('%Y-%m-%d')
            except ValueError:
                pass
        m_dmy = _DMY_RE.search(target)
        if m_dmy:
            try:
                dt = datetime.datetime(int(m_dmy.group(3)), _MONTHS[m_dmy.group(2).lower()], int(m_dmy.group(1)), tzinfo=datetime.timezone.utc)
                return float((now_utc - dt).days), dt.strftime('%Y-%m-%d')
            except ValueError:
                pass

    return None, str(pub)[:32]


def validate_and_filter_sources(
    sources: list[dict[str, Any]],
    *,
    intent: str,
    entities: list[str],
    corrected_query: str,
    enable_freshness: bool = True,
    enable_validation: bool = True,
    freshness_window: str = '',
) -> dict[str, Any]:
    """
    Validates retrieved sources for entity relevance, freshness, and live-data evidence.
    Separates accepted sources from rejected outdated/irrelevant articles and detects
    when bounded automatic search retries are warranted.
    """
    now_utc = datetime.datetime.now(datetime.timezone.utc)
    generic_news_words = {
        'latest', 'news', 'today', 'updates', 'headlines', 'breaking', 'current', 'recent',
        'live', 'top', 'technology', 'tech', 'business', 'sports', 'world', 'science', 'entertainment',
    }
    raw_ents = [e.lower() for e in entities if len(e) >= 3]
    if not raw_ents:
        raw_ents = [t for t in re.findall(r'[a-z0-9\u0900-\u0d7f]+', corrected_query.lower()) if len(t) >= 3]
    ent_tokens = [e for e in raw_ents if e not in generic_news_words] if intent == 'news_politics' else raw_ents

    accepted: list[dict[str, Any]] = []
    rejected: list[dict[str, str]] = []
    has_live_evidence = False
    fresh_hits = 0

    for src in sources:
        provider = src.get('provider', '')
        title = str(src.get('title', '') or '')
        snip = str(src.get('snippet', '') or '')
        ext = str(src.get('extracted_text', '') or '')
        combined = f'{title} {snip} {ext}'.lower()

        # Live telemetry APIs, verified Google Search Grounding chunks, and direct user URLs bypass web-age pruning
        if provider in ('open_meteo', 'frankfurter', 'coingecko', 'yahoo_finance', 'cricinfo_rss', 'espn_scoreboard', 'url_direct', 'google_grounding'):
            accepted.append({**src, 'freshness_status': 'live_verified', 'is_fresh': True})
            fresh_hits += 1
            if provider != 'google_grounding' or snip or ext:
                has_live_evidence = True
            continue

        age_days, date_label = extract_source_age_days(src, now_utc)

        if enable_freshness and age_days is not None:
            # For live sports / breaking news, reject clearly stale pages
            if age_days > 90 and intent in ('sports', 'news_politics', 'weather', 'finance_crypto'):
                rejected.append({'domain': src.get('domain', ''), 'title': title[:100], 'reason': f'outdated ({date_label})'})
                continue
            if intent == 'news_politics':
                max_news_days = {'1h': 0.15, '24h': 1.8, '7d': 7.5, '30d': 31.0}.get(freshness_window, 3.0)
                if age_days > max_news_days:
                    rejected.append({'domain': src.get('domain', ''), 'title': title[:100], 'reason': f'old_news ({date_label})'})
                    continue
            if intent == 'sports' and age_days > 2.2 and _OUTDATED_PREVIEW_RE.search(f'{title} {snip}'):
                rejected.append({'domain': src.get('domain', ''), 'title': title[:100], 'reason': f'old_preview ({date_label})'})
                continue

        if enable_validation and len(ent_tokens) >= 2:
            matched_ents = sum(1 for e in ent_tokens if e in combined)
            if matched_ents == 0 and provider not in ('google_grounding',):
                rejected.append({'domain': src.get('domain', ''), 'title': title[:100], 'reason': 'entity_mismatch'})
                continue

        if enable_validation and intent == 'sports' and _OUTDATED_PREVIEW_RE.search(title) and not _LIVE_SCORE_EVIDENCE_RE.search(f'{title} {snip}'):
            # Demote/reject pure squad/streaming fluff when lacking score facts unless nothing else exists
            rejected.append({'domain': src.get('domain', ''), 'title': title[:100], 'reason': 'non_score_preview_article'})
            continue

        is_fresh = age_days is None or age_days <= 1.5
        if age_days is not None and age_days <= 1.5:
            fresh_hits += 1
        if _LIVE_SCORE_EVIDENCE_RE.search(f'{title} {snip}') and (age_days is None or age_days <= 1.5):
            has_live_evidence = True

        fresh_status = 'live_recent' if (age_days is not None and age_days <= 1.5) else (f'dated ({date_label})' if age_days is not None else 'unverified_date')
        accepted.append({
            **src,
            'estimated_age_days': age_days,
            'published_at': src.get('published_at') or date_label,
            'freshness_status': fresh_status,
            'is_fresh': is_fresh,
        })

    # If filtering was too aggressive for a live query and left 0 results, allow top non-stale entity hits with warning
    if not accepted and sources:
        fallback_non_ancient = []
        for s in sources:
            age_d, d_lbl = extract_source_age_days(s, now_utc)
            if age_d is None or age_d <= 30:
                fallback_non_ancient.append({**s, 'estimated_age_days': age_d, 'published_at': s.get('published_at') or d_lbl, 'freshness_status': f'delayed ({d_lbl})' if d_lbl else 'unverified_date', 'is_fresh': False})
        accepted = fallback_non_ancient[:4]

    # Contradiction check on live cricket scores across fresh sources
    contradiction_notes: list[str] = []
    if intent == 'sports' and accepted:
        observed_scores = []
        for s in accepted:
            if s.get('estimated_age_days') is not None and s['estimated_age_days'] > 1.5:
                continue
            for m in _CRICKET_TEAM_SCORE_RE.finditer(f"{s.get('title', '')} {s.get('snippet', '')}"):
                observed_scores.append((m.group(1), m.group(2), s.get('domain', '')))
        distinct_vals = {(t.lower(), sc) for t, sc, _ in observed_scores}
        if len(distinct_vals) >= 3:
            contradiction_notes.append(
                'Multiple live score snapshots observed across updates (reflecting match progression): '
                + ', '.join(f'{t} {sc} ({dom})' for t, sc, dom in observed_scores[:4])
            )

    # Trigger retry when sports/news query has 0 fresh live hits or <= 1 accepted source
    needs_retry = False
    if intent == 'sports' and not has_live_evidence:
        needs_retry = True
    elif intent in ('news_politics', 'finance_crypto', 'weather') and fresh_hits == 0 and len(accepted) < 3:
        needs_retry = True
    elif len(accepted) == 0:
        needs_retry = True

    return {
        'accepted': accepted,
        'rejected': rejected,
        'valid_count': len(accepted),
        'rejected_count': len(rejected),
        'fresh_hits': fresh_hits,
        'has_live_evidence': has_live_evidence,
        'contradiction_notes': contradiction_notes,
        'needs_retry': needs_retry,
    }


def extract_verified_sports_card(citations: list[dict[str, Any]], query: str) -> dict[str, Any] | None:
    """
    Constructs a structured sports scorecard UI component ONLY when actual verified score
    fields (teams + numeric scores + recent source date <= 1.5d) are present in retrieved evidence.
    Returns None otherwise (never fabricates scoreboard numbers).
    """
    fresh_sports = [
        c for c in citations
        if c.get('estimated_age_days') is None or float(c['estimated_age_days']) <= 1.5
    ]
    rows = []
    seen_teams = set()
    match_title = ''
    source_domain = ''
    source_url = ''
    # If user explicitly asked for "<side A> vs <side B>", require a candidate citation to match both sides
    from .sports import _extract_target_teams
    req_teams = []
    if re.search(r'\bvs\.?|\bv\b', query or '', re.I):
        req_teams = _extract_target_teams(query)[:2]

    for c in fresh_sports:
        txt = f"{c.get('title', '')} — {c.get('snippet', '')}"
        txt_low = txt.lower()
        if len(req_teams) == 2 and not all(rt in txt_low for rt in req_teams):
            continue
        clean_title = re.sub(r'^Live Cricket Score:\s*', '', str(c.get('title', '')), flags=re.I)
        if c.get('provider') == 'cricinfo_rss' and (' v ' in clean_title or ' vs ' in clean_title):
            parts = re.split(r'\s+vs?\s+', clean_title, maxsplit=1, flags=re.I)
            if len(parts) == 2 and any(re.search(r'\d+/\d+|\d+\s*\*', p) for p in parts):
                if not match_title:
                    match_title = clean_title[:120]
                    source_domain = c.get('domain', '')
                    source_url = c.get('url', '')
                for p in parts:
                    m_side = re.match(r'^(.+?)\s+(\d{1,3}(?:/\d{1,2})?(?:\s*\*)?.*)$', p.strip())
                    if m_side:
                        tm_n = m_side.group(1).strip()
                        sc_v = m_side.group(2).strip()
                    else:
                        tm_n = p.strip()
                        sc_v = 'Yet to bat / Scheduled'
                    k = (tm_n.lower(), sc_v)
                    if k not in seen_teams:
                        seen_teams.add(k)
                        rows.append({'team': tm_n, 'score': sc_v, 'overs': '', 'source': c.get('domain', '')})
                if rows:
                    break
        if c.get('provider') == 'espn_scoreboard':
            # Format: "<League>: <Team A> <score> vs <Team B> <score> (<status>)"
            m_espn = re.match(r'^[^:]+:\s*(.+?)\s+\(([^)]+)\)\s*$', str(c.get('title', '')))
            if m_espn and ' vs ' in m_espn.group(1):
                body_str, status_str = m_espn.group(1).strip(), m_espn.group(2).strip()
                if not match_title:
                    match_title = f'{body_str} · {status_str}'[:120]
                    source_domain = c.get('domain', '')
                    source_url = c.get('url', '')
                for side in body_str.split(' vs ', 1):
                    ms = re.match(r'^(.+?)\s+(\d+)\s*$', side.strip())
                    if ms:
                        rows.append({'team': ms.group(1).strip(), 'score': ms.group(2), 'overs': status_str, 'source': c.get('domain', '')})
                if rows:
                    break
        matches = list(_CRICKET_TEAM_SCORE_RE.finditer(txt))
        if matches:
            if not match_title:
                match_title = c.get('title', '')[:120]
                source_domain = c.get('domain', '')
                source_url = c.get('url', '')
            for m in matches:
                team = m.group(1).strip()
                score = m.group(2).strip()
                overs = m.group(3)
                key = (team.lower(), score)
                if key not in seen_teams:
                    seen_teams.add(key)
                    rows.append({
                        'team': team,
                        'score': score,
                        'overs': f'{overs} ov' if overs else '',
                        'source': c.get('domain', ''),
                    })
        if len(rows) >= 2:
            break

    # Enrich scorecard context ONLY from retrieved verified sources matching this matchup
    all_blob = ' | '.join(
        f"{c.get('title', '')} {c.get('snippet', '')}"
        for c in fresh_sports[:6]
        if not req_teams or any(rt in f"{c.get('title', '')} {c.get('snippet', '')}".lower() for rt in req_teams)
    )
    match_meta = ''
    m_series = re.search(r'\b(\d+(?:st|nd|rd|th)\s+(?:Test|ODI|T20I?|Match)(?:\s*,\s*Day\s*\d+)?)\b', all_blob, re.I)
    if m_series:
        match_meta = m_series.group(1)

    status_badge = ''
    for pat_st in (
        r'\b(Stumps(?:\s*[—-]\s*Day\s*\d+)?)\b',
        r'\b(End\s+(?:of\s+)?Day\s*\d+)\b',
        r'\b(Lunch\s+Break|Tea\s+Break|Innings\s+Break|Drinks\s+Break)\b',
        r'\b([A-Za-z\s]+\s+won\s+by\s+\d+\s+(?:wickets?|runs?))\b',
        r'\b(Match\s+(?:Drawn|Tied|Abandoned))\b',
    ):
        ms_b = re.search(pat_st, all_blob, re.I)
        if ms_b:
            st_raw = ' '.join(ms_b.group(1).split())
            if re.match(r'^end\s+(?:of\s+)?day\s*(\d+)$', st_raw, re.I):
                dnum = re.search(r'(\d+)', st_raw).group(1)
                status_badge = f'Stumps — Day {dnum}'
            else:
                status_badge = st_raw[:48]
            break
    if not status_badge and any('*' in str(r.get('score', '')) for r in rows):
        status_badge = 'Live'

    venue = ''
    m_venue = re.search(
        r'\b(?:in|at)\s+(Johannesburg|Cape\s+Town|Centurion|Durban|London|Lord\'?s|Oval|Melbourne|Sydney|Perth|Brisbane|Adelaide|Ahmedabad|Mumbai|Delhi|Chennai|Kolkata|Bengaluru|Hyderabad|Colombo|Galle|Lahore|Karachi|Wellington|Auckland|Christchurch|Manchester|Birmingham|Edgbaston)\b',
        all_blob,
        re.I,
    )
    if m_venue:
        venue = m_venue.group(1)

    overs_match = re.search(r'\b(\d{1,3}(?:\.\d)?)\s*(?:ov|overs?)\b', all_blob, re.I)
    overs_str = f'{overs_match.group(1)} overs' if overs_match else ''

    innings_match = re.search(r'\b(1st|2nd|first|second)\s+innings\b', all_blob, re.I)
    innings_str = innings_match.group(0).capitalize() if innings_match else ('1st innings' if ('test' in match_meta.lower() and len(rows) <= 2) else '')

    status_note = ''
    m_note = re.search(
        r'([A-Z][A-Za-z\s]{2,28}\s+(?:trail|lead|need|won)\s+by\s+\d+[^.\n]{0,60}\.?)',
        all_blob,
    )
    if m_note:
        status_note = ' '.join(m_note.group(1).split())[:120]

    run_rate = ''
    m_crr = re.search(r'\b(?:crr|current\s+run\s+rate)[:\s]*(\d{1,2}\.\d{1,2})\b', all_blob, re.I)
    if m_crr:
        run_rate = m_crr.group(1)

    toss = ''
    m_toss = re.search(r'([A-Z][A-Za-z\s]{2,28}\s+won\s+the\s+toss[^.\n]{0,70}\.?)', all_blob)
    if m_toss:
        toss = ' '.join(m_toss.group(1).split())[:120]

    clean_rows = []
    for r in rows[:4]:
        sc_raw = str(r.get('score') or '')
        is_batting = '*' in sc_raw
        sc_clean = re.sub(r'\s*\*\s*', '', sc_raw).strip()
        ov_parts = []
        if r.get('overs'):
            ov_parts.append(str(r['overs']))
        elif is_batting and overs_str:
            ov_parts.append(overs_str)
        elif is_batting:
            ov_parts.append('Batting')
        if is_batting and innings_str and 'innings' not in ' '.join(ov_parts).lower():
            ov_parts.append(innings_str)
        clean_rows.append({
            **r,
            'score': sc_clean,
            'overs': ' · '.join(p for p in ov_parts if p),
            'innings': innings_str if is_batting else '',
            'batting': is_batting,
        })
    # Order active / scored team first when another side has "Yet to bat"
    clean_rows.sort(key=lambda r: (0 if r.get('batting') or ('yet to bat' not in str(r.get('score', '')).lower()) else 1))

    if not clean_rows:
        return None
    now_str = datetime.datetime.now(datetime.timezone.utc).isoformat()
    return {
        'type': 'sports_scorecard',
        'title': match_title or 'Live Match Scorecard',
        'match_meta': match_meta,
        'venue': venue,
        'toss': toss,
        'status_badge': status_badge,
        'status_note': status_note,
        'run_rate': run_rate,
        'rows': clean_rows,
        'verified_at': now_str,
        'refreshable': True,
        'source_domain': source_domain,
        'source_url': source_url,
    }
