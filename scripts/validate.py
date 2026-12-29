#!/usr/bin/env python3
"""그날의 하늘 (History Weather Atlas) 사건 데이터 검증기 — 표준 라이브러리만 사용, 의존성 0.

Unified Event Schema v2 검증:
  1. data/events.schema.json (JSON Schema Draft 2020-12) 구조 검증
  2. 무결성 규칙 점검:
     - 달력 일관성 (gregorian/julian/lunar, 2월 29일 윤년, solar_year·display_date·calendar_note)
     - 시대(era)·지역(region)·연도(solar_year) 일치
     - 신뢰도 등급(grade) ↔ 측정 방식(measurement) ↔ 수치 필드 규칙
       * documentary(사료)는 기온·강수·풍속 수치 5종 모두 null, raw_text 필수, 본문 °C/℃ 금지 (hanja_seal 은 선택 — 한국·동아시아 전근대 사료에만)
       * reanalysis·instrumental 은 station_distance_km 필수 + 거리 상한(S/A ≤ 50km, B ≤ 100km)
       * B 등급은 uncertainty 필수, A/B 국지 현상(heavy-rain/fog/thunderstorm)도 uncertainty 필수
     - 중복 id / 중복 (mmdd, slug) / 중복 (solar_year, mmdd, title)
     - https 출처 URL, 예시 도메인 금지, 이메일(개인정보) 금지, verified_date 미래 날짜 금지
  3. --list 로 사건 목록 요약 출력

사용법:
  python3 scripts/validate.py                       # data/curated/*.json 전체 검증 (기본값)
  python3 scripts/validate.py --dir data/curated --list
  python3 scripts/validate.py --data data/curated/12-24.json
  python3 scripts/validate.py --dir public/data/ko/days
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
DEFAULT_CURATED_DIR = ROOT / "data" / "curated"

KST = dt.timezone(dt.timedelta(hours=9))

KOREA_ERAS = {"three-kingdoms", "goryeo", "joseon", "korean-modern"}
WORLD_ERAS = {"world-ancient", "world-medieval", "world-modern"}

ERA_RANGES: dict[str, tuple[int | None, int | None]] = {
    "three-kingdoms": (None, 918),
    "goryeo": (918, 1392),
    "joseon": (1392, 1897),
    "korean-modern": (1897, None),
    "world-ancient": (None, 500),
    "world-medieval": (500, 1500),
    "world-modern": (1500, None),
}

GRADE_MEASUREMENT = {
    "S": {"instrumental", "documentary"},
    "A": {"reanalysis"},
    "B": {"reanalysis"},
    "C": {"documentary"},
}

MAX_STATION_DISTANCE_KM = {"S": 50.0, "A": 50.0, "B": 100.0}
LOCALIZED_CONDITIONS = {"heavy-rain", "fog", "thunderstorm"}
NUMERIC_WEATHER_FIELDS = ("temp_c", "temp_min_c", "temp_max_c", "precip_mm", "wind_kmh_max")

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
DEGREE_SYMBOL_RE = re.compile(r"°|℃")
FORBIDDEN_PHOTO_LICENSE_RE = re.compile(r"fair\s*use|\bnc\b|non-?commercial|\bnd\b|no-?deriv|all\s*rights\s*reserved", re.I)
ALLOWED_PHOTO_LICENSE_RE = re.compile(r"^(public\s*domain|pd[\s\-/]|cc0|cc[\s\-]by(?:[\s\-]sa)?(?:\s*[\d.]+)?)", re.I)


# ---------------------------------------------------------------------------
# 미니 JSON Schema 검증기 (표준 라이브러리 전용)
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

    if "oneOf" in schema:
        branches = schema["oneOf"]
        branch_errors = []
        matched = 0
        for br in branches:
            be: list[str] = []
            validate_against_schema(value, br, path, be, root_schema)
            if not be:
                matched += 1
            else:
                branch_errors.append(be)
        if matched != 1:
            if branch_errors:
                errors.extend(branch_errors[0])
            else:
                errors.append(f"{path}: oneOf 조건과 정확히 하나만 일치해야 합니다")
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
# 데이터 무결성 점검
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


def check_integrity(entries: list, today_kst: dt.date) -> list[str]:
    errors: list[str] = []

    id_counts = Counter(e.get("id") for e in entries if isinstance(e, dict))
    for value, n in id_counts.items():
        if n > 1:
            errors.append(f"중복된 id: {value!r} ({n}개 항목)")

    slug_counts = Counter((e.get("mmdd"), e.get("slug")) for e in entries if isinstance(e, dict))
    for value, n in slug_counts.items():
        if n > 1:
            errors.append(f"중복된 (mmdd, slug): {value!r} ({n}개 항목)")

    triple_counts = Counter(
        (e.get("solar_year"), e.get("mmdd"), e.get("title"))
        for e in entries
        if isinstance(e, dict)
    )
    for value, n in triple_counts.items():
        if n > 1:
            errors.append(f"중복된 사건(연도·월일·제목): {value!r} ({n}개 항목)")

    for i, entry in enumerate(entries):
        if not isinstance(entry, dict):
            continue
        label = f"events[{i}] ({entry.get('id', '?')})"

        # --- 달력 일관성 ------------------------------------------------
        cal = entry.get("calendar_type")
        year = entry.get("year")
        sy = entry.get("solar_year")
        md = entry.get("mmdd", "")
        disp = entry.get("display_date", "")
        cal_note = entry.get("calendar_note")

        if isinstance(md, str) and re.fullmatch(r"\d{2}-\d{2}", md):
            month, day = int(md[:2]), int(md[3:])
        else:
            month = day = -1

        if isinstance(year, int) and year == 0:
            errors.append(f"{label}: 역사 기년법에 0년은 존재하지 않습니다 (year=0)")
        if isinstance(sy, int) and sy == 0:
            errors.append(f"{label}: 역사 기년법에 0년은 존재하지 않습니다 (solar_year=0)")

        if isinstance(year, int) and isinstance(sy, int):
            if cal == "gregorian":
                if sy != year:
                    errors.append(f"{label}: gregorian 인데 solar_year({sy}) != year({year})")
            elif cal == "julian":
                if sy - year not in (0, 1):
                    errors.append(f"{label}: julian 인데 solar_year({sy}) 와 year({year}) 차이가 0~1년이 아닙니다")
                if "율리우스력" not in disp:
                    errors.append(f"{label}: julian 인데 display_date 에 '율리우스력' 표기가 없습니다")
                if not (cal_note or "").strip():
                    errors.append(f"{label}: julian 인데 calendar_note 가 비어 있습니다")
            elif cal == "lunar":
                if sy - year not in (0, 1):
                    errors.append(f"{label}: lunar 인데 solar_year({sy}) 와 year({year}) 차이가 0~1년이 아닙니다")
                if "음력" not in disp:
                    errors.append(f"{label}: lunar 인데 display_date 에 '음력' 표기가 없습니다")
                if not (cal_note or "").strip():
                    errors.append(f"{label}: lunar 인데 calendar_note 가 비어 있습니다")

            if sy > 0 and str(sy) not in disp:
                errors.append(f"{label}: display_date 에 양력 연도({sy})가 없습니다: {disp!r}")

        if month != -1 and cal in {"gregorian", "julian", "lunar"}:
            if f"{month}월 {day}일" not in disp:
                errors.append(f"{label}: display_date 에 양력 날짜({month}월 {day}일)가 없습니다: {disp!r}")

        if md == "02-29" and isinstance(sy, int):
            if cal == "julian":
                if sy % 4 != 0:
                    errors.append(f"{label}: 율리우스력 2월 29일인데 {sy}년은 윤년이 아닙니다")
            elif not _is_gregorian_leap(sy):
                errors.append(f"{label}: 2월 29일인데 양력 {sy}년은 윤년이 아닙니다")

        # --- 시대·지역·연도 일치 ----------------------------------------
        era = entry.get("era")
        region = entry.get("region")
        if region == "kr" and era not in KOREA_ERAS:
            errors.append(f"{label}: region=kr 인데 era={era!r} 가 한국사 시대가 아닙니다")
        if region == "world" and era not in WORLD_ERAS:
            errors.append(f"{label}: region=world 인데 era={era!r} 가 세계사 시대가 아닙니다")
        if era in ERA_RANGES and isinstance(sy, int):
            lo, hi = ERA_RANGES[era]
            if lo is not None and sy < lo:
                errors.append(f"{label}: era={era} 인데 solar_year {sy} 가 시대 범위 밖입니다 (>= {lo})")
            if hi is not None and sy > hi:
                errors.append(f"{label}: era={era} 인데 solar_year {sy} 가 시대 범위 밖입니다 (<= {hi})")

        # --- 날씨 등급·수치 규칙 ----------------------------------------
        weather = entry.get("weather") if isinstance(entry.get("weather"), dict) else {}
        editorial = entry.get("editorial") if isinstance(entry.get("editorial"), dict) else {}
        grade = weather.get("grade")
        measurement = weather.get("measurement")

        if grade in GRADE_MEASUREMENT and measurement not in GRADE_MEASUREMENT[grade]:
            allowed = "/".join(sorted(GRADE_MEASUREMENT[grade]))
            errors.append(f"{label}: grade={grade} 에 measurement={measurement!r} 는 맞지 않습니다 ({allowed})")

        if measurement == "documentary":
            for field in NUMERIC_WEATHER_FIELDS:
                if weather.get(field) is not None:
                    errors.append(f"{label}: documentary 인데 weather.{field} 에 수치가 있습니다 (지어낸 수치 금지)")
            if weather.get("wmo_code") is not None:
                errors.append(f"{label}: documentary 인데 wmo_code 가 있습니다")
            if not (weather.get("raw_text") or "").strip():
                errors.append(f"{label}: documentary 인데 raw_text(원문 인용)가 비어 있습니다")
            if DEGREE_SYMBOL_RE.search(weather.get("label", "") or ""):
                errors.append(f"{label}: documentary 인데 weather.label 에 온도 기호가 있습니다")
            for text_name, text_val in (
                ("title", entry.get("title")),
                ("one_liner", entry.get("one_liner")),
                ("editorial.summary", editorial.get("summary")),
                ("editorial.weather_context", editorial.get("weather_context")),
            ):
                if DEGREE_SYMBOL_RE.search(text_val or ""):
                    errors.append(f"{label}: documentary 인데 {text_name} 에 온도 기호(°C/℃)가 있습니다")
        else:
            if weather.get("raw_text") is not None:
                errors.append(f"{label}: measurement={measurement} 인데 raw_text 가 있습니다")

        if measurement == "reanalysis":
            if weather.get("temp_min_c") is None and weather.get("temp_max_c") is None and weather.get("temp_c") is None:
                errors.append(f"{label}: reanalysis 인데 기온 수치가 모두 비어 있습니다")
        if measurement == "instrumental":
            if all(weather.get(f) is None for f in NUMERIC_WEATHER_FIELDS):
                errors.append(f"{label}: instrumental 인데 수치 필드가 모두 비어 있습니다")

        dist = weather.get("station_distance_km")
        if measurement in {"reanalysis", "instrumental"}:
            if dist is None:
                errors.append(f"{label}: measurement={measurement} 인데 station_distance_km 가 없습니다")
            elif grade in MAX_STATION_DISTANCE_KM and dist > MAX_STATION_DISTANCE_KM[grade]:
                cap = MAX_STATION_DISTANCE_KM[grade]
                errors.append(
                    f"{label}: station_distance_km {dist}km > {cap}km — 등급을 낮추거나 수치를 비우세요"
                )

        if grade == "B" and not (weather.get("uncertainty") or "").strip():
            errors.append(f"{label}: B등급(20CRv3)에는 오차 범위(uncertainty) 표기가 필수입니다")

        if grade in {"A", "B"} and weather.get("condition_code") in LOCALIZED_CONDITIONS:
            if not (weather.get("uncertainty") or "").strip():
                errors.append(
                    f"{label}: {grade}등급 국지 현상({weather.get('condition_code')})에는 uncertainty(국지 차이 안내)가 필수입니다"
                )

        tmin, tmax = weather.get("temp_min_c"), weather.get("temp_max_c")
        if isinstance(tmin, (int, float)) and isinstance(tmax, (int, float)) and tmin > tmax:
            errors.append(f"{label}: temp_min_c({tmin}) 가 temp_max_c({tmax}) 보다 큽니다")

        # --- 출처 URL / 이메일 금지 --------------------------------------
        urls_to_check = [("weather.source_url", weather.get("source_url"))]
        sources = editorial.get("sources") if isinstance(editorial.get("sources"), list) else []
        for si, src in enumerate(sources):
            if isinstance(src, dict):
                urls_to_check.append((f"editorial.sources[{si}].url", src.get("url")))

        for field_name, url in urls_to_check:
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
        verified = entry.get("verified_date")
        if isinstance(verified, str):
            try:
                vd = dt.date.fromisoformat(verified)
            except ValueError:
                errors.append(f"{label}: verified_date 가 YYYY-MM-DD 형식이 아닙니다: {verified!r}")
            else:
                if vd > today_kst:
                    errors.append(f"{label}: verified_date({verified}) 가 오늘({today_kst.isoformat()})보다 미래입니다")

        # --- 기록 사진(archivalPhoto) 라이선스·출처 무결성 ----------------
        photo = entry.get("archivalPhoto")
        if isinstance(photo, dict):
            lic = photo.get("license", "")
            if FORBIDDEN_PHOTO_LICENSE_RE.search(lic) or not ALLOWED_PHOTO_LICENSE_RE.search(lic.strip()):
                errors.append(f"{label}: archivalPhoto.license 허용 불가 ({lic!r}) — PD/CC0/CC BY/CC BY-SA만 허용")
            if isinstance(sy, int) and sy < 1839:
                errors.append(f"{label}: 사진 발명(1839) 이전 연도({sy})에 archivalPhoto 가 붙어 있습니다")
            for pfield in ("url", "thumbUrl", "pageUrl"):
                purl = photo.get(pfield, "")
                if not isinstance(purl, str) or not purl.startswith("https://"):
                    errors.append(f"{label}: archivalPhoto.{pfield} 는 https URL 이어야 합니다")

    return errors


def validate_file(
    path: Path,
    schema: dict,
    today_kst: dt.date,
    show_list: bool = False,
) -> tuple[bool, int, list[str]]:
    try:
        entries = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"❌ {path}: 파일을 읽지 못했습니다: {exc}")
        return False, 0, []

    if not isinstance(entries, list):
        print(f"❌ {path}: 최상위는 사건 배열이어야 합니다")
        return False, 0, []

    errors: list[str] = []
    validate_against_schema(entries, schema, "events", errors, schema)
    errors.extend(check_integrity(entries, today_kst))

    # Enforce filename MM-DD consistency when validating per-day files (e.g., 03-01.json)
    if re.fullmatch(r"\d{2}-\d{2}", path.stem):
        for i, entry in enumerate(entries):
            if isinstance(entry, dict) and entry.get("mmdd") != path.stem:
                errors.append(
                    f"events[{i}] ({entry.get('id', '?')}): mmdd({entry.get('mmdd')!r}) 가 파일명({path.stem!r})과 일치하지 않습니다"
                )

    ids = [e["id"] for e in entries if isinstance(e, dict) and isinstance(e.get("id"), str)]

    try:
        shown = path.resolve().relative_to(ROOT)
    except ValueError:
        shown = path

    if errors:
        print(f"❌ {shown} 검증 실패 — 오류 {len(errors)}건")
        for err in errors:
            print(f"   - {err}")
        return False, len(entries), ids

    grades = Counter(e["weather"]["grade"] for e in entries)
    regions = Counter(e["region"] for e in entries)
    scopes = Counter(e["scope"] for e in entries)
    days = Counter(e["mmdd"] for e in entries)

    print(f"✅ {shown} 검증 통과 — 사건 {len(entries)}개 (스키마: data/events.schema.json v2)")
    print("   월일: " + ", ".join(f"{d}({n})" for d, n in sorted(days.items())))
    print("   등급: " + ", ".join(f"{g} {grades.get(g, 0)}" for g in ("S", "A", "B", "C")))
    print(f"   지역: kr {regions.get('kr', 0)}, world {regions.get('world', 0)} | "
          f"scope: global {scopes.get('global', 0)}, kr_only {scopes.get('kr_only', 0)}")

    if show_list:
        print("\n   날짜(MM-DD)  연도   등급  지역   스코프   장소 | 제목")
        for e in sorted(entries, key=lambda x: (x["mmdd"], x["solar_year"])):
            print(f"   {e['mmdd']}       {e['solar_year']:>5}  {e['weather']['grade']}    "
                  f"{e['region']:<5}  {e['scope']:<7}  {e['location']['name']} | {e['title']}")

    return True, len(entries), ids


def main() -> int:
    parser = argparse.ArgumentParser(description="그날의 하늘 사건 데이터 검증 (v2)")
    parser.add_argument("--data", type=Path, default=None, metavar="PATH",
                        help="검증할 사건 JSON 파일 (미지정 시 data/curated 전체 검증)")
    parser.add_argument("--dir", type=Path, default=None, metavar="DIR",
                        help="디렉토리 안의 모든 *.json 사건 파일을 검증 (미지정 시 data/curated)")
    parser.add_argument("--list", action="store_true", help="사건 목록 요약표 출력")
    args = parser.parse_args()

    try:
        schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"❌ 스키마를 읽지 못했습니다: {exc}")
        return 1

    today_kst = dt.datetime.now(dt.timezone.utc).astimezone(KST).date()

    if args.dir is None and args.data is None:
        args.dir = DEFAULT_CURATED_DIR

    if args.dir is not None:
        files = sorted(args.dir.glob("*.json"))
        if not files:
            print(f"❌ {args.dir} 에 검증할 JSON 파일이 없습니다")
            return 1
        all_ok = True
        total = 0
        seen_ids: dict[str, Path] = {}
        cross_file_dups: list[str] = []
        for f in files:
            ok, count, ids = validate_file(f, schema, today_kst, show_list=args.list)
            all_ok = all_ok and ok
            total += count
            for eid in ids:
                prev = seen_ids.get(eid)
                if prev is not None and prev != f:
                    cross_file_dups.append(f"교차 파일 중복 id: {eid!r} ({prev.name} ↔ {f.name})")
                else:
                    seen_ids[eid] = f
        if cross_file_dups:
            all_ok = False
            print(f"\n❌ 전체 디렉토리 교차 검증 실패 — 중복 id {len(cross_file_dups)}건")
            for dup in cross_file_dups:
                print(f"   - {dup}")
        print(f"\n총 {len(files)}개 파일 / {total}건 검증 {'완료' if all_ok else '실패'}")
        return 0 if all_ok else 1

    ok, _, _ = validate_file(args.data, schema, today_kst, show_list=args.list)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
