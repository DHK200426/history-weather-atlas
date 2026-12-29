#!/usr/bin/env python3
"""2단 분할 정적 JSON 스냅샷 빌더 (표준 라이브러리 전용).

입력 병합 우선순위 (높은 순):
  1. data/curated/*.json       (docs/CURATION.md 엄선 사건 세트 — 단일 원천)
  2. data/events/*.json        (날짜별 수동 큐레이션 파일, 선택)

지원 입력 형식:
  - Unified Schema v2 (mmdd, solar_year, display_date, location, weather, editorial, whyThisDaySky, archivalPhoto)
  - M0 camelCase 큐레이션 형식 (monthDay, solarYear, dateDisplay, titleKo, summaryKo, placeKo, lat, lng, weather.tier, whyThisDaySky 등)
    → 자동으로 Unified Schema v2 로 정규화

출력:
  - public/data/{lang}/index.json          (활성 날짜 요약)
  - public/data/{lang}/days/{MM-DD}.json   (날짜별 상세 사건 배열)
  - public/data/{lang}/related/{event-id}.json (사건별 연관 사건 배열 — 기존 related.json에서 분할, related.json 자체는 호환용으로 유지)
"""
from __future__ import annotations

import argparse
import datetime as dt
import difflib
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
CURATED_DIR = ROOT / "data" / "curated"
EVENTS_DIR = ROOT / "data" / "events"
PUBLIC_DATA_ROOT = ROOT / "public" / "data"

GRADE_PRIORITY = {"S": 0, "A": 1, "B": 2, "C": 3}
REQUIRED_TOP_FIELDS = (
    "id", "slug", "mmdd", "year", "solar_year", "display_date",
    "calendar_type", "era", "region", "scope", "title", "one_liner",
    "location", "weather", "editorial", "card_tone", "tags", "assets",
    "sensitive", "verified_date",
)
NUMERIC_WEATHER_FIELDS = ("temp_c", "temp_min_c", "temp_max_c", "precip_mm", "wind_kmh_max")
KR_ERAS = {"three-kingdoms", "goryeo", "joseon", "korean-modern"}
VALID_TONES = {
    "clear-cold", "clear-mild", "cloud-cold", "cloud-mild",
    "rain", "downpour", "drizzle-night", "snow", "wind", "joseon-ink",
}
def _slug_from_id(eid: str) -> str:
    return re.sub(r"^(?:kr|world)-", "", eid)


def _infer_card_tone(cond: str, era: str, meas: str) -> str:
    if era == "joseon" and meas == "documentary":
        return "joseon-ink"
    return {
        "clear": "clear-cold",
        "cold": "clear-cold",
        "hot": "clear-mild",
        "partly-cloudy": "cloud-cold",
        "overcast": "cloud-cold",
        "fog": "cloud-cold",
        "wind": "wind",
        "drizzle": "drizzle-night",
        "rain": "rain",
        "shower": "rain",
        "heavy-rain": "downpour",
        "thunderstorm": "downpour",
        "snow": "snow",
        "sleet": "snow",
    }.get(cond, "cloud-cold")


