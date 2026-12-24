#!/usr/bin/env python3
"""그날의 하늘 — 1단계: 날짜별 중요 역사 사건 수집기 (Event-First, 기상 API 호출 없음).

원칙:
  - 날씨를 먼저 보지 않고, 각 날짜(MM-DD)에서 역사적으로 가장 중요한 한국사·세계사 사건을 먼저 선정한다.
  - 세계사: Wikimedia On This Day (`selected` 큐레이션 우선 + `events`)에서 사건 고유 문서를 식별하고,
    Wikidata `sitelinks`(다국어 등재 수) + 한국어 위키백과 문서 존재 여부로 역사적 중요도를 정량 평가한다.
  - 한국사: 한국어 위키백과 날짜 문서(`M월 D일`)의 사건 항목에서 핵심 사건 문서를 추출해
    Wikidata `sitelinks` + 한국어 위키백과 본문 분량(`length`) + 역사 분야 신호로 순위를 매긴다.
  - 비행기 추락, 일반 살인·범죄, 기업 창립·상장, 예능·음반·단순 스포츠 경기 등 흥미·역사성이 낮은 항목은 엄격히 제외한다.
  - 선정된 사건은 한국어 위키백과 제목·요약(`ko_title`, `ko_extract`)과 사건 장소 좌표를 함께 고정해
    `data/important_events.json`으로 저장한다. (기상 매칭은 2단계 `scripts/attach_weather.py`가 담당)

사용법:
  python3 scripts/collect_important_events.py --days 01-01,03-01,05-08,06-06,07-04,07-14,08-15,10-09,11-09,12-24
  python3 scripts/collect_important_events.py --range 01-01:01-31
  python3 scripts/collect_important_events.py --all
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GAZETTEER_PATH = ROOT / "data" / "gazetteer.json"
CACHE_DIR = ROOT / "data" / "cache" / "event_first"
DEFAULT_OUTPUT = ROOT / "data" / "important_events.json"

UA = "HistoryWeatherAtlas/0.3 (https://history-weather-atlas.pages.dev; event-first-collector)"
DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

DEFAULT_KEY_DAYS = [
    "01-01", "03-01", "04-19", "05-08", "05-18",
    "06-06", "07-04", "07-14", "07-20", "08-15",
    "10-09", "11-09", "12-24",
]

# Umbrella broad-era / multi-year conflict pages whose sitelinks belong to the whole war, not one day's event
UMBRELLA_TITLES = {
    "World_War_I", "World_War_II", "Cold_War", "Korean_War", "Vietnam_War",
    "American_Civil_War", "American_Revolutionary_War", "French_Revolution",
    "Napoleonic_Wars", "Hundred_Years'_War", "Thirty_Years'_War", "Seven_Years'_War",
    "Russian_Civil_War", "Spanish_Civil_War", "Chinese_Civil_War", "Gulf_War",
    "Iraq_War", "War_in_Afghanistan_(2001–2021)", "Russo-Ukrainian_War",
    "European_Union", "United_Nations", "NATO", "Soviet_Union", "Roman_Empire",
    "Ottoman_Empire", "British_Empire", "Space_Race", "Apollo_program",
    "The_Holocaust", "Great_Depression", "Industrial_Revolution", "COVID-19_pandemic",
}

GENERIC_DESC_FRAGMENTS = (
    "country in", "sovereign state", "continent", "federal republic",
    "constitutional monarchy", "parliamentary republic", "island country",
    "landlocked country", "transcontinental country", "microstate",
    "u.s. state", "state of the united states", "state in the", "state of ",
    "capital and largest city", "capital city of", "city in ", "state in ",
    "province of ", "municipality in ", "county in ", "prefecture of ",
    "region of ", "administrative", "political party", "intelligence agency",
    "government agency", "airline", "company", "corporation", "record label",
    "day of the year", "calendar date", "month of the",
    "global war", "global conflict", "armed conflict from", "armed conflict that lasted",
    "international organization", "military alliance", "space agency",
    "head of the catholic church", "christian movement", "religious movement",
    "protestant christian", "branch of ", "denomination",
)

PERSON_DESC_RE = re.compile(
    r"\b(president|prime minister|king|queen|emperor|empress|monarch|politician|"
    r"general|military officer|scientist|physicist|writer|author|singer|musician|"
    r"actor|actress|painter|composer|activist|revolutionary|explorer|astronaut|"
    r"pope|bishop|archbishop|philosopher|inventor|statesman|dictator|chancellor|"
    r"footballer|baseball|basketball|tennis|boxer|athlete|band|rock band)\b",
    re.IGNORECASE,
)

# Specific event title/description indicators
EVENT_PAGE_KEYWORDS = (
    "battle", "siege", "treaty", "accord", "pact", "convention", "charter",
    "revolution", "uprising", "rebellion", "revolt", "mutiny", "coup",
    "landing", "invasion", "offensive", "campaign", "operation", "evacuation",
    "armistice", "surrender", "ceasefire", "liberation", "unification", "independence",
    "declaration", "constitution", "act", "edict", "proclamation", "conference",
    "summit", "expedition", "voyage", "ascent", "first flight", "mission",
    "apollo", "sputnik", "voyager", "new horizons", "hubble", "spacewalk",
    "storming", "fall of", "sinking", "blizzard", "storm", "flood", "smog",
    "hurricane", "typhoon", "cyclone", "eruption", "eclipse", "blackout",
    "fire", "famine", "march on", "protest", "demonstration", "strike",
    "olympics", "festival", "world's fair", "exposition", "canal", "bridge",
    "coronation", "inauguration", "opening of", "discovery of", "invention of",
    "day", "truce", "peace", "alliance", "republic", "empire", "kingdom",
    "raid", "blockade", "embargo", "crisis", "incident", "affair", "trial",
)

# Strict exclusion blocklist: NO aviation crashes, random crimes/murders, corporate/TV/sports trivia
BLOCKLIST_EN = (
    "flight ", "airlines", "airways", "plane crash", "aircraft crash", "helicopter crash",
    "air disaster", "mid-air collision", "runway", "hijacking", "crashes near", "crashes into",
    "killing of", "murder of", "murders of", "shooting", "mass shooting", "stabbing",
    "serial killer", "arson", "car bomb", "suicide bomb", "suicide attack",
    "terrorist attack", "bombing of", "hostage", "kidnapping", "assassination attempt",
    "burger king", "mcdonald", "walmart", "starbucks", "coca-cola", "incorporated",
    "stock exchange", "ipo", "bankruptcy", "merger", "acquires", "patent for",
    "grand prix", "world series", "super bowl", "championship", "cup final", "nba", "nfl", "mlb",
    "premier league", "fa cup", "wimbledon", "tour de france", "boxing match",
    "tv series", "television", "broadcast", "sitcom", "soap opera", "radio station",
    "studio album", "single by", "box office", "academy awards", "grammy", "eurovision",
    "video game", "comic book", "novel ", "premiere of",
    "ferry", "derailment", "train crash", "bus crash", "traffic collision", "pile-up",
    "valerie plame", "scandal", "indicted", "arrested for", "convicted of",
)

BLOCKLIST_KO = (
    "개국", "창립", "창간", "설립", "방송을 시작", "방송 시작", "방영", "종영",
    "야구", "축구", "농구", "배구", "골프", "테니스", "복싱", "프로게이머", "올스타", "우승",
    "예능", "드라마", "음반", "앨범", "싱글", "데뷔", "아이돌", "가수", "영화 개봉", "시상식", "영화제", "노래자랑",
    "여객기", "항공기", "비행기", "추락", "탈선", "충돌 사고", "화재 사고", "붕괴 사고", "침몰 사고",
    "살인", "피살", "총격", "방화", "납치", "테러", "폭탄", "유괴", "강도", "연쇄",
    "주식", "상장", "코스닥", "편의점", "기업", "회사", "은행", "마트", "백화점", "호텔",
    "지하철", "노선 개통", "연장 개통", "시내버스", "고속버스", "우체국",
    "출시", "발매", "서비스 시작", "서비스 종료", "개장", "폐장",
)

# Positive historical domain boosts for Korean history
KR_LANDMARK_KEYWORDS = (
    "독립", "광복", "3·1", "혁명", "항쟁", "민주", "전쟁", "6·25", "전투", "대첩", "상륙", "철수",
    "정전", "휴전", "조약", "협정", "선언", "반포", "훈민정음", "한글", "건국", "즉위", "개혁",
    "임시정부", "의병", "봉기", "만세", "올림픽", "월드컵", "남북", "판문점", "정상회담",
    "헌법", "제헌", "정부 수립", "유엔", "노벨", "우주", "나로호", "누리호", "남극", "세종기지",
    "대홍수", "태풍", "폭설", "측우기", "임진왜란", "병자호란", "갑신정변", "동학", "을사", "경술",
    "국권", "해방", "수교", "고속도로", "철도", "경인선", "경부선",
)

SENSITIVE_KEYWORDS_KO = ("학살", "참사", "폭격", "원폭", "핵실험", "희생", "지진", "쓰나미", "대참사")
SENSITIVE_KEYWORDS_EN = (
    "massacre", "genocide", "holocaust", "nuclear test", "atomic bomb",
    "tsunami", "earthquake", "sinking of", "disaster", "challenger",
)

GLOBAL_KR_KEYWORDS = (
    "한국 전쟁", "6·25", "3·1", "광복", "독립", "임시정부", "올림픽", "월드컵",
    "임진왜란", "조선", "승정원일기", "측우기", "남북", "판문점", "휴전", "정전",
    "민주화", "4·19", "5·18", "6월 항쟁", "유엔", "노벨", "훈민정음", "한글",
    "협정", "조약", "홍수", "장진호", "흥남", "인천", "나로호", "누리호",
)

COUNTRY_NAME_KO = {
    "united states": "미국", "france": "프랑스", "united kingdom": "영국", "england": "영국",
    "germany": "독일", "italy": "이탈리아", "spain": "스페인", "russia": "러시아",
    "soviet union": "소련", "china": "중국", "japan": "일본", "india": "인도",
    "south korea": "대한민국", "north korea": "한반도", "korea": "한반도",
    "egypt": "이집트", "greece": "그리스", "turkey": "튀르키예", "poland": "폴란드",
    "belgium": "벨기에", "netherlands": "네덜란드", "switzerland": "스위스",
    "austria": "오스트리아", "canada": "캐나다", "mexico": "멕시코", "brazil": "브라질",
    "argentina": "아르헨티나", "australia": "호주", "new zealand": "뉴질랜드",
    "south africa": "남아프리카공화국", "israel": "이스라엘", "iran": "이란",
    "vietnam": "베트남", "philippines": "필리핀", "indonesia": "인도네시아",
    "nepal": "네팔", "norway": "노르웨이", "sweden": "스웨덴", "denmark": "덴마크",
    "finland": "핀란드", "ukraine": "우크라이나", "czech": "체코", "hungary": "헝가리",
    "portugal": "포르투갈", "ireland": "아일랜드", "scotland": "영국", "cuba": "쿠바",
    "chile": "칠레", "peru": "페루", "colombia": "콜롬비아", "kenya": "케냐",
    "tanzania": "탄자니아", "ethiopia": "에티오피아", "morocco": "모로코",
}

DATE_TITLE_RE = re.compile(
    r"^(January|February|March|April|May|June|July|August|September|October|November|December)_\d{1,2}$"
)


def all_366_days() -> list[str]:
    return [f"{m:02d}-{d:02d}" for m, max_d in enumerate(DAYS_IN_MONTH, 1) for d in range(1, max_d + 1)]


def continent_bucket(lat: float, lng: float) -> str:
    if lng < -30:
        return "americas"
    if lat >= 34 and -15 <= lng <= 45:
        return "europe"
    if lat < 34 and -20 <= lng <= 60:
        return "africa-mideast"
    if lat >= 10 and 60 < lng <= 155:
        return "east-south-asia"
    return "oceania-pacific"


def infer_era(region: str, solar_year: int) -> str:
    if region == "kr":
        if solar_year <= 918:
            return "three-kingdoms"
        if solar_year <= 1392:
            return "goryeo"
        if solar_year < 1897:
            return "joseon"
        return "korean-modern"
    if solar_year <= 500:
        return "world-ancient"
    if solar_year < 1500:
        return "world-medieval"
    return "world-modern"


def slugify(text: str, year: int, prefix: str = "") -> str:
    ascii_part = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    if len(ascii_part) < 3:
        ascii_part = f"event-{abs(hash(text)) % 100000:05d}"
    ascii_part = ascii_part[:42].strip("-")
    yr_str = f"bc{abs(year)}" if year < 0 else str(year)
    slug = f"{ascii_part}-{yr_str}"
    return (f"{prefix}-{slug}" if prefix else slug)[:64].strip("-")


def weather_coverage_hint(region: str, solar_year: int, lat: float, lng: float) -> str:
    if solar_year >= 1940:
        return "era5_or_station"
    if solar_year >= 1836:
        return "20crv3_or_station"
    if solar_year >= 1772 and 50.5 <= lat <= 54.5 and -3.5 <= lng <= 1.0:
        return "hadcet_station"
    if region == "kr" and 1392 <= solar_year <= 1910:
        return "documentary_joseon"
    return "documentary_needed"


def cached_get_json(url: str, cache_file: Path, delay: float, timeout: int = 18) -> dict | None:
    if cache_file.is_file():
        try:
            return json.loads(cache_file.read_text(encoding="utf-8"))
        except Exception:
            pass
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    if delay > 0:
        time.sleep(delay)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
        data = json.loads(raw)
        cache_file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return data
    except Exception:
        return None


def post_get_json(url: str, delay: float, timeout: int = 20) -> dict | None:
    if delay > 0:
        time.sleep(delay)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception:
        return None


def batch_wikidata_sitelinks(qids: list[str], delay: float) -> dict[str, int]:
    """Fetch exact Wikidata sitelinks count in batches of 50 (locally cached)."""
    cache_file = CACHE_DIR / "wikidata_sitelinks.json"
    store: dict[str, int] = {}
    if cache_file.is_file():
        try:
            store = json.loads(cache_file.read_text(encoding="utf-8"))
        except Exception:
            store = {}

    missing = [q for q in dict.fromkeys(qids) if q and q not in store]
    if missing:
        for i in range(0, len(missing), 50):
            batch = missing[i : i + 50]
            url = "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode({
                "action": "wbgetentities",
                "format": "json",
                "props": "sitelinks",
                "ids": "|".join(batch),
            })
            data = post_get_json(url, delay)
            if data and "entities" in data:
                for q, ent in data["entities"].items():
                    store[q] = len(ent.get("sitelinks", {}))
        cache_file.parent.mkdir(parents=True, exist_ok=True)
        cache_file.write_text(json.dumps(store, ensure_ascii=False), encoding="utf-8")

    return {q: store.get(q, 0) for q in qids}


def batch_ko_wiki_info(titles: list[str], delay: float) -> dict[str, dict]:
    """Batch query Korean Wikipedia for article length, wikibase_item, coordinates, and 2-sentence extract."""
    result: dict[str, dict] = {}
    unique = [t for t in dict.fromkeys(titles) if t]
    for i in range(0, len(unique), 20):
        batch = unique[i : i + 20]
        url = "https://ko.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
            "action": "query",
            "format": "json",
            "redirects": "1",
            "prop": "info|pageprops|coordinates|extracts",
            "ppprop": "wikibase_item",
            "exintro": "1",
            "explaintext": "1",
            "exsentences": "2",
            "exlimit": "max",
            "titles": "|".join(batch),
        })
        data = post_get_json(url, delay)
        if not data:
            continue
        q = data.get("query", {})
        norm = {x["to"]: x["from"] for x in q.get("normalized", [])}
        redir = {x["to"]: x["from"] for x in q.get("redirects", [])}
        for page in q.get("pages", {}).values():
            if page.get("missing") is not None:
                continue
            title = page.get("title", "")
            resolved = title
            orig = norm.get(redir.get(title, title), redir.get(title, title))
            coords = page.get("coordinates") or []
            info = {
                "title": resolved,
                "length": int(page.get("length") or 0),
                "qid": page.get("pageprops", {}).get("wikibase_item"),
                "lat": coords[0]["lat"] if coords else None,
                "lng": coords[0]["lon"] if coords else None,
                "extract": re.sub(r"\s+", " ", (page.get("extract") or "").strip()),
                "url": f"https://ko.wikipedia.org/wiki/{urllib.parse.quote(resolved.replace(' ', '_'))}",
            }
            result[orig] = info
            result[resolved] = info
    return result


# ---------------------------------------------------------------------------
# WORLD HISTORY (Event-First via Wikimedia On This Day selected + events + Wikidata sitelinks)
# ---------------------------------------------------------------------------
def is_generic_or_umbrella_page(page: dict) -> bool:
    canon = (page.get("titles", {}).get("canonical") or "").strip()
    if not canon or canon in UMBRELLA_TITLES or DATE_TITLE_RE.match(canon):
        return True
    desc = (page.get("description") or "").lower()
    if any(g in desc for g in GENERIC_DESC_FRAGMENTS):
        return True
    if PERSON_DESC_RE.search(desc):
        return True
    return False


def is_specific_event_page(page: dict) -> bool:
    if is_generic_or_umbrella_page(page):
        return False
    title = (page.get("titles", {}).get("normalized") or "").lower()
    desc = (page.get("description") or "").lower()
    combined = f"{title} {desc}"
    return any(k in combined for k in EVENT_PAGE_KEYWORDS)


def is_place_page(page: dict) -> bool:
    desc = (page.get("description") or "").lower()
    if any(k in desc for k in ("country in", "sovereign state", "continent")):
        return False
    return bool(page.get("coordinates"))


def infer_country_from_desc(desc: str, text: str) -> str:
    combined = f"{desc} {text}".lower()
    for key, ko_name in COUNTRY_NAME_KO.items():
        if key in combined:
            return ko_name
    return "세계"


def collect_world_important_for_day(mmdd: str, delay: float, max_candidates: int = 8) -> list[dict]:
    m, d = int(mmdd[:2]), int(mmdd[3:])
    sel_data = cached_get_json(
        f"https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/selected/{m}/{d}",
        CACHE_DIR / "onthisday_selected" / f"{mmdd}.json",
        delay,
    ) or {}
    ev_data = cached_get_json(
        f"https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/events/{m}/{d}",
        CACHE_DIR / "onthisday_events" / f"{mmdd}.json",
        delay,
    ) or {}

    raw_items: list[dict] = []
    seen_fingerprints: set[str] = set()

    for src, lst in (("selected", sel_data.get("selected", [])), ("events", ev_data.get("events", []))):
        for item in lst:
            year = item.get("year")
            text = (item.get("text") or "").strip()
            pages = item.get("pages") or []
            if not isinstance(year, int) or year < 1000 or not text or not pages:
                continue
            low = text.lower()
            page_titles_low = " ".join((p.get("titles", {}).get("normalized") or "").lower() for p in pages[:4])
            combined_low = f"{low} {page_titles_low}"
            if any(bad in combined_low for bad in BLOCKLIST_EN):
                continue

            fp = f"{year}:{re.sub(r'[^a-z0-9]', '', low)[:36]}"
            if fp in seen_fingerprints:
                continue
            seen_fingerprints.add(fp)

            event_pages = [p for p in pages if is_specific_event_page(p)]
            non_generic = [p for p in pages if not is_generic_or_umbrella_page(p)]
            if event_pages:
                primary = event_pages[0]
                is_strong_event = True
            elif src == "selected" and non_generic:
                primary = non_generic[0]
                is_strong_event = True
            else:
                # Skip events that have NO specific event article (usually trivial news attached to a country/person)
                continue

            primary_canon = primary.get("titles", {}).get("canonical")
            if not primary_canon:
                continue

            # Coordinate resolution: prefer event page's own coords, then specific non-country place page, then any page
            coord_page = None
            if primary.get("coordinates"):
                coord_page = primary
            else:
                for p in pages:
                    if is_place_page(p):
                        coord_page = p
                        break
                if coord_page is None:
                    for p in pages:
                        if p.get("coordinates"):
                            coord_page = p
                            break

            raw_items.append({
                "src": src,
                "year": year,
                "text": text,
                "primary": primary,
                "primary_canon": primary_canon,
                "is_strong_event": is_strong_event,
                "coord_page": coord_page,
                "all_canons": [
                    p.get("titles", {}).get("canonical")
                    for p in pages[:6]
                    if p.get("titles", {}).get("canonical")
                ],
                "pages": pages,
            })

    if not raw_items:
        return []

    # Batch query English Wikipedia for wikibase_item + ko langlink + coordinates (cache per day)
    all_titles = list(dict.fromkeys(
        t for it in raw_items for t in ([it["primary_canon"]] + it["all_canons"]) if t
    ))
    en_meta: dict[str, dict] = {}
    en_cache_path = CACHE_DIR / "en_meta" / f"{mmdd}.json"
    if en_cache_path.is_file():
        en_meta = json.loads(en_cache_path.read_text(encoding="utf-8"))
    else:
        for i in range(0, len(all_titles), 40):
            batch = all_titles[i : i + 40]
            url = "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
                "action": "query",
                "format": "json",
                "redirects": "1",
                "prop": "pageprops|coordinates|langlinks",
                "ppprop": "wikibase_item",
                "lllang": "ko",
                "lllimit": "max",
                "titles": "|".join(batch),
            })
            data = post_get_json(url, delay)
            if not data:
                continue
            q = data.get("query", {})
            norm = {x["to"]: x["from"] for x in q.get("normalized", [])}
            redir = {x["to"]: x["from"] for x in q.get("redirects", [])}
            for p in q.get("pages", {}).values():
                title = p.get("title", "")
                orig = norm.get(redir.get(title, title), redir.get(title, title)).replace(" ", "_")
                coords = p.get("coordinates") or []
                ll = p.get("langlinks") or []
                info = {
                    "qid": p.get("pageprops", {}).get("wikibase_item"),
                    "ko_title": ll[0]["*"] if ll else None,
                    "lat": coords[0]["lat"] if coords else None,
                    "lng": coords[0]["lon"] if coords else None,
                }
                en_meta[orig] = info
                en_meta[title.replace(" ", "_")] = info
        en_cache_path.parent.mkdir(parents=True, exist_ok=True)
        en_cache_path.write_text(json.dumps(en_meta, ensure_ascii=False), encoding="utf-8")

    # Batch Wikidata sitelinks for primary event pages
    primary_qids = [
        en_meta[it["primary_canon"]]["qid"]
        for it in raw_items
        if it["primary_canon"] in en_meta and en_meta[it["primary_canon"]].get("qid")
    ]
    sitelinks = batch_wikidata_sitelinks(primary_qids, delay)

    # Score by TRUE historical importance first!
    scored: list[dict] = []
    for it in raw_items:
        pmeta = en_meta.get(it["primary_canon"], {})
        qid = pmeta.get("qid")
        sl = sitelinks.get(qid, 0) if qid else 0
        ko_title = pmeta.get("ko_title")

        # Resolve coordinates (prefer primary event page -> non-country place page -> wiki API coords)
        lat = lng = None
        place_name = None
        place_desc = ""
        if it["coord_page"] and it["coord_page"].get("coordinates"):
            lat = float(it["coord_page"]["coordinates"]["lat"])
            lng = float(it["coord_page"]["coordinates"]["lon"])
            place_name = it["coord_page"].get("titles", {}).get("normalized")
            place_desc = it["coord_page"].get("description") or ""
        else:
            for c_title in it["all_canons"]:
                cm = en_meta.get(c_title)
                if cm and cm.get("lat") is not None and cm.get("lng") is not None:
                    # Skip generic country page if we already know it's an umbrella title
                    if c_title in UMBRELLA_TITLES:
                        continue
                    lat, lng = float(cm["lat"]), float(cm["lng"])
                    place_name = c_title.replace("_", " ")
                    break

        if lat is None or lng is None:
            continue

        # Historical importance floor: must be genuinely notable!
        # (Either curated `selected` with >=18 sitelinks, OR `events` with >=32 sitelinks and Korean Wikipedia page)
        if it["src"] == "selected":
            if sl < 18:
                continue
        else:
            if sl < 32:
                continue

        importance_score = (
            sl * 1.5
            + (40 if it["src"] == "selected" else 0)
            + (25 if ko_title else 0)
        )

        # Skip events located inside Korea here (Korean history collector handles Korea cleanly without dupes)
        if 33.0 <= lat <= 42.5 and 124.0 <= lng <= 131.5:
            continue

        primary_norm = it["primary"].get("titles", {}).get("normalized") or it["primary_canon"].replace("_", " ")
        place_ko = None
        if it["coord_page"]:
            c_canon = it["coord_page"].get("titles", {}).get("canonical")
            if c_canon and c_canon in en_meta and en_meta[c_canon].get("ko_title"):
                place_ko = en_meta[c_canon]["ko_title"]

        source_url = (
            it["primary"].get("content_urls", {}).get("desktop", {}).get("page")
            or f"https://en.wikipedia.org/wiki/{urllib.parse.quote(it['primary_canon'])}"
        )

        scored.append({
            "mmdd": mmdd,
            "year": it["year"],
            "solar_year": it["year"],
            "region": "world",
            "scope": "global",
            "era": infer_era("world", it["year"]),
            "en_title": primary_norm,
            "ko_title": ko_title,
            "raw_text_en": it["text"],
            "raw_text_ko": None,
            "qid": qid,
            "sitelinks": sl,
            "selected_by_wiki": it["src"] == "selected",
            "importance_score": round(importance_score, 1),
            "location": {
                "name": place_ko or place_name or primary_norm,
                "country": infer_country_from_desc(place_desc, it["text"]),
                "lat": round(lat, 4),
                "lng": round(lng, 4),
            },
            "continent": continent_bucket(lat, lng),
            "sensitive": any(k in it["text"].lower() for k in SENSITIVE_KEYWORDS_EN),
            "source_title": f"Wikipedia — {primary_norm}",
            "source_url": source_url,
            "weather_hint": weather_coverage_hint("world", it["year"], lat, lng),
            "id": slugify(primary_norm, it["year"], "world"),
            "slug": slugify(primary_norm, it["year"]),
        })

    scored.sort(key=lambda x: (-x["importance_score"], -x["sitelinks"], x["year"]))

    # Fetch Korean Wikipedia intro summaries for the top world candidates that have ko_title
    top = scored[:max_candidates]
    ko_titles = [ev["ko_title"] for ev in top if ev.get("ko_title")]
    if ko_titles:
        ko_info = batch_ko_wiki_info(ko_titles, delay)
        for ev in top:
            kt = ev.get("ko_title")
            if kt and kt in ko_info:
                info = ko_info[kt]
                if info.get("extract"):
                    ev["raw_text_ko"] = info["extract"]
                if info.get("url"):
                    ev["ko_source_url"] = info["url"]

    return top


# ---------------------------------------------------------------------------
# KOREAN HISTORY (Event-First via ko.wikipedia M월 D일 + Wikidata sitelinks + article byte length)
# ---------------------------------------------------------------------------
WIKI_LINK_RE = re.compile(r"\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]")


def strip_wikitext(text: str) -> str:
    text = re.sub(r"<ref[^>]*>.*?</ref>", "", text, flags=re.S)
    text = re.sub(r"<[^>]+>", "", text)
    text = WIKI_LINK_RE.sub(lambda m: m.group(2) or m.group(1), text)
    text = re.sub(r"\{\{[^}]+\}\}", "", text)
    text = re.sub(r"''+", "", text)
    return re.sub(r"\s+", " ", text).strip()


def extract_linked_articles(raw_line: str) -> list[str]:
    """Return Wikipedia article titles linked in a bullet line (skipping year/date/file links)."""
    links: list[str] = []
    for m in WIKI_LINK_RE.finditer(raw_line):
        target = m.group(1).strip()
        if not target:
            continue
        if re.fullmatch(r"\d+년|\d+월 \d+일|기원전 \d+년", target):
            continue
        if target.startswith(("파일:", "분류:", "틀:", "위키백과:")):
            continue
        if target not in links:
            links.append(target)
    return links


def match_kr_place(text: str, kr_gazetteer: list[dict]) -> dict | None:
    cleaned = re.sub(r"(?:제?\d차\s*)?세계\s*대전|\d차\s*대전", "", text)
    for place in kr_gazetteer:
        for kw in place["keywords"]:
            if kw in cleaned:
                return place
    if any(k in cleaned for k in (
        "대한민국", "한국", "조선", "고려", "대한제국", "임시정부",
        "국회", "정부", "대통령", "3·1", "광복", "4·19", "6월 항쟁", "훈민정음", "한글",
    )):
        return kr_gazetteer[0]  # 서울 (수도 기준)
    return None


def is_kr_history_line(text: str) -> bool:
    # Exclude world wars falsely matching '대전' (Daejeon)
    cleaned = re.sub(r"(?:제?\d차\s*)?세계\s*대전|\d차\s*대전", "", text)
    markers = (
        "대한민국", "한국", "조선", "고려", "신라", "백제", "고구려", "대한제국", "한반도", "남북", "북한",
        "서울", "한양", "한성", "경성", "개성", "평양", "인천", "부산", "광주", "대구", "대전광역시", "대전시", "수원",
        "경주", "제주", "독도", "판문점", "임진왜란", "병자호란", "갑신정변", "동학", "을사", "3·1",
        "광복", "4·19", "5·18", "6·25", "6월 항쟁", "훈민정음", "세종", "태조", "영조", "정조", "이순신",
        "안중근", "김구", "유관순", "임시정부", "의병", "흥남", "장진호", "경부고속도로", "나로호", "누리호",
    )
    return any(m in cleaned for m in markers)


def collect_korean_important_for_day(
    mmdd: str, kr_gazetteer: list[dict], delay: float, max_candidates: int = 5
) -> list[dict]:
    m, d = int(mmdd[:2]), int(mmdd[3:])
    title_ko = f"{m}월 {d}일"
    url = "https://ko.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
        "action": "parse",
        "page": title_ko,
        "prop": "wikitext",
        "format": "json",
    })
    data = cached_get_json(url, CACHE_DIR / "ko_wiki_day" / f"{mmdd}.json", delay)
    if not data:
        return []
    wikitext = data.get("parse", {}).get("wikitext", {}).get("*", "")
    if not wikitext:
        return []

    sec = re.search(r"==\s*사건\s*==(.+?)(?:\n==[^=]|\Z)", wikitext, flags=re.S)
    if not sec:
        return []

    parsed_lines: list[dict] = []
    for raw_line in sec.group(1).splitlines():
        if not raw_line.strip().startswith("*"):
            continue
        ym = re.search(r"\[\[(\d{3,4})년\]\]|\b(\d{4})년", raw_line)
        if not ym:
            continue
        year = int(ym.group(1) or ym.group(2))
        if year < 1000:
            continue
        clean = strip_wikitext(raw_line.lstrip("* "))
        clean = re.sub(r"^\d{3,4}년\s*[-–—:]?\s*", "", clean).strip()
        if len(clean) < 10:
            continue
        if not is_kr_history_line(clean):
            continue
        if any(bad in clean for bad in BLOCKLIST_KO):
            continue
        links = extract_linked_articles(raw_line)
        place = match_kr_place(clean, kr_gazetteer)
        if not place:
            continue
        parsed_lines.append({
            "year": year,
            "clean": clean,
            "links": links,
            "place": place,
        })

    if not parsed_lines:
        return []

    # Batch query ko.wikipedia for linked articles (length + QID + coordinates + intro extract)
    all_links = list(dict.fromkeys(
        lk for item in parsed_lines for lk in item["links"][:3]
    ))
    ko_info_cache = CACHE_DIR / "ko_articles" / f"{mmdd}.json"
    if ko_info_cache.is_file():
        ko_info = json.loads(ko_info_cache.read_text(encoding="utf-8"))
    else:
        ko_info = batch_ko_wiki_info(all_links, delay)
        ko_info_cache.parent.mkdir(parents=True, exist_ok=True)
        ko_info_cache.write_text(json.dumps(ko_info, ensure_ascii=False), encoding="utf-8")

    # Exclude generic country/city articles when picking the event's own article
    GENERIC_KO_TITLES = {
        "대한민국", "조선", "고려", "대한제국", "한국", "북한", "조선민주주의인민공화국",
        "서울특별시", "서울", "부산광역시", "인천광역시", "광주광역시", "대구광역시",
        "평양시", "미국", "일본", "중국", "소련", "러시아", "영국", "프랑스", "독일",
    }

    qids = [
        ko_info[lk]["qid"]
        for item in parsed_lines
        for lk in item["links"][:3]
        if lk not in GENERIC_KO_TITLES and lk in ko_info and ko_info[lk].get("qid")
    ]
    sitelinks = batch_wikidata_sitelinks(qids, delay)

    scored: list[dict] = []
    for item in parsed_lines:
        clean = item["clean"]
        year = item["year"]
        place = item["place"]

        # Choose best specific Korean article for this event
        best_art = None
        best_art_score = -1.0
        for lk in item["links"][:4]:
            if lk in GENERIC_KO_TITLES:
                continue
            info = ko_info.get(lk)
            if not info:
                continue
            sl = sitelinks.get(info.get("qid") or "", 0)
            art_len = info.get("length", 0)
            sc = sl * 2.5 + min(art_len / 500.0, 60.0)
            if sc > best_art_score:
                best_art_score = sc
                best_art = (lk, info, sl)

        sl = best_art[2] if best_art else 0
        art_len = best_art[1]["length"] if best_art else 0
        art_title = best_art[1]["title"] if best_art else None
        art_extract = best_art[1].get("extract") if best_art else None
        art_url = best_art[1].get("url") if best_art else None

        kw_hits = sum(1 for kw in KR_LANDMARK_KEYWORDS if kw in clean)
        # Require meaningful historical signal (either landmark keyword, or long/notable Wikipedia article)
        if kw_hits == 0 and sl < 8 and art_len < 12000:
            continue

        # Use article's exact coordinate if it is inside Korean peninsula / East Asia
        lat, lng = place["lat"], place["lng"]
        if best_art and best_art[1].get("lat") is not None and best_art[1].get("lng") is not None:
            alat, alng = float(best_art[1]["lat"]), float(best_art[1]["lng"])
            if 33.0 <= alat <= 43.5 and 124.0 <= alng <= 132.0:
                lat, lng = round(alat, 4), round(alng, 4)

        importance_score = (
            sl * 2.5
            + min(art_len / 450.0, 55.0)
            + kw_hits * 18.0
        )

        # Clean concise title
        short_title = re.split(r"[.。]|(?:\s+발생)|(?:\s+열리다)|(?:\s+시작되다)", clean)[0].strip()
        if art_title and 3 <= len(art_title) <= 32 and (kw_hits > 0 or sl >= 5):
            # Prefer crisp headline combining event article name if clean line is long
            display_title = short_title if len(short_title) <= 44 else art_title
        else:
            display_title = short_title[:48]

        is_global = any(k in clean for k in GLOBAL_KR_KEYWORDS) or sl >= 15
        page_url = art_url or f"https://ko.wikipedia.org/wiki/{urllib.parse.quote(title_ko)}"

        scored.append({
            "mmdd": mmdd,
            "year": year,
            "solar_year": year,
            "region": "kr",
            "scope": "global" if is_global else "kr_only",
            "era": infer_era("kr", year),
            "en_title": None,
            "ko_title": display_title,
            "ko_article_title": art_title,
            "raw_text_en": None,
            "raw_text_ko": clean,
            "ko_extract": art_extract,
            "qid": best_art[1].get("qid") if best_art else None,
            "sitelinks": sl,
            "article_bytes": art_len,
            "selected_by_wiki": False,
            "importance_score": round(importance_score, 1),
            "location": {
                "name": place["name"],
                "country": place["country"],
                "lat": round(lat, 4),
                "lng": round(lng, 4),
            },
            "continent": "east-south-asia",
            "sensitive": any(k in clean for k in SENSITIVE_KEYWORDS_KO),
            "source_title": f"한국어 위키백과 — {art_title or title_ko}",
            "source_url": page_url,
            "weather_hint": weather_coverage_hint("kr", year, lat, lng),
            "id": slugify(f"{place['name']}-{display_title}", year, "kr"),
            "slug": slugify(f"{place['name']}-{display_title}", year),
        })

    scored.sort(key=lambda x: (-x["importance_score"], -x["sitelinks"], x["year"]))
    # Deduplicate same year + very similar title
    deduped: list[dict] = []
    seen_yr: set[tuple[int, str]] = set()
    for ev in scored:
        key = (ev["year"], (ev.get("ko_article_title") or ev["ko_title"])[:10])
        if key in seen_yr:
            continue
        seen_yr.add(key)
        deduped.append(ev)
        if len(deduped) >= max_candidates:
            break
    return deduped


def parse_days_arg(args: argparse.Namespace) -> list[str]:
    if args.all:
        return all_366_days()
    if args.range:
        start, end = args.range.split(":", 1)
        all_d = all_366_days()
        if start not in all_d or end not in all_d:
            raise ValueError(f"유효하지 않은 범위: {args.range}")
        i, j = all_d.index(start), all_d.index(end)
        return all_d[i : j + 1]
    if args.days:
        return [x.strip() for x in args.days.split(",") if x.strip()]
    return DEFAULT_KEY_DAYS


def main() -> int:
    parser = argparse.ArgumentParser(
        description="그날의 하늘 1단계 — 날짜별 중요 역사 사건 수집 (Event-First, 기상 API 미호출)"
    )
    parser.add_argument("--days", type=str, default=None, help="쉼표 구분 MM-DD (예: 03-01,06-06,07-14)")
    parser.add_argument("--range", type=str, default=None, help="MM-DD:MM-DD 범위")
    parser.add_argument("--all", action="store_true", help="366일 전체 수집")
    parser.add_argument("--kr-per-day", type=int, default=4, help="날짜당 한국사 중요 후보 상한 (기본 4)")
    parser.add_argument("--world-per-day", type=int, default=6, help="날짜당 세계사 중요 후보 상한 (기본 6)")
    parser.add_argument("--delay", type=float, default=0.12, help="API 호출 간 딜레이(초)")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="출력 JSON 경로")
    parser.add_argument("--fresh", action="store_true", help="기존 출력 무시하고 새로 작성")
    args = parser.parse_args()

    gazetteer = json.loads(GAZETTEER_PATH.read_text(encoding="utf-8"))
    kr_gazetteer = gazetteer["korea"]
    days = parse_days_arg(args)
    today_iso = dt.date.today().isoformat()

    existing_by_day: dict[str, list[dict]] = {}
    if not args.fresh and args.output.is_file():
        try:
            for ev in json.loads(args.output.read_text(encoding="utf-8")):
                existing_by_day.setdefault(ev["mmdd"], []).append(ev)
        except Exception:
            existing_by_day = {}

    print(f"📜 [1단계 Event-First] 중요 역사 사건 수집 시작: {len(days)}일 (기상 API 호출 없음)")

    for idx, mmdd in enumerate(days, 1):
        if mmdd in existing_by_day and not args.fresh:
            print(f"  [{idx}/{len(days)}] {mmdd} — 기존 수집본 유지 ({len(existing_by_day[mmdd])}건)")
            continue

        kr_events = collect_korean_important_for_day(mmdd, kr_gazetteer, args.delay, args.kr_per_day)
        world_events = collect_world_important_for_day(mmdd, args.delay, args.world_per_day)

        day_events = kr_events + world_events
        for ev in day_events:
            ev["verified_date"] = today_iso
        existing_by_day[mmdd] = day_events

        kr_top = kr_events[0]["ko_title"] if kr_events else "-"
        w_top = (world_events[0].get("ko_title") or world_events[0].get("en_title")) if world_events else "-"
        print(
            f"  [{idx}/{len(days)}] {mmdd}: 한국사 {len(kr_events)}건 · 세계사 {len(world_events)}건 "
            f"| 대표: [KR] {kr_top[:22]} / [W] {w_top[:24]}"
        )

        if idx % 5 == 0 or idx == len(days):
            merged = [ev for d in sorted(existing_by_day) for ev in existing_by_day[d]]
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    merged = [ev for d in sorted(existing_by_day) for ev in existing_by_day[d]]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    kr_cnt = sum(1 for e in merged if e["region"] == "kr")
    w_cnt = sum(1 for e in merged if e["region"] == "world")
    print(f"✅ 1단계 완료 → {args.output.relative_to(ROOT)} ({len(existing_by_day)}일 / 총 {len(merged)}건: 한국사 {kr_cnt} · 세계사 {w_cnt})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
