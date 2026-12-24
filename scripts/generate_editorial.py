#!/usr/bin/env python3
"""그날의 하늘 — 일회성 배치 한국어 해설 생성기.

data/raw_events.json 을 읽어 Unified Event Schema v2(data/events.schema.json)에
완벽히 부합하는 data/events_enriched.json 을 생성합니다.

기본 모드 (API 키 불필요):
  - 출처 텍스트와 실제 관측/재분석 수치만 사용해 담백한 에디토리얼 문장을 생성합니다.
  - 지어낸 기온/강수 수치나 근거 없는 기상 인과관계를 절대 넣지 않습니다.

선택 LLM 배치 모드 (--llm):
  - 환경변수 GEMINI_API_KEY 또는 OPENAI_API_KEY 가 있을 때 1회성 배치로 자연스러운
    한국어 제목·해설(one_liner, summary, weather_context, significance)을 다듬습니다.
  - 생성 후 documentary 등급 °C 금지 및 스키마 길이 제한을 자동 검증합니다.

사용법:
  python3 scripts/generate_editorial.py
  python3 scripts/generate_editorial.py --input data/raw_events.json --output data/events_enriched.json
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT = ROOT / "data" / "raw_events.json"
DEFAULT_OUTPUT = ROOT / "data" / "events_enriched.json"

CONTINENT_KO = {
    "americas": "아메리카",
    "europe": "유럽",
    "africa-mideast": "아프리카·중동",
    "east-south-asia": "아시아",
    "oceania-pacific": "오세아니아·태평양",
}

ERA_KO = {
    "three-kingdoms": "한국사 삼국·남북국 시대",
    "goryeo": "한국사 고려 시대",
    "joseon": "한국사 조선 시대",
    "korean-modern": "한국 근현대사",
    "world-ancient": "세계 고대사",
    "world-medieval": "세계 중세사",
    "world-modern": "세계 근현대사",
}

DEGREE_RE = re.compile(r"°|℃")
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")


def clamp_str(text: str, max_len: int) -> str:
    clean = re.sub(r"\s+", " ", (text or "").strip())
    clean = EMAIL_RE.sub("", clean)
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 1].rstrip(" ,.;:") + "…"


def format_mmdd_ko(mmdd: str) -> str:
    m, d = int(mmdd[:2]), int(mmdd[3:])
    return f"{m}월 {d}일"


def build_weather_context(item: dict) -> str:
    w = item["weather"]
    place = item["location"]["name"]
    grade = w["grade"]
    meas = w["measurement"]
    label = w["label"]
    dist = w.get("station_distance_km")

    if meas == "documentary":
        raw = w.get("raw_text") or ""
        return clamp_str(
            f"당일 사료 원문에는 '{raw}'로 기록되어 있으며, 계측 이전 시기이므로 기온과 강수 수치는 추정하지 않습니다.",
            340,
        )

    source_desc = {
        "S": f"{w['source_name']} 실측 기록",
        "A": f"Copernicus ERA5 재분석(~25km 격자, 거리 {dist}km)",
        "B": f"NOAA 20CRv3 광역 재분석(~75km 격자, 거리 {dist}km)",
    }.get(grade, w["source_name"])

    parts: list[str] = []
    if w.get("temp_c") is not None:
        parts.append(f"일평균 {w['temp_c']}°C")
    if w.get("temp_min_c") is not None and w.get("temp_max_c") is not None:
        parts.append(f"최저 {w['temp_min_c']}°C · 최고 {w['temp_max_c']}°C")
    if w.get("precip_mm") is not None:
        parts.append(f"강수량 {w['precip_mm']}mm")
    if w.get("wind_kmh_max") is not None:
        parts.append(f"최대 풍속 {w['wind_kmh_max']}km/h")

    metrics = ", ".join(parts) if parts else label
    note = (
        " 근대 이전 광역 격자 추정값이므로 국지 기상과 오차가 있을 수 있습니다."
        if grade == "B"
        else ""
    )
    return clamp_str(
        f"{source_desc}에 따르면 이날 {place} 일대는 '{label}' 날씨였으며 {metrics}로 기록되었습니다.{note}",
        340,
    )


def build_tags(item: dict) -> list[str]:
    tags: list[str] = []
    if item["region"] == "kr":
        tags.append("korea")
    else:
        tags.append("world")
    era = item["era"]
    if era in ("joseon", "goryeo", "three-kingdoms"):
        tags.append(era)
    elif item["year"] >= 1900:
        tags.append(f"{(item['year'] // 10) * 10}s")
    cond = item["weather"]["condition_code"]
    if cond != "unknown":
        tags.append(cond)
    grade_tag = f"grade-{item['weather']['grade'].lower()}"
    tags.append(grade_tag)
    # Keep unique, valid kebab-case, max 6
    out: list[str] = []
    for t in tags:
        clean = re.sub(r"[^a-z0-9-]+", "-", t.lower()).strip("-")
        if clean and clean not in out:
            out.append(clean[:30])
    return out[:6]


def enrich_deterministic(item: dict) -> dict:
    mmdd = item["mmdd"]
    year = int(item["year"])
    mmdd_ko = format_mmdd_ko(mmdd)
    display_date = f"{year}년 {mmdd_ko}"
    place = clamp_str(item["location"]["name"], 60)
    country_raw = item["location"]["country"]
    country = CONTINENT_KO.get(country_raw, clamp_str(country_raw, 36))

    w_raw = dict(item["weather"])
    card_tone = w_raw.pop("_card_tone", None) or "cloud-cold"
    if card_tone not in {
        "clear-cold", "clear-mild", "cloud-cold", "cloud-mild",
        "rain", "downpour", "drizzle-night", "snow", "wind", "joseon-ink",
    }:
        card_tone = "cloud-cold"

    weather = {
        "grade": w_raw["grade"],
        "measurement": w_raw["measurement"],
        "condition_code": w_raw["condition_code"],
        "label": clamp_str(w_raw["label"], 20),
        "wmo_code": w_raw.get("wmo_code"),
        "temp_c": w_raw.get("temp_c"),
        "temp_min_c": w_raw.get("temp_min_c"),
        "temp_max_c": w_raw.get("temp_max_c"),
        "precip_mm": w_raw.get("precip_mm"),
        "wind_kmh_max": w_raw.get("wind_kmh_max"),
        "station_distance_km": w_raw.get("station_distance_km"),
        "uncertainty": clamp_str(w_raw["uncertainty"], 155) if w_raw.get("uncertainty") else None,
        "raw_text": clamp_str(w_raw["raw_text"], 390) if w_raw.get("raw_text") else None,
        "hanja_seal": w_raw.get("hanja_seal"),
        "source_name": clamp_str(w_raw["source_name"], 115),
        "source_url": w_raw["source_url"],
    }

    if item["region"] == "kr" and item.get("raw_text_ko"):
        ko_text = clamp_str(item["raw_text_ko"], 360)
        ko_ext = clamp_str(item.get("ko_extract") or "", 320)
        title = clamp_str(item.get("ko_title") or item["raw_title"], 60)
        if len(title) < 2:
            title = f"{year}년 {mmdd_ko} {place}"
        one_liner = clamp_str(ko_text, 150)
        if len(one_liner) < 10:
            one_liner = f"{display_date} {place}에서 일어난 한국사 기록입니다."
        body_summary = f"{display_date}, {ko_text}"
        if ko_ext and ko_ext[:20] not in ko_text:
            body_summary = f"{body_summary} {ko_ext}"
        summary = clamp_str(body_summary, 400)
        if len(summary) < 15:
            summary = f"{display_date} {place} 일대에서 일어난 한국 근현대사 사건입니다."
    else:
        ko_title = (item.get("ko_title") or "").strip()
        ko_ext = clamp_str(item.get("raw_text_ko") or "", 360)
        en_text = clamp_str(item.get("raw_text_en") or item["raw_title"], 320)
        if ko_title:
            title = clamp_str(ko_title, 60)
        else:
            title = clamp_str(f"{item['raw_title']} ({year})", 60)
        if ko_ext and len(ko_ext) >= 15:
            one_liner = clamp_str(ko_ext, 150)
            summary = clamp_str(f"{display_date} {place} — {ko_ext}", 400)
        else:
            one_liner = clamp_str(f"{display_date} {place} — {en_text}", 150)
            summary = clamp_str(f"{display_date} {place} 일대에서 기록된 사건입니다. 원문 개요: {en_text}", 400)

    weather_context = build_weather_context(item)
    era_name = ERA_KO.get(item["era"], "역사 기록")
    significance = clamp_str(
        f"{era_name} 속 {display_date} {place}의 장면을 당일 실제 기상 자료({weather['grade']}등급)와 함께 보존한 아카이브 기록입니다.",
        300,
    )

    # Hard guard: never allow degree symbol in documentary texts
    if weather["measurement"] == "documentary":
        title = DEGREE_RE.sub("", title)
        one_liner = DEGREE_RE.sub("", one_liner)
        summary = DEGREE_RE.sub("", summary)
        weather_context = DEGREE_RE.sub("", weather_context)

    return {
        "id": item["id"],
        "slug": item["slug"],
        "mmdd": mmdd,
        "year": year,
        "solar_year": year,
        "display_date": display_date,
        "calendar_type": "gregorian",
        "calendar_note": None,
        "era": item["era"],
        "region": item["region"],
        "scope": item["scope"],
        "title": title,
        "one_liner": one_liner,
        "location": {
            "name": place,
            "country": country,
            "lat": round(float(item["location"]["lat"]), 4),
            "lng": round(float(item["location"]["lng"]), 4),
        },
        "weather": weather,
        "editorial": {
            "summary": summary,
            "weather_context": weather_context,
            "significance": significance,
            "sources": (
                [
                    {
                        "title": clamp_str(f"한국어 위키백과 — {item['ko_title']}", 115),
                        "url": item["ko_source_url"],
                    },
                    {
                        "title": clamp_str(item["source_title"], 115),
                        "url": item["source_url"],
                    },
                ]
                if item.get("ko_source_url") and item["ko_source_url"] != item["source_url"]
                else [
                    {
                        "title": clamp_str(item["source_title"], 115),
                        "url": item["source_url"],
                    }
                ]
            ),
        },
        "card_tone": card_tone,
        "tags": build_tags(item),
        "assets": {
            "card_slide1": None,
            "card_slide2": None,
        },
        "sensitive": bool(item.get("sensitive", False)),
        "verified_date": item["verified_date"],
    }


def polish_batch_openai(events: list[dict], api_key: str, model: str) -> list[dict]:
    """Optional one-shot LLM polish for world events using OpenAI-compatible API."""
    prompt_items = [
        {
            "id": ev["id"],
            "display_date": ev["display_date"],
            "place": ev["location"]["name"],
            "raw_summary": ev["editorial"]["summary"],
            "weather_label": ev["weather"]["label"],
            "weather_grade": ev["weather"]["grade"],
            "weather_metrics": ev["editorial"]["weather_context"],
        }
        for ev in events
    ]
    sys_msg = (
        "너는 역사 기상 아카이브 '그날의 하늘'의 한국어 에디터다. "
        "입력 JSON 배열의 각 사건에 대해 title(60자 이하), one_liner(140자 이하), "
        "summary(360자 이하), weather_context(320자 이하), significance(260자 이하)를 "
        "자연스럽고 담백한 한국어 에디토리얼 문체로 작성해 JSON 배열로 반환하라. "
        "절대 금지: 입력에 없는 기온·강수 수치 창작, 근거 없는 기상 인과관계 날조, 감탄사/과장."
    )
    body = json.dumps({
        "model": model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": sys_msg},
            {"role": "user", "content": json.dumps({"items": prompt_items}, ensure_ascii=False)},
        ],
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        content = json.loads(payload["choices"][0]["message"]["content"])
        by_id = {x["id"]: x for x in content.get("items", []) if isinstance(x, dict) and "id" in x}
        for ev in events:
            p = by_id.get(ev["id"])
            if not p:
                continue
            is_doc = ev["weather"]["measurement"] == "documentary"
            for k, lim in (("title", 60), ("one_liner", 150)):
                if isinstance(p.get(k), str) and len(p[k].strip()) >= 4:
                    val = clamp_str(p[k], lim)
                    if not (is_doc and DEGREE_RE.search(val)):
                        ev[k] = val
            for k, lim in (("summary", 400), ("weather_context", 340), ("significance", 300)):
                if isinstance(p.get(k), str) and len(p[k].strip()) >= 12:
                    val = clamp_str(p[k], lim)
                    if not (is_doc and DEGREE_RE.search(val)):
                        ev["editorial"][k] = val
    except Exception as exc:
        print(f"   ⚠ LLM 배치 폴백(결정적 템플릿 유지): {exc}")
    return events


def main() -> int:
    parser = argparse.ArgumentParser(description="그날의 하늘 — 배치 한국어 해설 생성기")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="입력 raw_events.json 경로")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="출력 events_enriched.json 경로")
    parser.add_argument("--llm", action="store_true", help="OPENAI_API_KEY가 있을 때 1회성 LLM 윤문 적용")
    parser.add_argument("--model", type=str, default="gpt-4o-mini", help="--llm 모드 모델명")
    args = parser.parse_args()

    if not args.input.is_file():
        print(f"❌ 입력 파일이 없습니다: {args.input} (먼저 scripts/collect_events.py 를 실행하세요)")
        return 1

    raw_items = json.loads(args.input.read_text(encoding="utf-8"))
    enriched: list[dict] = []
    seen_ids: set[str] = set()
    seen_slugs: set[tuple[str, str]] = set()

    for raw in raw_items:
        ev = enrich_deterministic(raw)
        # Ensure unique id and (mmdd, slug)
        base_id, base_slug = ev["id"], ev["slug"]
        suffix = 2
        while ev["id"] in seen_ids or (ev["mmdd"], ev["slug"]) in seen_slugs:
            ev["id"] = f"{base_id[:58]}-{suffix}"
            ev["slug"] = f"{base_slug[:58]}-{suffix}"
            suffix += 1
        seen_ids.add(ev["id"])
        seen_slugs.add((ev["mmdd"], ev["slug"]))
        enriched.append(ev)

    if args.llm:
        api_key = os.environ.get("OPENAI_API_KEY", "").strip()
        if not api_key:
            print("⚠ --llm 옵션이 지정되었으나 OPENAI_API_KEY 가 없어 결정적 에디토리얼 모드로 진행합니다.")
        else:
            print(f"✨ LLM 1회성 배치 윤문 시작 ({len(enriched)}건, 10건 단위)...")
            for i in range(0, len(enriched), 10):
                enriched[i:i + 10] = polish_batch_openai(enriched[i:i + 10], api_key, args.model)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(enriched, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"✅ {args.output.relative_to(ROOT)} 생성 완료 — {len(enriched)}건")
    return 0


if __name__ == "__main__":
    sys.exit(main())
