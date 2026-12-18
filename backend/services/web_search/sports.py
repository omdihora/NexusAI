import datetime
import email.utils
import re
from concurrent.futures import ThreadPoolExecutor, wait as futures_wait
from typing import Any

import feedparser
import httpx

from .config import is_circuit_open, record_provider_outcome
from .security import sanitize_untrusted_web_text, validate_public_url

_SPORTS_EXEC = ThreadPoolExecutor(max_workers=4, thread_name_prefix='nexus-sports')

_TEAM_ALIASES = {
    'ind': 'india',
    'sa': 'south africa',
    'rsa': 'south africa',
    'eng': 'england',
    'aus': 'australia',
    'nz': 'new zealand',
    'pak': 'pakistan',
    'sl': 'sri lanka',
    'ban': 'bangladesh',
    'afg': 'afghanistan',
    'wi': 'west indies',
    'ire': 'ireland',
    'zim': 'zimbabwe',
    'uae': 'united arab emirates',
    'rcb': 'royal challengers',
    'csk': 'chennai super kings',
    'mi': 'mumbai indians',
    'kkr': 'kolkata knight riders',
    'srh': 'sunrisers hyderabad',
    'dc': 'delhi capitals',
    'rr': 'rajasthan royals',
    'gt': 'gujarat titans',
    'pbks': 'punjab kings',
    'lsg': 'lucknow super giants',
}

_STOP_SPORT_TOKENS = {
    'tell', 'score', 'scores', 'live', 'today', 'match', 'game', 'versus', 'test', 'odi', 't20',
    't20i', 'latest', 'update', 'updates', 'news', 'cricket', 'football', 'soccer', 'basketball',
    'give', 'show', 'what', 'which', 'who', 'won', 'playing', 'scorecard', 'status', 'current',
    'series', 'cup', 'league', 'fixture', 'schedule', 'result', 'results',
}

_CRICINFO_RSS_URL = 'https://static.cricinfo.com/rss/livescores.xml'
_BBC_CRICKET_RSS = 'https://feeds.bbci.co.uk/sport/cricket/rss.xml'
_BBC_FOOTBALL_RSS = 'https://feeds.bbci.co.uk/sport/football/rss.xml'
_BBC_SPORT_RSS = 'https://feeds.bbci.co.uk/sport/rss.xml'

_ESPN_SCOREBOARDS: list[tuple[re.Pattern, str, str]] = [
    (re.compile(r'\b(?:premier\s+league|epl|arsenal|chelsea|liverpool|man(?:chester)?\s*(?:city|united|utd)|tottenham|spurs|newcastle|aston\s+villa|everton)\b', re.I), 'soccer/eng.1', 'English Premier League'),
    (re.compile(r'\b(?:champions\s+league|ucl|uefa)\b', re.I), 'soccer/uefa.champions', 'UEFA Champions League'),
    (re.compile(r'\b(?:la\s*liga|real\s+madrid|barcelona|atletico)\b', re.I), 'soccer/esp.1', 'La Liga'),
    (re.compile(r'\b(?:serie\s*a|juventus|inter\s+milan|ac\s+milan|napoli)\b', re.I), 'soccer/ita.1', 'Serie A'),
    (re.compile(r'\b(?:bundesliga|bayern|dortmund)\b', re.I), 'soccer/ger.1', 'Bundesliga'),
    (re.compile(r'\b(?:mls|inter\s+miami)\b', re.I), 'soccer/usa.1', 'MLS'),
    (re.compile(r'\b(?:nba|basketball|lakers|celtics|warriors|nuggets|bucks|knicks)\b', re.I), 'basketball/nba', 'NBA'),
    (re.compile(r'\b(?:nfl|chiefs|eagles|cowboys|49ers|bills)\b', re.I), 'football/nfl', 'NFL'),
    (re.compile(r'\b(?:nhl|hockey|stanley\s+cup)\b', re.I), 'hockey/nhl', 'NHL'),
    (re.compile(r'\b(?:f1|formula\s*1|grand\s+prix|verstappen|hamilton|leclerc|norris)\b', re.I), 'racing/f1', 'Formula 1'),
]


