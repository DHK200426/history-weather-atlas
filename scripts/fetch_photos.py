#!/usr/bin/env python3
"""그날의 하늘 — Wikimedia Commons 실제 기록 사진 자동 수집·검증기 (표준 라이브러리 전용).

필수 규칙:
  1. 데이터 소스: Wikimedia Commons API (https://commons.wikimedia.org/w/api.php) 전용
  2. 엄격한 라이선스 필터: Public Domain (PD-*), CC0, CC BY, CC BY-SA 만 허용
     - fair use, NC(비영리), ND(변경금지), 라이선스 불명확 파일 즉시 제외
  3. 날짜·장소·실사 검증:
     - 사진 발명(1839) 이전 사건(예: 조선시대) 자동 제외
     - 해상도 가로 800px 이상, JPEG/PNG/WebP 실사 사진 우선 (SVG·지도·포스터·문서 스캔·기념비 제외)
     - 메타데이터(DateTimeOriginal / ImageDescription / Categories / 파일명)에서 연도/날짜 일치 검증
     - DateTimeOriginal 이 사건 연도와 다른 현대 촬영 사진(예: 2015년 관광 사진) 차단
  4. 빌드 타임 사전 캐시:
     - 사건 객체에 archivalPhoto = { url, thumbUrl, pageUrl, title, dateLabel, credit, license, captionKo, verified } 저장
     - 기본 verified=False (수동 검수 게이트). 이미 verified=True 인 항목은 유지.

사용법:
  python3 scripts/fetch_photos.py --data data/curated/12-24.json --ids kr-hungnam-evacuation-1950,world-bastogne-siege-1944,world-berlin-wall-fall-1989
  python3 scripts/fetch_photos.py --dir data/curated
  python3 scripts/fetch_photos.py --dir public/data/ko/days
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "data" / "cache" / "commons"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
UA = "HistoryWeatherAtlas/0.2 (https://history-weather-atlas.pages.dev; archival-photo-verifier)"

ALLOWED_MIMES = {"image/jpeg", "image/png", "image/webp"}
MIN_WIDTH_PX = 800

FORBIDDEN_LICENSE_RE = re.compile(
    r"fair\s*use|\bnc\b|non-?commercial|\bnd\b|no-?deriv|all\s*rights\s*reserved|"
    r"copyrighted\s*free\s*use\s*with|restricted|unknown|attribution-noncommercial",
    re.I,
)
ALLOWED_LICENSE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"public\s*domain|\bpd[\s\-/]|^pd$", re.I), "Public Domain"),
    (re.compile(r"\bcc0\b|creative\s*commons\s*zero", re.I), "CC0"),
    (re.compile(r"cc[\s\-]by[\s\-]sa(?:[\s\-]*(\d+\.\d+))?", re.I), "CC BY-SA"),
    (re.compile(r"cc[\s\-]by(?:[\s\-]*(\d+\.\d+))?(?![\s\-]*(?:nc|nd|sa))", re.I), "CC BY"),
]

# Non-photograph / modern-reproduction / scan exclusions
NON_PHOTO_RE = re.compile(
    r"\b(map|flag|logo|coat[\s_]of[\s_]arms|emblem|seal|stamp|coin|banknote|medal|"
    r"diagram|chart|graph|icon|signature|poster|brochure|flyer|leaflet|cover|"
    r"newspaper|headline|front[\s_]page|document|treaty[\s_]text|manuscript|letter|"
    r"plan|blueprint|schematic|locator|route|timeline|grave|tomb|cemetery|headstone|"
    r"memorial|monument|plaque|statue|bust|museum[\s_]display|diorama|painting|"
    r"drawing|sketch|engraving|lithograph|caricature|cartoon|illustration|book[\s_]page|"
    r"scan|facsimile|ticket|postcard[\s_]back|binder|diaries|papers|scrapbook|volume)\b|\(IA\s",
    re.I,
)

MONTH_NAMES_EN = {
    1: "January", 2: "February", 3: "March", 4: "April",
    5: "May", 6: "June", 7: "July", 8: "August",
    9: "September", 10: "October", 11: "November", 12: "December",
}

# Curated high-precision query overrides for iconic events (still fetched & strictly verified live from Commons API)
CURATED_QUERY_HINTS: dict[str, dict[str, object]] = {
    "kr-hungnam-evacuation-1950": {
        "queries": [
            "Hungnam evacuation 1950",
            "Hungnam 1950 Navy",
            "Hungnam refugees December 1950",
        ],
        "captionKo": "1950년 12월 흥남항 철수 당시 피난민과 수송선 기록 사진",
    },
    "world-bastogne-siege-1944": {
        "queries": [
            "Bastogne 1944",
            "Bastogne December 1944",
            "101st Airborne Bastogne 1944",
        ],
        "captionKo": "1944년 12월 바스토뉴 포위전 당시 아르덴 겨울 전선 기록 사진",
    },
    "world-berlin-wall-fall-1989": {
        "queries": [
            "Berlin Wall November 1989",
            "Fall of the Berlin Wall 1989",
            "Berliner Mauer November 1989",
        ],
        "captionKo": "1989년 11월 베를린 장벽 붕괴 당시 현장에 모인 시민들",
    },
}


def strip_html(text: str) -> str:
    clean = re.sub(r"<[^>]+>", " ", text or "")
    clean = html.unescape(clean)
    return re.sub(r"\s+", " ", clean).strip()


def commons_get(params: dict[str, str], delay: float) -> dict | None:
    qs = urllib.parse.urlencode(params)
    url = f"{COMMONS_API}?{qs}"
    key = hashlib.sha256(url.encode("utf-8")).hexdigest()[:24]
    cache_file = CACHE_DIR / f"{key}.json"
    if cache_file.is_file():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    if delay > 0:
        time.sleep(delay)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            body = resp.read().decode("utf-8", errors="replace")
        data = json.loads(body)
        cache_file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return data
    except Exception:
        return None


def classify_license(extmeta: dict) -> str | None:
    """Strictly allow only Public Domain, CC0, CC BY, CC BY-SA. Reject everything else."""
    short = strip_html(extmeta.get("LicenseShortName", {}).get("value", ""))
    usage = strip_html(extmeta.get("UsageTerms", {}).get("value", ""))
    lic_code = strip_html(extmeta.get("License", {}).get("value", ""))
    combined = f"{short} | {usage} | {lic_code}"

    if not short and not usage:
        return None
    if FORBIDDEN_LICENSE_RE.search(combined):
        return None

    for pat, canonical in ALLOWED_LICENSE_PATTERNS:
        m = pat.search(short) or pat.search(usage) or pat.search(lic_code)
        if m:
            ver = m.group(1) if m.lastindex else None
            return f"{canonical} {ver}" if ver else canonical
    return None


def extract_source_slug_keywords(event: dict) -> list[str]:
    kws: list[str] = []
    for src in event.get("editorial", {}).get("sources", []):
        url = src.get("url", "")
        if "en.wikipedia.org/wiki/" in url:
            tail = urllib.parse.unquote(url.split("/wiki/", 1)[1])
            tail = tail.replace("_", " ")
            tail = re.sub(r"\([^)]*\)", "", tail).strip()
            if tail:
                kws.append(tail)
    # Also derive English tokens from slug (excluding trailing year)
    slug_words = re.sub(r"-\d{4}$", "", event.get("slug", "")).replace("-", " ").strip()
    if len(slug_words) >= 4:
        kws.append(slug_words)
    return list(dict.fromkeys(kws))


def build_search_queries(event: dict) -> list[str]:
    eid = event["id"]
    year = event["solar_year"]
    mmdd = event["mmdd"]
    month = int(mmdd[:2])
    month_en = MONTH_NAMES_EN[month]
    date_iso = f"{year:04d}-{mmdd}"

    queries: list[str] = []
    if eid in CURATED_QUERY_HINTS:
        queries.extend(CURATED_QUERY_HINTS[eid]["queries"])

    en_kws = extract_source_slug_keywords(event)
    for kw in en_kws[:2]:
        queries.append(f"{kw} {date_iso}")
        queries.append(f"{kw} {month_en} {year}")
        queries.append(f"{kw} {year}")

    # Korean keyword fallback (title + year)
    ko_title = re.sub(r"[—–\-·()'\"“”]", " ", event.get("title", "")).strip()
    if ko_title:
        queries.append(f"{ko_title} {year}")

    return list(dict.fromkeys(q.strip() for q in queries if q.strip()))[:6]


def parse_photo_year_and_date(
    extmeta: dict,
    title: str,
    event_year: int,
    event_mmdd: str,
) -> tuple[bool, str | None, int]:
    """Verify date/year alignment against event. Returns (ok, dateLabel, score_bonus)."""
    dto = strip_html(extmeta.get("DateTimeOriginal", {}).get("value", ""))
    desc = strip_html(extmeta.get("ImageDescription", {}).get("value", ""))
    cats = strip_html(extmeta.get("Categories", {}).get("value", ""))
    obj_name = strip_html(extmeta.get("ObjectName", {}).get("value", ""))
    all_meta = f"{title} {dto} {desc} {obj_name} {cats}"

    target_iso = f"{event_year:04d}-{event_mmdd}"
    month = int(event_mmdd[:2])
    day = int(event_mmdd[3:])
    month_en = MONTH_NAMES_EN[month]

    # Guard against modern photographs (e.g. a 2012 tourist photo of a 1944 battlefield)
    dto_years = [int(y) for y in re.findall(r"\b(1[89]\d{2}|20\d{2})\b", dto)]
    if dto_years:
        # If DateTimeOriginal specifies a year far from event_year (more than 1 year off), reject!
        if all(abs(y - event_year) > 1 for y in dto_years):
            return False, None, 0

    # Exact YYYY-MM-DD match
    exact_day_pats = [
        target_iso,
        f"{day} {month_en} {event_year}",
        f"{month_en} {day}, {event_year}",
        f"{month_en} {day} {event_year}",
        f"{event_year}년 {month}월 {day}일",
    ]
    if any(p.lower() in all_meta.lower() for p in exact_day_pats):
        return True, f"{target_iso} (확정)", 60

    # Exact YYYY-MM match
    ym_pats = [
        f"{event_year:04d}-{month:02d}",
        f"{month_en} {event_year}",
        f"{month_en}, {event_year}",
        f"{event_year}년 {month}월",
    ]
    if any(p.lower() in all_meta.lower() for p in ym_pats):
        return True, f"{event_year}년 {month}월 (확정)", 35

    # Year match (must appear in DateTimeOriginal or description/title/categories)
    if str(event_year) in all_meta:
        # Avoid false positives where a modern upload date is the only year
        if dto_years and event_year in dto_years:
            return True, f"{event_year}년 (추정)", 20
        if str(event_year) in f"{title} {desc} {cats}":
            return True, f"{event_year}년 (추정)", 14

    return False, None, 0


def format_credit(extmeta: dict) -> str:
    artist = strip_html(extmeta.get("Artist", {}).get("value", ""))
    credit = strip_html(extmeta.get("Credit", {}).get("value", ""))
    # Strip verbose Wikimedia boilerplate
    for raw in (artist, credit):
        if not raw:
            continue
        cleaned = re.sub(r"^(Photo by|Photograph by|Author:|Credit:)\s*", "", raw, flags=re.I).strip()
        cleaned = re.sub(r"\s*\([^)]{40,}\)", "", cleaned).strip()
        # Reject raw URLs or overly long attribution blobs as primary credit
        if cleaned and not cleaned.startswith("http") and len(cleaned) <= 72:
            if "wikimedia" in cleaned.lower():
                return cleaned
            return f"{cleaned} / Wikimedia Commons"
    return "Wikimedia Commons"


def build_caption_ko(event: dict, date_label: str) -> str:
    eid = event["id"]
    if eid in CURATED_QUERY_HINTS:
        return CURATED_QUERY_HINTS[eid]["captionKo"]
    return f"{date_label} {event['location']['name']} — {event['title']} 당시 기록 사진"[:180]


def search_best_photo_for_event(event: dict, delay: float) -> dict | None:
    year = event["solar_year"]
    # No archival photographs before invention of photography (1839)
    if year < 1839:
        return None

    queries = build_search_queries(event)
    en_kws = extract_source_slug_keywords(event)
    # Important subject tokens for relevance scoring
    subject_tokens = {
        tok.lower()
        for kw in en_kws
        for tok in re.findall(r"[A-Za-z]{4,}", kw)
        if tok.lower() not in {"battle", "siege", "fall", "treaty", "first", "march", "national", "park", "event"}
    }

    best: tuple[int, dict] | None = None
    seen_titles: set[str] = set()

    for q_idx, query in enumerate(queries):
        data = commons_get(
            {
                "action": "query",
                "format": "json",
                "generator": "search",
                "gsrsearch": f"{query} filetype:bitmap",
                "gsrnamespace": "6",  # File: namespace
                "gsrlimit": "15",
                "prop": "imageinfo",
                "iiprop": "url|size|mime|extmetadata",
                "iiurlwidth": "1200",
            },
            delay=delay,
        )
        if not data:
            continue
        pages = data.get("query", {}).get("pages", {})
        if not isinstance(pages, dict):
            continue

        for page in pages.values():
            title = page.get("title", "")
            if not title or title in seen_titles:
                continue
            seen_titles.add(title)

            iilist = page.get("imageinfo")
            if not iilist or not isinstance(iilist, list):
                continue
            ii = iilist[0]

            mime = ii.get("mime", "")
            width = int(ii.get("width") or 0)
            height = int(ii.get("height") or 0)
            if mime not in ALLOWED_MIMES or width < MIN_WIDTH_PX or height < 400:
                continue
            ratio = width / max(1, height)
            if ratio < 0.65 or ratio > 2.4:
                continue

            extmeta = ii.get("extmetadata") or {}
            license_norm = classify_license(extmeta)
            if not license_norm:
                continue

            desc = strip_html(extmeta.get("ImageDescription", {}).get("value", ""))
            cats = strip_html(extmeta.get("Categories", {}).get("value", ""))
            check_text = f"{title} {desc} {cats}"
            if NON_PHOTO_RE.search(title) or NON_PHOTO_RE.search(cats):
                continue

            date_ok, date_label, date_score = parse_photo_year_and_date(
                extmeta, title, year, event["mmdd"]
            )
            if not date_ok or not date_label:
                continue

            # Relevance check: at least one strong subject token must appear if subject_tokens exist
            low_all = check_text.lower()
            token_hits = sum(1 for tok in subject_tokens if tok in low_all)
            if subject_tokens and token_hits == 0:
                continue

            # Prefer horizontal (landscape) photographs for 16:9 / 4:3 framing + high resolution + PD/CC0
            score = date_score + token_hits * 18
            if 1.15 <= ratio <= 1.85:
                score += 18
            if width >= 1200:
                score += 8
            if license_norm in ("Public Domain", "CC0"):
                score += 10
            if q_idx == 0:
                score += 8

            url = ii.get("url", "")
            thumb_url = ii.get("thumburl") or url
            page_url = ii.get("descriptionurl") or f"https://commons.wikimedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}"
            if not (url.startswith("https://upload.wikimedia.org/") and thumb_url.startswith("https://upload.wikimedia.org/")):
                continue

            candidate = {
                "url": url,
                "thumbUrl": thumb_url,
                "pageUrl": page_url,
                "title": title,
                "dateLabel": date_label,
                "credit": format_credit(extmeta),
                "license": license_norm,
                "captionKo": build_caption_ko(event, date_label),
                "verified": False,
            }
            if best is None or score > best[0]:
                best = (score, candidate)

        # Early exit if we already found a strong exact-date or exact-month landscape match
        if best is not None and best[0] >= 75:
            break

    return best[1] if best is not None else None


def process_file(
    file_path: Path,
    target_ids: set[str] | None,
    delay: float,
    force: bool,
    mark_verified: bool,
    dry_run: bool,
) -> tuple[int, int]:
    events = json.loads(file_path.read_text(encoding="utf-8"))
    if not isinstance(events, list):
        return 0, 0

    checked = 0
    found = 0
    changed = False

    for ev in events:
        eid = ev.get("id", "")
        if target_ids is not None and eid not in target_ids:
            continue
        existing = ev.get("archivalPhoto")
        if existing and not force:
            if mark_verified and not existing.get("verified"):
                existing["verified"] = True
                changed = True
            checked += 1
            found += 1
            continue

        checked += 1
        photo = search_best_photo_for_event(ev, delay=delay)
        if photo:
            if mark_verified:
                photo["verified"] = True
            ev["archivalPhoto"] = photo
            found += 1
            changed = True
            print(
                f"  ✅ {eid} ({ev['display_date']})\n"
                f"     파일: {photo['title']}\n"
                f"     날짜: {photo['dateLabel']} | 라이선스: {photo['license']}\n"
                f"     출처: {photo['credit']}\n"
                f"     링크: {photo['pageUrl']}"
            )
        else:
            print(f"  ➖ {eid} ({ev['display_date']}): 검증 통과 사진 없음 (기존 레이아웃 유지)")

    if changed and not dry_run:
        file_path.write_text(json.dumps(events, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return checked, found


def main() -> int:
    parser = argparse.ArgumentParser(description="Wikimedia Commons 기록 사진 자동 수집·검증기")
    parser.add_argument("--data", type=Path, default=None, help="대상 단일 사건 JSON 파일")
    parser.add_argument("--dir", type=Path, default=None, help="대상 days/*.json 디렉토리")
    parser.add_argument("--ids", type=str, default=None, help="특정 사건 id만 처리 (쉼표 구분)")
    parser.add_argument("--delay", type=float, default=0.15, help="미캐시 API 호출 딜레이(초)")
    parser.add_argument("--force", action="store_true", help="기존 archivalPhoto 덮어쓰기")
    parser.add_argument("--mark-verified", action="store_true", help="검수 완료(verified=True)로 표시")
    parser.add_argument("--dry-run", action="store_true", help="파일 수정 없이 검색·검증 결과만 출력")
    args = parser.parse_args()

    target_ids = {x.strip() for x in args.ids.split(",") if x.strip()} if args.ids else None

    files: list[Path] = []
    if args.data:
        files = [args.data]
    elif args.dir:
        files = sorted(args.dir.glob("*.json"))
    else:
        files = sorted((ROOT / "data" / "curated").glob("*.json"))

    total_checked = 0
    total_found = 0
    for f in files:
        if not f.is_file():
            print(f"❌ 파일 없음: {f}")
            continue
        c, ok = process_file(f, target_ids, args.delay, args.force, args.mark_verified, args.dry_run)
        total_checked += c
        total_found += ok

    print(f"\n📸 완료 — 검사 {total_checked}건 / 검증 통과 사진 {total_found}건")
    return 0


if __name__ == "__main__":
    sys.exit(main())
