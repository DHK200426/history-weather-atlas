#!/usr/bin/env python3
"""그날의 하늘 (History Weather Atlas) 사건 데이터 검증기 — 표준 라이브러리만 사용, 의존성 0.

하는 일:
  1. data/events.schema.json (JSON Schema Draft 2020-12) 으로 사건 파일을 검증
  2. 스키마만으로 표현하기 어려운 무결성 규칙을 추가 점검
     - 달력 일관성 (그레고리력/율리우스력/음력, 2월 29일, 양력 연도·날짜 표기)
     - 시대(era)·지역(region)·연도 일치
     - 신뢰도 등급(tier) ↔ 측정 방식(measurement) ↔ 수치 필드 규칙
       * documentary(사료 정성 기록)는 기온·강수·풍속 수치 금지 (지어낸 °C 방지)
       * reanalysis·instrumental 은 stationDistanceKm 필수 + 거리 상한 (50/100km)
     - 중복 id / 중복 (연도·월일·제목), 출처 URL 형식, 이메일 주소 금지
  3. --list 로 사건 목록 요약 출력

사용법:
  python3 scripts/validate.py
  python3 scripts/validate.py --data data/events.sample.json --list

종료 코드: 통과 0, 실패 1
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "data" / "events.schema.json"
DEFAULT_DATA_PATH = ROOT / "data" / "events.sample.json"

KST = dt.timezone(dt.timedelta(hours=9))

KOREA_ERAS = {"three-kingdoms", "goryeo", "joseon", "korean-modern"}
WORLD_ERAS = {"world-ancient", "world-medieval", "world-modern"}

# era -> (최소 solarYear, 최대 solarYear). None 은 제한 없음(경계 포함).
ERA_RANGES: dict[str, tuple[int | None, int | None]] = {
    "three-kingdoms": (None, 918),
    "goryeo": (918, 1392),
    "joseon": (1392, 1897),
    "korean-modern": (1897, None),
    "world-ancient": (None, 500),
    "world-medieval": (500, 1500),
    "world-modern": (1500, None),
}

TIER_MEASUREMENT = {
    "S": {"instrumental", "documentary"},
    "A": {"reanalysis"},
    "B": {"reanalysis"},
    "C": {"documentary"},
}

# 등급별 사건 좌표 ↔ 관측소/격자 중심 허용 거리(km). 넘으면 등급을 낮추거나 수치를 비운다.
MAX_STATION_DISTANCE_KM = {"S": 50.0, "A": 50.0, "B": 100.0}

NUMERIC_WEATHER_FIELDS = ("tempMinC", "tempMaxC", "precipMm", "windKmhMax")

# AGENTS.md 의 '추천 태그 어휘'. 목록에 없는 태그는 오류가 아니라 안내만 한다.
RECOMMENDED_TAGS = {
    "korean-war", "world-war-ii", "cold-war", "joseon", "goryeo", "three-kingdoms",
    "seungjeongwon-ilgi", "sillok", "heavy-rain", "drizzle", "snow", "winter",
    "funeral", "hanyang", "hungnam", "evacuation", "christmas", "battle-of-the-bulge",
    "bastogne", "air-support", "berlin-wall", "1989", "night",
}

RECOMMENDED_CONDITION_CODES = {
    "clear", "partly-cloudy", "overcast", "fog", "drizzle", "rain", "heavy-rain",
    "shower", "snow", "sleet", "wind", "thunderstorm", "hot", "cold", "unknown",
}

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
DEGREE_SYMBOL_RE = re.compile(r"°|℃")


# ---------------------------------------------------------------------------
# 미니 JSON Schema 검증기 (이 저장소 스키마가 쓰는 키워드만 지원)
# ---------------------------------------------------------------------------
def _is_type(value, expected: str) -> bool:
    if expected == "object":
        return isinstance(value, dict)
    if expected == "array":
        return isinstance(value, list)
    if expected == "string":
        return isinstance(value, str)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "null":
        return value is None
    return False


def _check_format(value: str, fmt: str) -> bool:
    if fmt == "uri":
        parsed = urlparse(value)
        return bool(parsed.scheme and parsed.netloc)
    if fmt == "date":
        try:
            dt.date.fromisoformat(value)
            return True
        except ValueError:
            return False
    return True


def _resolve_ref(ref: str, root_schema: dict) -> dict | None:
    if not ref.startswith("#/"):
        return None
    node = root_schema
    for part in ref[2:].split("/"):
        part = part.replace("~1", "/").replace("~0", "~")
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node if isinstance(node, dict) else None


def validate_against_schema(value, schema: dict, path: str, errors: list[str], root_schema: dict) -> None:
    if "$ref" in schema:
        resolved = _resolve_ref(schema["$ref"], root_schema)
        if resolved is None:
            errors.append(f"{path}: 해석할 수 없는 $ref {schema['$ref']!r}")
            return
        validate_against_schema(value, resolved, path, errors, root_schema)
        return

    expected_type = schema.get("type")
    if expected_type is not None:
        allowed = expected_type if isinstance(expected_type, list) else [expected_type]
        if not any(_is_type(value, t) for t in allowed):
            errors.append(f"{path}: 타입이 {'/'.join(allowed)} 이어야 합니다 (실제: {type(value).__name__})")
            return

    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: {schema['const']!r} 이어야 합니다")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: {schema['enum']!r} 중 하나여야 합니다 (실제: {value!r})")

    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append(f"{path}: 길이가 {schema['minLength']} 이상이어야 합니다 (실제: {len(value)})")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errors.append(f"{path}: 길이가 {schema['maxLength']} 이하여야 합니다 (실제: {len(value)})")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{path}: 패턴 {schema['pattern']!r} 과 맞지 않습니다: {value!r}")
        if "format" in schema and not _check_format(value, schema["format"]):
            errors.append(f"{path}: {schema['format']} 형식이 아닙니다: {value!r}")

    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: {schema['minimum']} 이상이어야 합니다 (실제: {value})")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: {schema['maximum']} 이하여야 합니다 (실제: {value})")

    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            errors.append(f"{path}: 항목이 {schema['minItems']}개 이상이어야 합니다 (실제: {len(value)})")
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            errors.append(f"{path}: 항목이 {schema['maxItems']}개 이하여야 합니다 (실제: {len(value)})")
        if schema.get("uniqueItems"):
            seen = [json.dumps(v, ensure_ascii=False, sort_keys=True) for v in value]
            if len(seen) != len(set(seen)):
                errors.append(f"{path}: 중복 항목이 있습니다")
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            for i, item in enumerate(value):
                validate_against_schema(item, item_schema, f"{path}[{i}]", errors, root_schema)

    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                errors.append(f"{path}: 필수 필드 '{key}' 가 없습니다")
        props = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            for key in value:
                if key not in props:
                    errors.append(f"{path}: 스키마에 없는 필드 '{key}'")
        for key, subschema in props.items():
            if key in value:
                validate_against_schema(value[key], subschema, f"{path}.{key}", errors, root_schema)


# ---------------------------------------------------------------------------
# 데이터 무결성 점검 (스키마 밖의 규칙)
# ---------------------------------------------------------------------------
def _is_gregorian_leap(year: int) -> bool:
    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)


def _iter_strings(value, path: str):
    if isinstance(value, str):
        yield path, value
    elif isinstance(value, dict):
        for k, v in value.items():
            yield from _iter_strings(v, f"{path}.{k}")
    elif isinstance(value, list):
        for i, v in enumerate(value):
            yield from _iter_strings(v, f"{path}[{i}]")


def _is_example_host(host: str) -> bool:
    host = host.lower()
    return host in {"localhost", "example.com", "example.org", "example.net"} or host.endswith(
        (".example.com", ".example.org", ".example.net")
    )


def check_integrity(entries: list, today_kst: dt.date) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    notes: list[str] = []

    id_counts = Counter(e.get("id") for e in entries if isinstance(e, dict))
    for value, n in id_counts.items():
        if n > 1:
            errors.append(f"중복된 id: {value!r} ({n}개 항목)")

    triple_counts = Counter(
        (e.get("solarYear"), e.get("monthDay"), e.get("titleKo"))
        for e in entries
        if isinstance(e, dict)
    )
    for value, n in triple_counts.items():
        if n > 1:
            errors.append(f"중복된 사건(연도·월일·제목): {value!r} ({n}개 항목)")

    for i, entry in enumerate(entries):
        label = f"events[{i}] ({entry.get('id', '?')})"

        # --- 달력 일관성 ------------------------------------------------
        cal = entry.get("calendarType")
        year = entry.get("year")
        sy = entry.get("solarYear")
        md = entry.get("monthDay", "")
        disp = entry.get("dateDisplay", "")
        if isinstance(md, str) and re.fullmatch(r"\d{2}-\d{2}", md):
            month, day = int(md[:2]), int(md[3:])
        else:
            month = day = -1

        if isinstance(year, int) and isinstance(sy, int):
            if cal == "gregorian":
                if sy != year:
                    errors.append(f"{label}: gregorian 인데 solarYear({sy}) != year({year})")
            elif cal == "julian":
                if sy - year not in (0, 1):
                    errors.append(f"{label}: julian 인데 solarYear({sy}) 가 year({year}) 와 0~1년 차이가 아닙니다")
                if "율리우스력" not in disp:
                    errors.append(f"{label}: julian 인데 dateDisplay 에 '율리우스력' 표기가 없습니다")
            elif cal == "lunar":
                if sy - year not in (0, 1):
                    errors.append(f"{label}: lunar 인데 solarYear({sy}) 가 year({year}) 와 0~1년 차이가 아닙니다")
                if "음력" not in disp:
                    errors.append(f"{label}: lunar 인데 dateDisplay 에 '음력' 표기가 없습니다")

            if sy > 0 and str(sy) not in disp:
                errors.append(f"{label}: dateDisplay 에 양력 연도({sy})가 없습니다: {disp!r}")

        if month != -1 and cal in {"gregorian", "julian", "lunar"}:
            if f"{month}월 {day}일" not in disp:
                errors.append(f"{label}: dateDisplay 에 양력 날짜({month}월 {day}일)가 없습니다: {disp!r}")

        if md == "02-29" and isinstance(sy, int):
            if cal == "julian":
                if sy % 4 != 0:
                    errors.append(f"{label}: 율리우스력 2월 29일인데 {sy}년은 윤년이 아닙니다")
            elif not _is_gregorian_leap(sy):
                errors.append(f"{label}: 2월 29일인데 양력 {sy}년은 윤년이 아닙니다")

        # --- 시대·지역·연도 일치 ----------------------------------------
        era = entry.get("era")
        region = entry.get("region")
        if region == "korea" and era not in KOREA_ERAS:
            errors.append(f"{label}: region=korea 인데 era={era!r} 가 한국사 시대가 아닙니다")
        if region == "world" and era not in WORLD_ERAS:
            errors.append(f"{label}: region=world 인데 era={era!r} 가 세계사 시대가 아닙니다")
        if era in ERA_RANGES and isinstance(sy, int):
            lo, hi = ERA_RANGES[era]
            if lo is not None and sy < lo:
                errors.append(f"{label}: era={era} 인데 solarYear {sy} 가 시대 범위 밖입니다 (>= {lo})")
            if hi is not None and sy > hi:
                errors.append(f"{label}: era={era} 인데 solarYear {sy} 가 시대 범위 밖입니다 (<= {hi})")

        # --- 날씨 등급·수치 규칙 ----------------------------------------
        weather = entry.get("weather") if isinstance(entry.get("weather"), dict) else {}
        tier = weather.get("tier")
        measurement = weather.get("measurement")

        if tier in TIER_MEASUREMENT and measurement not in TIER_MEASUREMENT[tier]:
            allowed = "/".join(sorted(TIER_MEASUREMENT[tier]))
            errors.append(f"{label}: tier={tier} 에 measurement={measurement!r} 는 맞지 않습니다 ({allowed})")

        if measurement == "documentary":
            for field in NUMERIC_WEATHER_FIELDS:
                if weather.get(field) is not None:
                    errors.append(f"{label}: documentary 등급인데 {field} 에 수치가 있습니다 (지어낸 수치 금지)")
            if weather.get("wmoCode") is not None:
                errors.append(f"{label}: documentary 등급인데 wmoCode 가 있습니다")
            if not (weather.get("rawText") or "").strip():
                errors.append(f"{label}: documentary 등급인데 rawText(원문 인용)가 비어 있습니다")
            if DEGREE_SYMBOL_RE.search(weather.get("conditionLabel", "") or ""):
                errors.append(f"{label}: documentary 등급 conditionLabel 에 온도 기호가 있습니다")
            for field in ("titleKo", "summaryKo"):
                if DEGREE_SYMBOL_RE.search(entry.get(field, "") or ""):
                    errors.append(f"{label}: documentary 등급인데 {field} 에 온도 기호(°C/℃)가 있습니다")
        else:
            if weather.get("rawText") is not None:
                errors.append(f"{label}: measurement={measurement} 인데 rawText 가 있습니다")

        if measurement == "reanalysis":
            if weather.get("tempMinC") is None or weather.get("tempMaxC") is None:
                errors.append(f"{label}: reanalysis 인데 tempMinC/tempMaxC 가 비어 있습니다")
        if measurement == "instrumental":
            if all(weather.get(f) is None for f in NUMERIC_WEATHER_FIELDS):
                errors.append(f"{label}: instrumental 인데 수치 필드가 모두 비어 있습니다")

        dist = weather.get("stationDistanceKm")
        if measurement in {"reanalysis", "instrumental"}:
            if dist is None:
                errors.append(f"{label}: measurement={measurement} 인데 stationDistanceKm 가 없습니다")
            elif tier in MAX_STATION_DISTANCE_KM and dist > MAX_STATION_DISTANCE_KM[tier]:
                cap = MAX_STATION_DISTANCE_KM[tier]
                errors.append(
                    f"{label}: stationDistanceKm {dist}km > {cap}km — 등급을 낮추거나 수치를 비우세요"
                )

        tmin, tmax = weather.get("tempMinC"), weather.get("tempMaxC")
        if isinstance(tmin, (int, float)) and isinstance(tmax, (int, float)) and tmin > tmax:
            errors.append(f"{label}: tempMinC({tmin}) 가 tempMaxC({tmax}) 보다 큽니다")

        # --- 출처 URL / 이메일 금지 --------------------------------------
        for field_name, url in (("eventSourceUrl", entry.get("eventSourceUrl")),
                                ("weather.sourceUrl", weather.get("sourceUrl"))):
            if not isinstance(url, str) or not url.startswith("https://"):
                errors.append(f"{label}: {field_name} 은 https 여야 합니다: {url!r}")
            elif _is_example_host(urlparse(url).netloc):
                errors.append(f"{label}: {field_name} 이 예시 도메인입니다: {url}")

        for path, text in _iter_strings(entry, label):
            if text.startswith("http://") or text.startswith("https://"):
                continue
            if EMAIL_RE.search(text):
                errors.append(f"{path}: 이메일 주소처럼 보이는 문자열이 있습니다 — 개인정보 금지")

        # --- 확인 날짜 ---------------------------------------------------
        verified = entry.get("verifiedDate")
        if isinstance(verified, str):
            try:
                vd = dt.date.fromisoformat(verified)
            except ValueError:
                errors.append(f"{label}: verifiedDate 가 YYYY-MM-DD 형식이 아닙니다: {verified!r}")
            else:
                if vd > today_kst:
                    errors.append(f"{label}: verifiedDate({verified}) 가 오늘({today_kst.isoformat()})보다 미래입니다")

        # --- 안내(오류 아님) ---------------------------------------------
        for tag in entry.get("tags", []) if isinstance(entry.get("tags"), list) else []:
            if tag not in RECOMMENDED_TAGS:
                notes.append(f"{label}: 추천 태그 어휘에 없는 태그 '{tag}' (허용되지만 AGENTS.md 어휘에 추가 권장)")
        code = weather.get("conditionCode")
        if isinstance(code, str) and code not in RECOMMENDED_CONDITION_CODES:
            notes.append(f"{label}: 추천 conditionCode 어휘에 없는 '{code}' (허용되지만 어휘 통일 권장)")

    return errors, notes


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
def main() -> int:
    parser = argparse.ArgumentParser(description="그날의 하늘 사건 데이터 검증")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA_PATH, metavar="PATH",
                        help="검증할 사건 JSON 파일 (기본: data/events.sample.json)")
    parser.add_argument("--list", action="store_true", help="사건 목록 요약표를 출력")
    args = parser.parse_args()

    try:
        schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
        entries = json.loads(args.data.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"❌ 파일을 읽지 못했습니다: {exc}")
        return 1

    if not isinstance(entries, list):
        print("❌ 사건 파일 최상위는 배열이어야 합니다")
        return 1

    errors: list[str] = []
    validate_against_schema(entries, schema, "events", errors, schema)

    today_kst = dt.datetime.now(dt.timezone.utc).astimezone(KST).date()
    integrity_errors, notes = check_integrity(entries, today_kst)
    errors.extend(integrity_errors)

    if errors:
        print(f"❌ 검증 실패 — 오류 {len(errors)}건")
        for err in errors:
            print(f"   - {err}")
        return 1

    try:
        shown = args.data.resolve().relative_to(ROOT)
    except ValueError:
        shown = args.data

    tiers = Counter(e["weather"]["tier"] for e in entries)
    eras = Counter(e["era"] for e in entries)
    days = Counter(e["monthDay"] for e in entries)

    print(f"✅ {shown} 검증 통과 — 사건 {len(entries)}개 (스키마: data/events.schema.json)")
    print("   월일: " + ", ".join(f"{d} {n}" for d, n in sorted(days.items())))
    print("   등급: " + ", ".join(f"{t} {tiers.get(t, 0)}" for t in ("S", "A", "B", "C")))
    print("   시대: " + ", ".join(f"{name} {n}" for name, n in sorted(eras.items())))
    print(f"   고유 출처 URL: 사건 {len({e['eventSourceUrl'] for e in entries})}개 / "
          f"날씨 {len({e['weather']['sourceUrl'] for e in entries})}개")
    for note in notes:
        print(f"   ℹ {note}")

    if args.list:
        print("\n   날짜(월-일)  연도   등급  장소 | 제목")
        for e in sorted(entries, key=lambda x: (x["monthDay"], x["solarYear"])):
            print(f"   {e['monthDay']}  {e['solarYear']:>5}  {e['weather']['tier']}   "
                  f"{e['placeName']} | {e['titleKo']}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