def _extract_target_teams(query: str, entities: list[str] | None = None) -> list[str]:
    low_q = (query or '').lower()
    found: list[str] = []
    # Expand known country/club names and aliases
    expanded_parts = [low_q] + [str(e or '').lower() for e in (entities or [])]
    blob = ' '.join(expanded_parts)
    for tok in re.findall(r'[a-z]{2,20}', blob):
        if tok in _TEAM_ALIASES:
            alias = _TEAM_ALIASES[tok]
            if alias not in found:
                found.append(alias)
        elif tok not in _STOP_SPORT_TOKENS and len(tok) >= 4:
            if tok not in found:
                found.append(tok)
    for multi in (
        'south africa', 'new zealand', 'sri lanka', 'west indies', 'united arab emirates',
        'manchester city', 'manchester united', 'real madrid', 'aston villa', 'inter miami',
    ):
        if multi in blob and multi not in found:
            found.append(multi)
    return found


def _parse_pub_iso(raw: str) -> str:
    txt = str(raw or '').strip()
    if not txt:
        return ''
    try:
        dt = email.utils.parsedate_to_datetime(txt)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt.astimezone(datetime.timezone.utc).isoformat()
    except Exception:
        return txt[:64]


def _fetch_cricinfo_rss(target_teams: list[str], timeout_s: float = 4.0) -> list[dict[str, Any]]:
    if is_circuit_open('cricinfo_rss'):
        return []
    headers = {'User-Agent': 'Mozilla/5.0 (compatible; NexusAI/2.0)'}
    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    try:
        with httpx.Client(timeout=timeout_s, follow_redirects=True, headers=headers) as client:
            resp = client.get(_CRICINFO_RSS_URL)
            if resp.status_code != 200:
                record_provider_outcome('cricinfo_rss', False, f'HTTP {resp.status_code}')
                return []
            feed = feedparser.parse(resp.text)
            record_provider_outcome('cricinfo_rss', True)
            entries = getattr(feed, 'entries', None) or []
            matched: list[dict[str, Any]] = []
            fallback: list[dict[str, Any]] = []
            for ent in entries:
                title = ' '.join(str(ent.get('title') or '').split()).strip()
                link = str(ent.get('link') or '').strip()
                if link.startswith('http://www.cricinfo.com'):
                    link = 'https://www.espncricinfo.com' + link[len('http://www.cricinfo.com'):]
                ok, clean_u, _ = validate_public_url(link or 'https://www.espncricinfo.com/live-cricket-score')
                if not ok:
                    clean_u = 'https://www.espncricinfo.com/live-cricket-score'
                desc = ' '.join(str(ent.get('summary') or ent.get('description') or title).split()).strip()
                if not title:
                    continue
                low_t = title.lower()
                hit_count = sum(1 for t in target_teams if t in low_t)
                has_score_digits = bool(re.search(r'\d+/\d+|\d+\s*\*', title))
                row = {
                    'title': f'Live Cricket Score: {title}'[:200],
                    'publisher': 'ESPNcricinfo Live Feed',
                    'url': clean_u,
                    'canonical_url': clean_u,
                    'domain': 'espncricinfo.com',
                    'snippet': sanitize_untrusted_web_text(
                        f'Live scoreboard line from ESPNcricinfo RSS (* indicates currently batting): {desc or title}',
                        max_chars=450,
                    ),
                    'extracted_text': f'Verified live cricket score from ESPNcricinfo RSS at {t_now}: {title}. (* denotes active/batting side.)',
                    'published_at': t_now,
                    'retrieved_at': t_now,
                    'provider': 'cricinfo_rss',
                    'credibility': 'high',
                    'credibility_score': 1.0,
                    'is_fresh': True,
                    'freshness_status': 'live_verified',
                    '_match_hits': hit_count + (0.2 if has_score_digits else 0.0),
                }
                if hit_count > 0:
                    matched.append(row)
                elif has_score_digits:
                    fallback.append(row)

            matched.sort(key=lambda x: x.get('_match_hits', 0), reverse=True)
            is_generic_cricket = not target_teams or all(
                t in ('cricket', 'india', 'live', 'score') for t in target_teams
            ) and not re.search(r'\b(?:vs\.?|auction|news|yesterday|squad|schedule|ranking)\b', ' '.join(target_teams), re.I)
            if matched:
                chosen = matched[:5]
            elif is_generic_cricket:
                chosen = fallback[:4]
            else:
                chosen = []
            for r in chosen:
                r.pop('_match_hits', None)
            return chosen
    except Exception as exc:
        record_provider_outcome('cricinfo_rss', False, str(exc))
        return []