def normalize_curated_event(raw: dict) -> dict:
    """Normalize M0 camelCase curated JSON into Unified Schema v2; pass v2 objects cleanly."""
    if "mmdd" in raw and "editorial" in raw and "location" in raw:
        return raw

    # M0 camelCase curated format adapter
    eid = str(raw.get("id") or "").strip()
    mmdd = str(raw.get("mmdd") or raw.get("monthDay") or "").strip()
    year = int(raw.get("year") or raw.get("solarYear") or raw.get("solar_year") or 0)
    solar_year = int(raw.get("solar_year") or raw.get("solarYear") or year)
    display_date = str(raw.get("display_date") or raw.get("dateDisplay") or f"{solar_year}년 {mmdd}").strip()
    cal_type = str(raw.get("calendar_type") or raw.get("calendarType") or "gregorian")
    cal_note = raw.get("calendar_note") or raw.get("calendarNote")
    if cal_type in ("lunar", "julian") and not cal_note:
        cal_note = f"원기록({cal_type})을 그레고리력 {solar_year}-{mmdd} 기준으로 환산했습니다."

    era = str(raw.get("era") or "world-modern")
    region = str(raw.get("region") or ("kr" if era in KR_ERAS else "world"))
    scope = str(raw.get("scope") or "global")
    title = str(raw.get("title") or raw.get("titleKo") or "").strip()
    summary_ko = str(raw.get("summaryKo") or raw.get("summary") or "").strip()
    why_sky = (raw.get("whyThisDaySky") or "").strip() or None
    one_liner = str(raw.get("one_liner") or why_sky or summary_ko[:150] or title).strip()
    if len(one_liner) > 160:
        one_liner = one_liner[:159].rstrip(" ,.;:") + "…"
    if len(one_liner) < 10:
        one_liner = f"{display_date} {title}"

    loc_raw = raw.get("location") if isinstance(raw.get("location"), dict) else {}
    place_name = str(loc_raw.get("name") or raw.get("placeKo") or raw.get("place") or "미상").strip()
    country = str(loc_raw.get("country") or raw.get("country") or ("대한민국" if region == "kr" else "세계")).strip()
    lat = float(loc_raw.get("lat") if "lat" in loc_raw else raw.get("lat", 0.0))
    lng = float(loc_raw.get("lng") if "lng" in loc_raw else raw.get("lng", 0.0))

    w_raw = raw.get("weather") if isinstance(raw.get("weather"), dict) else {}
    grade = str(w_raw.get("grade") or w_raw.get("tier") or "A")
    meas = str(w_raw.get("measurement") or ("documentary" if grade == "C" else "reanalysis"))
    cond = str(w_raw.get("condition_code") or w_raw.get("conditionCode") or "unknown")
    label = str(w_raw.get("label") or w_raw.get("conditionKo") or "기록 확인").strip()[:20]

    is_doc = grade == "C" or meas == "documentary"
    t_min = None if is_doc else w_raw.get("temp_min_c", w_raw.get("tempMinC"))
    t_max = None if is_doc else w_raw.get("temp_max_c", w_raw.get("tempMaxC"))
    t_mean = None if is_doc else w_raw.get("temp_c", w_raw.get("tempMeanC"))
    if not is_doc and t_mean is None and t_min is not None and t_max is not None:
        t_mean = round((float(t_min) + float(t_max)) / 2.0, 1)

    prcp = None if is_doc else w_raw.get("precip_mm", w_raw.get("precipMm"))
    wind = None if is_doc else w_raw.get("wind_kmh_max", w_raw.get("windKmhMax"))
    wmo = None if is_doc else w_raw.get("wmo_code", w_raw.get("wmoCode"))
    dist = w_raw.get("station_distance_km", w_raw.get("stationDistanceKm"))
    raw_text = w_raw.get("raw_text", w_raw.get("rawText"))
    hanja_seal = w_raw.get("hanja_seal", w_raw.get("hanjaSeal"))
    if isinstance(hanja_seal, str):
        hanja_seal = hanja_seal.strip() or None

    uncertainty = w_raw.get("uncertainty")
    if not uncertainty and grade == "B":
        uncertainty = f"NOAA 20CRv3 ~75km 광역 재분석 추정값 (격자 거리 {dist}km — 국지 기상과 오차 가능)"
    elif not uncertainty and grade == "A" and cond in {"heavy-rain", "fog", "thunderstorm"}:
        uncertainty = "ERA5 ~25km 격자 평균값 — 국지 기상과 차이가 있을 수 있음"

    w_source_name = str(w_raw.get("source_name") or w_raw.get("source") or "기상 아카이브").strip()
    w_source_url = str(w_raw.get("source_url") or w_raw.get("sourceUrl") or "https://open-meteo.com/").strip()

    ev_src_url = str(raw.get("eventSourceUrl") or raw.get("source_url") or w_source_url).strip()
    ev_src_title = str(raw.get("eventSourceTitle") or f"{title} 출처").strip()[:115]

    tone = str(raw.get("card_tone") or raw.get("cardTone") or _infer_card_tone(cond, era, meas))
    if tone not in VALID_TONES:
        tone = _infer_card_tone(cond, era, meas)

    summary = summary_ko if len(summary_ko) >= 15 else (why_sky or f"{display_date} {place_name}에서 일어난 {title} 기록입니다.")
    weather_ctx = why_sky or (
        f"사료 원문 '{raw_text}'로 기록된 {label} 날씨입니다."
        if is_doc and raw_text
        else f"{w_source_name} 기준 당일 {place_name}은 '{label}' 날씨로 기록되었습니다."
    )
    significance = str(raw.get("significance") or f"{display_date} {place_name}의 역사적 장면과 당일 실제 기상을 함께 기록했습니다.").strip()

    tags_raw = raw.get("tags") if isinstance(raw.get("tags"), list) and raw.get("tags") else [region, cond]
    tags = [re.sub(r"[^a-z0-9-]+", "-", str(t).lower()).strip("-") for t in tags_raw]
    tags = [t for t in dict.fromkeys(tags) if t][:6] or [region]

    out: dict = {
        "id": eid,
        "slug": str(raw.get("slug") or _slug_from_id(eid)),
        "mmdd": mmdd,
        "year": year,
        "solar_year": solar_year,
        "display_date": display_date,
        "calendar_type": cal_type,
        "calendar_note": cal_note,
        "era": era,
        "region": region,
        "scope": scope,
        "title": title[:64],
        "one_liner": one_liner,
        "location": {
            "name": place_name[:64],
            "country": country[:40],
            "lat": round(lat, 4),
            "lng": round(lng, 4),
        },
        "weather": {
            "grade": grade,
            "measurement": meas,
            "condition_code": cond,
            "label": label,
            "wmo_code": wmo,
            "temp_c": t_mean,
            "temp_min_c": t_min,
            "temp_max_c": t_max,
            "precip_mm": prcp,
            "wind_kmh_max": wind,
            "station_distance_km": dist,
            "uncertainty": uncertainty,
            "raw_text": raw_text,
            "hanja_seal": hanja_seal,
            "source_name": w_source_name[:120],
            "source_url": w_source_url,
        },
        "editorial": {
            "summary": summary[:420],
            "weather_context": weather_ctx[:360],
            "significance": significance[:320],
            "sources": [{"title": ev_src_title, "url": ev_src_url}],
        },
        "card_tone": tone,
        "tags": tags,
        "assets": {"card_slide1": None, "card_slide2": None},
        "sensitive": bool(raw.get("sensitive", False)),
        "verified_date": str(raw.get("verified_date") or raw.get("verifiedDate") or dt.date.today().isoformat()),
    }
    if why_sky:
        out["whyThisDaySky"] = why_sky[:280]
    if isinstance(raw.get("archivalPhoto"), dict):
        out["archivalPhoto"] = raw["archivalPhoto"]
    return out


def _read_json_items(path: Path) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and isinstance(data.get("events"), list):
        return data["events"]
    return []


def load_source_events(input_path: Path | None) -> list[dict]:
    if input_path is not None:
        return [normalize_curated_event(e) for e in _read_json_items(input_path)]

    sources: list[dict] = []
    # 1. Highest priority: docs/CURATION.md curated datasets (data/curated/*.json)
    if CURATED_DIR.is_dir():
        for f in sorted(CURATED_DIR.glob("*.json")):
            sources.extend(normalize_curated_event(e) for e in _read_json_items(f))
    # 2. Additional hand-curated per-day files
    if EVENTS_DIR.is_dir():
        for f in sorted(EVENTS_DIR.glob("*.json")):
            sources.extend(normalize_curated_event(e) for e in _read_json_items(f))
    return sources


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def _norm_source_urls(ev: dict) -> set[str]:
    urls: set[str] = set()
    for src in (ev.get("editorial", {}).get("sources") or []):
        raw = str(src.get("url") or "").strip()
        if not raw:
            continue
        parsed = urlparse(raw)
        host = parsed.netloc.lower().removeprefix("www.")
        path = unquote(parsed.path or "").rstrip("/").lower()
        if host and path:
            urls.add(f"{host}{path}")
    return urls