def _fetch_espn_scoreboard(league_path: str, league_label: str, target_teams: list[str], timeout_s: float = 4.0) -> list[dict[str, Any]]:
    if is_circuit_open('espn_scoreboard'):
        return []
    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    url = f'https://site.api.espn.com/apis/site/v2/sports/{league_path}/scoreboard'
    try:
        with httpx.Client(timeout=timeout_s, follow_redirects=False, headers={'User-Agent': 'NexusAI/2.0'}) as client:
            resp = client.get(url)
            if resp.status_code != 200:
                record_provider_outcome('espn_scoreboard', False, f'{league_path} HTTP {resp.status_code}')
                return []
            data = resp.json() or {}
            record_provider_outcome('espn_scoreboard', True)
            events = data.get('events') or []
            out: list[dict[str, Any]] = []
            for ev in events[:12]:
                name = str(ev.get('name') or ev.get('shortName') or '').strip()
                comps = ev.get('competitions') or []
                comp = comps[0] if comps else {}
                st = (comp.get('status') or ev.get('status') or {}).get('type') or {}
                status_detail = str(st.get('shortDetail') or st.get('detail') or st.get('description') or '').strip()
                team_parts = []
                for c in comp.get('competitors') or []:
                    tm = (c.get('team') or {}).get('displayName') or (c.get('team') or {}).get('shortDisplayName') or ''
                    sc = c.get('score')
                    team_parts.append(f'{tm} {sc}' if sc not in (None, '') else tm)
                score_line = ' vs '.join(p for p in team_parts if p) or name
                ev_link = ''
                for lk in ev.get('links') or []:
                    if lk.get('href'):
                        ok, clean_lk, _ = validate_public_url(lk['href'])
                        if ok:
                            ev_link = clean_lk
                            break
                if not ev_link:
                    ev_link = f'https://www.espn.com/{league_path.split("/")[0]}'
                blob_low = f'{name} {score_line} {league_label}'.lower()
                hit = sum(1 for t in target_teams if t in blob_low)
                if target_teams and hit == 0 and len(out) >= 4:
                    continue
                out.append({
                    'title': f'{league_label}: {score_line} ({status_detail or "Live/Scheduled"})'[:200],
                    'publisher': f'ESPN {league_label}',
                    'url': ev_link,
                    'canonical_url': ev_link,
                    'domain': 'espn.com',
                    'snippet': sanitize_untrusted_web_text(f'{score_line} — Status: {status_detail or "Scheduled"} ({league_label})', max_chars=400),
                    'extracted_text': f'Verified ESPN Scoreboard ({league_label}) at {t_now}: {score_line} | Status: {status_detail}',
                    'published_at': str(ev.get('date') or t_now)[:64],
                    'retrieved_at': t_now,
                    'provider': 'espn_scoreboard',
                    'credibility': 'high',
                    'credibility_score': 1.0,
                    'is_fresh': True,
                    'freshness_status': 'live_verified',
                    '_hit': hit,
                })
            out.sort(key=lambda x: x.get('_hit', 0), reverse=True)
            for x in out:
                x.pop('_hit', None)
            return out[:5]
    except Exception as exc:
        record_provider_outcome('espn_scoreboard', False, str(exc))
        return []