def lightweight_sanity_filter(events: list[dict]) -> tuple[list[dict], list[str]]:
    """Verify required fields, documentary null-temp rule, and deduplicate exact + semantic duplicates."""
    clean: list[dict] = []
    warnings: list[str] = []
    seen_ids: set[str] = set()
    seen_slugs: set[tuple[str, str]] = set()
    seen_triples: set[tuple[int, str, str]] = set()
    kept_by_day_year: dict[tuple[str, int], list[tuple[str, float, float, set[str], str]]] = defaultdict(list)
    dup_dropped = 0

    for idx, ev in enumerate(events):
        if not isinstance(ev, dict):
            warnings.append(f"item[{idx}]: 객체가 아님 — 건너뜀")
            continue

        missing = [f for f in REQUIRED_TOP_FIELDS if f not in ev]
        if missing:
            warnings.append(f"item[{idx}] ({ev.get('id', '?')}): 필수 필드 누락 {missing} — 건너뜀")
            continue

        w = ev.get("weather", {})
        if w.get("grade") == "C" or w.get("measurement") == "documentary":
            bad_nums = [f for f in NUMERIC_WEATHER_FIELDS if w.get(f) is not None]
            if bad_nums:
                warnings.append(
                    f"{ev['id']}: documentary/C등급 수치 위반({bad_nums}) — 차단"
                )
                continue
            if not (w.get("raw_text") or "").strip():
                warnings.append(f"{ev['id']}: documentary/C등급 raw_text 누락 — 차단")
                continue

        eid = ev["id"]
        slug_key = (ev["mmdd"], ev["slug"])
        triple_key = (ev["solar_year"], ev["mmdd"], ev["title"])
        if eid in seen_ids or slug_key in seen_slugs or triple_key in seen_triples:
            dup_dropped += 1
            continue

        # Semantic duplicate check: same (mmdd, solar_year) + overlapping source URL,
        # or within 50km with a similar title (distinct events at one venue/date are kept).
        loc = ev.get("location", {})
        lat = float(loc.get("lat", 0.0))
        lng = float(loc.get("lng", 0.0))
        src_urls = _norm_source_urls(ev)
        day_year_key = (ev["mmdd"], int(ev["solar_year"]))
        title = str(ev.get("title") or "")
        semantic_dup_of: str | None = None
        for prev_id, prev_lat, prev_lng, prev_urls, prev_title in kept_by_day_year[day_year_key]:
            url_overlap = bool(src_urls and prev_urls and (src_urls & prev_urls))
            near = _haversine_km(lat, lng, prev_lat, prev_lng) <= 50.0
            title_similar = difflib.SequenceMatcher(None, title, prev_title).ratio() >= 0.6
            if url_overlap or (near and title_similar):
                semantic_dup_of = prev_id
                break
        if semantic_dup_of is not None:
            dup_dropped += 1
            warnings.append(f"중복 제거: {eid} (기존 {semantic_dup_of}와 동일 날짜·연도·현장)")
            continue

        seen_ids.add(eid)
        seen_slugs.add(slug_key)
        seen_triples.add(triple_key)
        kept_by_day_year[day_year_key].append((eid, lat, lng, src_urls, title))

        ev_copy = json.loads(json.dumps(ev, ensure_ascii=False))
        # 공개 스냅샷의 카드 에셋 경로는 항상 null — 공유 미리보기(og:image)는 /og-default.png 단일 폴백을 쓴다.
        ev_copy["assets"]["card_slide1"] = None
        ev_copy["assets"]["card_slide2"] = None
        # 미검수 기록 사진(verified !== true)은 공개 스냅샷에 포함하지 않는다.
        ap = ev_copy.get("archivalPhoto")
        if isinstance(ap, dict) and ap.get("verified") is not True:
            ev_copy.pop("archivalPhoto", None)

        clean.append(ev_copy)

    if dup_dropped:
        print(f"   🧹 중복 사건 {dup_dropped}건 자동 제거 완료")
    return clean, warnings


def _has_verified_photo(ev: dict) -> bool:
    ap = ev.get("archivalPhoto")
    return isinstance(ap, dict) and ap.get("verified") is True


def sort_day_events(events: list[dict]) -> list[dict]:
    """Deterministic representative-event ordering:
    1. non-sensitive first
    2. Korean history first
    3. weather confidence grade (S > A > B > C)
    4. verified archival photo preferred as tie-breaker
    5. newer solar_year, then id
    """
    return sorted(
        events,
        key=lambda e: (
            1 if e.get("sensitive") else 0,
            0 if e["region"] == "kr" else 1,
            GRADE_PRIORITY.get(e["weather"]["grade"], 9),
            0 if _has_verified_photo(e) else 1,
            -e["solar_year"],
            e["id"],
        ),
    )


def build_snapshots(events: list[dict], lang: str) -> None:
    clean_events, warnings = lightweight_sanity_filter(events)
    filtered = clean_events if lang == "ko" else [e for e in clean_events if e.get("scope") == "global"]

    by_day: dict[str, list[dict]] = defaultdict(list)
    for ev in filtered:
        by_day[ev["mmdd"]].append(ev)

    out_lang_dir = PUBLIC_DATA_ROOT / lang
    out_days_dir = out_lang_dir / "days"
    out_days_dir.mkdir(parents=True, exist_ok=True)

    for existing in out_days_dir.glob("*.json"):
        existing.unlink()

    days_index: dict[str, dict] = {}
    grade_totals: Counter[str] = Counter()
    region_totals: Counter[str] = Counter()

    for mmdd in sorted(by_day.keys()):
        sorted_events = sort_day_events(by_day[mmdd])
        day_file = out_days_dir / f"{mmdd}.json"
        day_file.write_text(
            json.dumps(sorted_events, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

        featured = sorted_events[0]
        grade_counts = {"S": 0, "A": 0, "B": 0, "C": 0}
        for ev in sorted_events:
            g = ev["weather"]["grade"]
            if g in grade_counts:
                grade_counts[g] += 1
                grade_totals[g] += 1
            region_totals[ev["region"]] += 1

        days_index[mmdd] = {
            "mmdd": mmdd,
            "count": len(sorted_events),
            "featured_condition": featured["weather"]["condition_code"],
            "featured_grade": featured["weather"]["grade"],
            "featured_title": featured["title"],
            "grades": grade_counts,
        }

    index_payload = {
        "lang": lang,
        "generated_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "total_events": len(filtered),
        "active_days": len(days_index),
        "days": days_index,
    }
    (out_lang_dir / "index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 사건별 연관 사건 파일 분할 (프론트가 상세 진입 시 204KB related.json 전체 대신 작은 1건 파일만 읽도록).
    # 원본 related.json 은 하위 호환을 위해 그대로 두고, 그 내용을 event-id 별 파일로 나눠 쓴다.
    related_src = out_lang_dir / "related.json"
    out_related_dir = out_lang_dir / "related"
    if related_src.is_file():
        try:
            related_map = json.loads(related_src.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            related_map = {}
            print(f"   ⚠ related.json 읽기 실패 — 사건별 related 분할 건너뜀: {exc}")
        if isinstance(related_map, dict):
            if out_related_dir.is_dir():
                for existing in out_related_dir.glob("*.json"):
                    existing.unlink()
            out_related_dir.mkdir(parents=True, exist_ok=True)
            related_written = 0
            for event_id, items in sorted(related_map.items()):
                if not isinstance(items, list) or not items:
                    continue
                if not re.fullmatch(r"[a-z0-9-]{5,64}", str(event_id)):
                    continue
                (out_related_dir / f"{event_id}.json").write_text(
                    json.dumps(items, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8",
                )
                related_written += 1
            print(f"   🔗 related/{lang}: 사건별 연관 파일 {related_written}개 생성 (related.json 유지)")

    for w in warnings[:10]:
        print(f"   ⚠ {w}")
    print(
        f"✅ public/data/{lang}/ 스냅샷 생성 완료 — "
        f"{len(days_index)}일 / {len(filtered)}건 "
        f"(S:{grade_totals['S']} A:{grade_totals['A']} B:{grade_totals['B']} C:{grade_totals['C']} | "
        f"kr:{region_totals['kr']} world:{region_totals['world']})"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="그날의 하늘 정적 JSON 스냅샷 빌더")
    parser.add_argument("--input", type=Path, default=None, help="단일 입력 JSON 경로")
    parser.add_argument("--lang", choices=("ko", "en"), default="ko", help="출력 언어")
    args = parser.parse_args()

    events = load_source_events(args.input)
    build_snapshots(events, args.lang)
    return 0


if __name__ == "__main__":
    sys.exit(main())