def _fetch_bbc_sport_rss(feed_url: str, target_teams: list[str], timeout_s: float = 4.0) -> list[dict[str, Any]]:
    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    try:
        with httpx.Client(timeout=timeout_s, follow_redirects=True, headers={'User-Agent': 'Mozilla/5.0'}) as client:
            resp = client.get(feed_url)
            if resp.status_code != 200:
                return []
            feed = feedparser.parse(resp.text)
            rows = []
            for ent in getattr(feed, 'entries', None) or []:
                title = ' '.join(str(ent.get('title') or '').split()).strip()
                link = str(ent.get('link') or '').strip()
                summary = ' '.join(str(ent.get('summary') or ent.get('description') or '').split()).strip()
                ok, clean_u, _ = validate_public_url(link)
                if not ok or not title:
                    continue
                low = f'{title} {summary}'.lower()
                hits = sum(1 for t in target_teams if t in low)
                if target_teams and hits == 0:
                    continue
                rows.append({
                    'title': title[:200],
                    'publisher': 'BBC Sport',
                    'url': clean_u,
                    'canonical_url': clean_u,
                    'domain': 'bbc.co.uk',
                    'snippet': sanitize_untrusted_web_text(summary or title, max_chars=420),
                    'published_at': _parse_pub_iso(ent.get('published') or ent.get('updated') or ''),
                    'retrieved_at': t_now,
                    'provider': 'bbc_sport_rss',
                    'credibility': 'high',
                    'credibility_score': 0.96,
                    '_hits': hits,
                })
            rows.sort(key=lambda x: x.get('_hits', 0), reverse=True)
            for x in rows:
                x.pop('_hits', None)
            return rows[:4]
    except Exception:
        return []


def fetch_live_sports_scores(query: str, entities: list[str] | None = None, timeout_s: float = 4.2) -> list[dict[str, Any]]:
    """
    Retrieves real-time sports scores and live match coverage concurrently using free keyless feeds:
    - ESPNcricinfo Live Scores RSS (`static.cricinfo.com/rss/livescores.xml`)
    - ESPN Public Scoreboard JSON API (`site.api.espn.com`) for football/NBA/NFL/NHL/F1
    - BBC Sport RSS (`feeds.bbci.co.uk/sport/.../rss.xml`)
    """
    q_low = (query or '').lower()
    target_teams = _extract_target_teams(query, entities)

    is_football_or_other = bool(
        re.search(r'\b(?:football|soccer|premier\s+league|epl|champions\s+league|la\s*liga|nba|basketball|nfl|nhl|f1|formula\s*1|arsenal|chelsea|liverpool|man(?:chester)?|madrid|barcelona)\b', q_low, re.I)
    )
    is_cricket = not is_football_or_other or bool(
        re.search(r'\b(?:cricket|test\s+match|odi|t20|ipl|bcci|icc|runs?|wickets?|overs?|innings|cricinfo|cricbuzz|india|australia|england|south\s+africa|new\s+zealand|pakistan|sri\s+lanka|bangladesh)\b', q_low, re.I)
    )

    futs = []
    if is_cricket:
        futs.append(_SPORTS_EXEC.submit(_fetch_cricinfo_rss, target_teams, min(4.0, timeout_s)))
        futs.append(_SPORTS_EXEC.submit(_fetch_bbc_sport_rss, _BBC_CRICKET_RSS, target_teams, min(4.0, timeout_s)))

    matched_leagues = []
    for pat, lpath, llabel in _ESPN_SCOREBOARDS:
        if pat.search(q_low):
            matched_leagues.append((lpath, llabel))
    if is_football_or_other and not matched_leagues:
        matched_leagues = [('soccer/eng.1', 'English Premier League'), ('soccer/uefa.champions', 'UEFA Champions League')]
    for lpath, llabel in matched_leagues[:2]:
        futs.append(_SPORTS_EXEC.submit(_fetch_espn_scoreboard, lpath, llabel, target_teams, min(4.0, timeout_s)))
    if is_football_or_other:
        futs.append(_SPORTS_EXEC.submit(_fetch_bbc_sport_rss, _BBC_FOOTBALL_RSS, target_teams, min(4.0, timeout_s)))
    elif not futs:
        futs.append(_SPORTS_EXEC.submit(_fetch_bbc_sport_rss, _BBC_SPORT_RSS, target_teams, min(4.0, timeout_s)))

    futures_wait(futs, timeout=min(4.2, timeout_s))
    results: list[dict[str, Any]] = []
    for f in futs:
        if f.done() and not f.cancelled():
            try:
                results.extend(f.result() or [])
            except Exception:
                pass
        else:
            f.cancel()
    return results
