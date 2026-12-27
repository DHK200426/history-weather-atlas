#!/usr/bin/env python3
"""그날의 하늘 — 2단계: 선정된 중요 사건에 실제 역사 기상 매칭 (Weather-Second).

원칙:
  - 1단계(`scripts/collect_important_events.py`)가 뽑은 `data/important_events.json`을 입력으로 받아,
    중요도 순위대로 해당 날짜·좌표의 실제 역사 기상 데이터를 조회·결합한다.
  - 기상 라우팅 우선순위 (지어낸 수치 0건, 거리 상한 엄수):
      1. S등급 (instrumental): NOAA GHCN-Daily 관측소 (≤50km)
      2. S등급 (instrumental): Met Office HadCET (1772~, 영국 중부 ≤50km)
      3. A등급 (reanalysis)  : Open-Meteo Copernicus ERA5 (1940~현재, ≤50km)
      4. B등급 (reanalysis)  : NOAA 20CRv3 via UCAR RDA THREDDS NCSS (1836~1939, ≤100km)
  - 기상 데이터를 자동 확보할 수 없는 고대·근세 사건(예: 1836년 이전 사료 필요 사건)은
    추정 수치를 넣지 않고 `data/weather_unmatched_report.json`에 투명하게 기록한다.
  - 이미 `data/curated/*.json`에 큐레이션된 (mmdd, solar_year, region)은 중복 조회하지 않는다.

사용법:
  python3 scripts/attach_weather.py
  python3 scripts/attach_weather.py --input data/important_events.json --output data/raw_events.json --target-per-day 4
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import re
import sys
import threading
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from weather_utils import haversine_km, wmo_to_condition  # noqa: E402

GAZETTEER_PATH = ROOT / "data" / "gazetteer.json"
CURATED_DIR = ROOT / "data" / "curated"
CACHE_DIR = ROOT / "data" / "cache" / "weather"
DEFAULT_INPUT = ROOT / "data" / "important_events.json"
DEFAULT_OUTPUT = ROOT / "data" / "raw_events.json"
DEFAULT_UNMATCHED = ROOT / "data" / "weather_unmatched_report.json"

UA = "HistoryWeatherAtlas/0.3 (https://history-weather-atlas.pages.dev; weather-second-attacher)"

# HadCET Central England reference stations (Rothamsted, Malvern, Stonyhurst)
HADCET_STATIONS = [
    (51.806, -0.360),
    (52.110, -2.320),
    (53.850, -2.470),
]


def is_valid_gregorian_date(year: int, mmdd: str) -> bool:
    try:
        dt.date(year, int(mmdd[:2]), int(mmdd[3:]))
        return True
    except ValueError:
        return False


def cached_get_text(url: str, cache_file: Path, delay: float, timeout: int = 20) -> str | None:
    if cache_file.is_file():
        return cache_file.read_text(encoding="utf-8")
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    if delay > 0:
        time.sleep(delay)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            text = resp.read().decode("utf-8", errors="replace")
        cache_file.write_text(text, encoding="utf-8")
        return text
    except Exception:
        return None


class WeatherRouter:
    def __init__(self, gazetteer: dict, delay: float) -> None:
        self.delay = delay
        self.stations = gazetteer.get("stations_ghcn", [])
        self._hadcet: dict[str, float] | None = None
        self._ghcn_cache: dict[str, dict[str, dict]] = {}
        self._lock = threading.Lock()

    def lookup_ghcn(self, date_str: str, lat: float, lng: float) -> dict | None:
        year = int(date_str[:4])
        best_st = None
        best_dist = 9999.0
        for st in self.stations:
            if year < st["start_year"]:
                continue
            d = haversine_km(lat, lng, st["lat"], st["lng"])
            if d <= 50.0 and d < best_dist:
                best_dist = d
                best_st = st
        if not best_st:
            return None

        stid = best_st["id"]
        with self._lock:
            if stid not in self._ghcn_cache:
                url = f"https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/{stid}.csv"
                raw = cached_get_text(url, CACHE_DIR / "ghcn" / f"{stid}.csv", self.delay, timeout=30)
                table: dict[str, dict] = {}
                if raw:
                    for row in csv.DictReader(io.StringIO(raw)):
                        table[row["DATE"]] = {
                            "tavg": row.get("TAVG", "").strip(),
                            "tmin": row.get("TMIN", "").strip(),
                            "tmax": row.get("TMAX", "").strip(),
                            "prcp": row.get("PRCP", "").strip(),
                        }
                self._ghcn_cache[stid] = table

        rec = self._ghcn_cache[stid].get(date_str)
        if not rec:
            return None

        def parse_tenth(v: str) -> float | None:
            if not v:
                return None
            try:
                return round(int(v) / 10.0, 1)
            except ValueError:
                return None

        tavg = parse_tenth(rec["tavg"])
        tmin = parse_tenth(rec["tmin"])
        tmax = parse_tenth(rec["tmax"])
        prcp = parse_tenth(rec["prcp"])
        if tavg is None and tmin is None and tmax is None:
            return None
        if tmin is not None and tmax is not None and tmin > tmax:
            return None

        ref_t = tavg if tavg is not None else (tmin if tmin is not None else tmax)
        if prcp is not None and prcp >= 20.0:
            cond, label, tone = "heavy-rain", "폭우", "downpour"
        elif prcp is not None and prcp >= 1.0:
            if ref_t is not None and ref_t <= 0.5:
                cond, label, tone = "snow", "눈", "snow"
            else:
                cond, label, tone = "rain", "비", "rain"
        elif prcp is not None and prcp > 0:
            cond, label, tone = "drizzle", "약한 비", "drizzle-night"
        elif ref_t is not None and ref_t <= 2.0:
            cond, label, tone = "clear", "추운 맑음", "clear-cold"
        elif ref_t is not None and ref_t >= 26.0:
            cond, label, tone = "hot", "무더위", "clear-mild"
        else:
            cond, label, tone = "partly-cloudy", "비 없음 · 온화함", "cloud-mild"

        return {
            "grade": "S",
            "measurement": "instrumental",
            "condition_code": cond,
            "label": label,
            "wmo_code": None,
            "temp_c": tavg,
            "temp_min_c": tmin,
            "temp_max_c": tmax,
            "precip_mm": prcp,
            "wind_kmh_max": None,
            "station_distance_km": best_dist,
            "uncertainty": None,
            "raw_text": None,
            "hanja_seal": None,
            "source_name": f"{best_st['name']} ({best_dist}km)",
            "source_url": f"https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/{stid}.csv",
            "_card_tone": tone,
        }

    def lookup_hadcet(self, date_str: str, lat: float, lng: float) -> dict | None:
        year = int(date_str[:4])
        if year < 1772:
            return None
        min_dist = min(haversine_km(lat, lng, slat, slng) for slat, slng in HADCET_STATIONS)
        if min_dist > 50.0:
            return None

        with self._lock:
            if self._hadcet is None:
                url = "https://www.metoffice.gov.uk/hadobs/hadcet/data/meantemp_daily_totals.txt"
                raw = cached_get_text(url, CACHE_DIR / "hadcet_daily.txt", self.delay, timeout=25)
                self._hadcet = {}
                if raw:
                    for line in raw.splitlines():
                        parts = line.strip().split()
                        if len(parts) >= 2 and re.fullmatch(r"\d{4}-\d{2}-\d{2}", parts[0]):
                            try:
                                val = float(parts[1])
                                if val > -90:
                                    self._hadcet[parts[0]] = val
                            except ValueError:
                                pass

        temp = self._hadcet.get(date_str)
        if temp is None:
            return None
        cond = "cold" if temp <= 4.0 else ("hot" if temp >= 23.0 else "partly-cloudy")
        label = "겨울 한기" if temp <= 4.0 else ("무더위" if temp >= 23.0 else "온화함")
        tone = "clear-cold" if temp <= 4.0 else "cloud-mild"
        return {
            "grade": "S",
            "measurement": "instrumental",
            "condition_code": cond,
            "label": label,
            "wmo_code": None,
            "temp_c": round(temp, 1),
            "temp_min_c": None,
            "temp_max_c": None,
            "precip_mm": None,
            "wind_kmh_max": None,
            "station_distance_km": min_dist,
            "uncertainty": "Met Office HadCET 영국 중부 일평균 기온 단일 계열 (최저·최고·강수 미제공)",
            "raw_text": None,
            "hanja_seal": None,
            "source_name": f"Met Office HadCET (영국 중부 일평균, {min_dist}km)",
            "source_url": "https://www.metoffice.gov.uk/hadobs/hadcet/data/meantemp_daily_totals.txt",
            "_card_tone": tone,
        }

    def fetch_era5(self, date_str: str, lat: float, lng: float) -> dict | None:
        year = int(date_str[:4])
        if year < 1940:
            return None
        url = (
            f"https://archive-api.open-meteo.com/v1/archive"
            f"?latitude={lat:.4f}&longitude={lng:.4f}"
            f"&start_date={date_str}&end_date={date_str}"
            f"&daily=weather_code,temperature_2m_mean,temperature_2m_max,temperature_2m_min,"
            f"precipitation_sum,wind_speed_10m_max&timezone=auto"
        )
        key = f"{date_str}_{lat:.3f}_{lng:.3f}".replace("-", "_").replace(".", "p")
        raw = cached_get_text(url, CACHE_DIR / "era5" / f"{key}.json", self.delay, timeout=18)
        if not raw:
            return None
        try:
            data = json.loads(raw)
            daily = data["daily"]
            wmo = daily["weather_code"][0]
            tmean = daily["temperature_2m_mean"][0]
            tmin = daily["temperature_2m_min"][0]
            tmax = daily["temperature_2m_max"][0]
            prcp = daily["precipitation_sum"][0]
            wind = daily["wind_speed_10m_max"][0]
            if tmin is None or tmax is None:
                return None
            dist = haversine_km(lat, lng, float(data["latitude"]), float(data["longitude"]))
            if dist > 50.0:
                return None
            cond, label, tone = wmo_to_condition(wmo, tmean if tmean is not None else tmin)
            unc = f"ERA5 ~25km 격자 일별 재분석 값 (격자 중심 거리 {dist}km)"
            if cond in {"heavy-rain", "fog", "thunderstorm"}:
                unc += " — 격자 평균값으로 국지 기상과 차이가 있을 수 있음"
            return {
                "grade": "A",
                "measurement": "reanalysis",
                "condition_code": cond,
                "label": label,
                "wmo_code": int(wmo) if wmo is not None else None,
                "temp_c": round(float(tmean), 1) if tmean is not None else None,
                "temp_min_c": round(float(tmin), 1),
                "temp_max_c": round(float(tmax), 1),
                "precip_mm": round(max(0.0, float(prcp)), 1) if prcp is not None else None,
                "wind_kmh_max": round(max(0.0, float(wind)), 1) if wind is not None else None,
                "station_distance_km": dist,
                "uncertainty": unc,
                "raw_text": None,
                "hanja_seal": None,
                "source_name": "Open-Meteo · Copernicus ERA5 (~25km 격자)",
                "source_url": url,
                "_card_tone": tone,
            }
        except Exception:
            return None

    def fetch_20crv3(self, date_str: str, lat: float, lng: float) -> dict | None:
        year = int(date_str[:4])
        if year < 1836 or year > 1939:
            return None
        lon_q = lng if lng >= 0 else 360.0 + lng
        key = f"{date_str}_{lat:.2f}_{lng:.2f}".replace("-", "_").replace(".", "p")
        cache_path = CACHE_DIR / "20crv3" / f"{key}.json"
        if cache_path.is_file():
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            return cached if cached else None

        results: dict[str, tuple[list[float], float, float, str]] = {}
        for fname, var in (
            (f"anl_mean_{year}_TMIN_2m.nc", "tmin"),
            (f"anl_mean_{year}_TMAX_2m.nc", "tmax"),
            (f"anl_mean_{year}_APCP_sfc.nc", "tp"),
        ):
            url = (
                f"https://thredds.rda.ucar.edu/thredds/ncss/grid/files/g/d131003/anl/{fname}"
                f"?var={var}&latitude={lat:.4f}&longitude={lon_q:.4f}"
                f"&time_start={date_str}T00:00:00Z&time_end={date_str}T23:59:59Z&accept=csv"
            )
            if self.delay > 0:
                time.sleep(self.delay)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=18) as resp:
                    body = resp.read().decode("utf-8", errors="replace")
                rows = [r for r in csv.reader(io.StringIO(body)) if r]
                if len(rows) < 2:
                    continue
                glat = float(rows[1][2])
                glon = float(rows[1][3])
                if glon > 180:
                    glon -= 360.0
                vals = [float(r[-1]) for r in rows[1:]]
                results[var] = (vals, glat, glon, url)
            except Exception:
                continue

        if "tmin" not in results or "tmax" not in results:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_text("null", encoding="utf-8")
            return None

        tmins = [round(v - 273.15, 1) for v in results["tmin"][0]]
        tmaxs = [round(v - 273.15, 1) for v in results["tmax"][0]]
        tmin_c = min(tmins)
        tmax_c = max(tmaxs)
        if tmin_c > tmax_c:
            tmin_c, tmax_c = tmax_c, tmin_c
        glat, glon = results["tmin"][1], results["tmin"][2]
        dist = haversine_km(lat, lng, glat, glon)
        if dist > 100.0:
            return None

        precip_mm = round(max(0.0, sum(results["tp"][0])), 1) if "tp" in results else None

        if precip_mm is not None and precip_mm >= 15.0:
            cond, label, tone = "heavy-rain", "강한 비", "downpour"
        elif precip_mm is not None and precip_mm >= 1.5:
            if tmax_c <= 1.0:
                cond, label, tone = "snow", "눈 · 추위", "snow"
            else:
                cond, label, tone = "rain", "비", "rain"
        elif tmin_c <= 0.0:
            cond, label, tone = "overcast", "쌀쌀함", "cloud-cold"
        elif tmax_c >= 28.0:
            cond, label, tone = "hot", "더위", "clear-mild"
        else:
            cond, label, tone = "partly-cloudy", "비 없음", "cloud-mild"

        payload = {
            "grade": "B",
            "measurement": "reanalysis",
            "condition_code": cond,
            "label": label,
            "wmo_code": None,
            "temp_c": round((tmin_c + tmax_c) / 2.0, 1),
            "temp_min_c": tmin_c,
            "temp_max_c": tmax_c,
            "precip_mm": precip_mm,
            "wind_kmh_max": None,
            "station_distance_km": dist,
            "uncertainty": f"NOAA 20CRv3 ~75km 광역 재분석 앙상블 평균 (격자 거리 {dist}km — 국지 기상과 오차 가능)",
            "raw_text": None,
            "hanja_seal": None,
            "source_name": "NOAA-CIRES-DOE 20CRv3 (UCAR RDA THREDDS, ~75km 격자)",
            "source_url": results["tmin"][3],
            "_card_tone": tone,
        }
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        return payload

    def route(self, solar_year: int, mmdd: str, lat: float, lng: float) -> tuple[dict | None, str]:
        if not is_valid_gregorian_date(solar_year, mmdd):
            return None, "invalid_leap_date"
        today = dt.date.today()
        ev_date = dt.date(solar_year, int(mmdd[:2]), int(mmdd[3:]))
        if ev_date > today - dt.timedelta(days=5):
            return None, "too_recent_for_archive"

        date_str = f"{solar_year:04d}-{mmdd}"
        if solar_year < 1772:
            return None, "pre-1772_documentary_needed"

        # 1. Grade S: GHCN-Daily station (≤50km)
        w = self.lookup_ghcn(date_str, lat, lng)
        if w:
            return w, "matched_ghcn_S"

        # 2. Grade S: Met Office HadCET (1772~, Central England ≤50km)
        w = self.lookup_hadcet(date_str, lat, lng)
        if w:
            return w, "matched_hadcet_S"

        if solar_year < 1836:
            return None, "pre-1836_documentary_needed"

        # 3. Grade A: Open-Meteo ERA5 (1940~)
        if solar_year >= 1940:
            w = self.fetch_era5(date_str, lat, lng)
            if w:
                return w, "matched_era5_A"
            return None, "era5_no_coverage"

        # 4. Grade B: NOAA 20CRv3 (1836~1939)
        w = self.fetch_20crv3(date_str, lat, lng)
        if w:
            return w, "matched_20crv3_B"
        return None, "20crv3_no_coverage"


def load_flagship_keys() -> set[tuple[str, int, str]]:
    """이미 data/curated 에 큐레이션된 (mmdd, solar_year, region) 키."""
    keys: set[tuple[str, int, str]] = set()
    for f in sorted(CURATED_DIR.glob("*.json")):
        for ev in json.loads(f.read_text(encoding="utf-8")):
            keys.add((ev["mmdd"], int(ev["solar_year"]), ev["region"]))
    return keys


def main() -> int:
    parser = argparse.ArgumentParser(
        description="그날의 하늘 2단계 — 중요 사건에 실제 역사 기상 매칭 (Weather-Second)"
    )
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="1단계 출력 important_events.json")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="기상 결합 raw_events.json")
    parser.add_argument("--unmatched", type=Path, default=DEFAULT_UNMATCHED, help="미매칭(사료 필요) 리포트 경로")
    parser.add_argument("--kr-target", type=int, default=2, help="날짜당 한국사 최대 채택 수 (기본 2)")
    parser.add_argument("--world-target", type=int, default=3, help="날짜당 세계사 최대 채택 수 (기본 3)")
    parser.add_argument("--target-per-day", type=int, default=4, help="날짜당 총 채택 목표 (기본 4)")
    parser.add_argument("--delay", type=float, default=0.12, help="기상 API 딜레이(초)")
    args = parser.parse_args()

    if not args.input.is_file():
        print(f"❌ 1단계 파일이 없습니다: {args.input} (먼저 scripts/collect_important_events.py 실행)")
        return 1

    gazetteer = json.loads(GAZETTEER_PATH.read_text(encoding="utf-8"))
    router = WeatherRouter(gazetteer, args.delay)
    flagship_keys = load_flagship_keys()

    important_events = json.loads(args.input.read_text(encoding="utf-8"))
    by_day: dict[str, list[dict]] = defaultdict(list)
    for ev in important_events:
        by_day[ev["mmdd"]].append(ev)

    matched_all: list[dict] = []
    unmatched_report: list[dict] = []
    grade_counts: Counter[str] = Counter()

    print(f"🌦️ [2단계 Weather-Second] 기상 매칭 시작: {len(by_day)}일 / 후보 {len(important_events)}건")

    for mmdd in sorted(by_day.keys()):
        day_cands = by_day[mmdd]
        kr_cands = sorted(
            [e for e in day_cands if e["region"] == "kr"],
            key=lambda x: (-x.get("importance_score", 0), -x.get("sitelinks", 0)),
        )
        world_cands = sorted(
            [e for e in day_cands if e["region"] == "world"],
            key=lambda x: (-x.get("importance_score", 0), -x.get("sitelinks", 0)),
        )

        day_selected: list[dict] = []
        kr_picked = 0
        for ev in kr_cands:
            if kr_picked >= args.kr_target:
                break
            if (mmdd, int(ev["solar_year"]), "kr") in flagship_keys:
                continue
            w, status = router.route(int(ev["solar_year"]), mmdd, ev["location"]["lat"], ev["location"]["lng"])
            if w:
                rec = dict(ev)
                rec["raw_title"] = ev.get("ko_title") or ev.get("en_title") or ""
                rec["weather"] = w
                day_selected.append(rec)
                grade_counts[w["grade"]] += 1
                kr_picked += 1
            else:
                unmatched_report.append({
                    "mmdd": mmdd, "year": ev["solar_year"], "region": "kr",
                    "title": ev.get("ko_title") or ev.get("en_title"),
                    "importance_score": ev.get("importance_score"),
                    "reason": status, "source_url": ev.get("source_url"),
                })

        world_picked = 0
        used_continents: set[str] = set()
        # Pass 1: prefer diverse continents; Pass 2: fill remaining slots by pure importance
        for enforce_diversity in (True, False):
            for ev in world_cands:
                if world_picked >= args.world_target or len(day_selected) >= args.target_per_day:
                    break
                if any(s["id"] == ev["id"] for s in day_selected):
                    continue
                if (mmdd, int(ev["solar_year"]), "world") in flagship_keys:
                    continue
                cont = ev.get("continent", "other")
                if enforce_diversity and cont in used_continents:
                    continue
                w, status = router.route(int(ev["solar_year"]), mmdd, ev["location"]["lat"], ev["location"]["lng"])
                if w:
                    rec = dict(ev)
                    rec["raw_title"] = ev.get("ko_title") or ev.get("en_title") or ""
                    rec["weather"] = w
                    day_selected.append(rec)
                    grade_counts[w["grade"]] += 1
                    used_continents.add(cont)
                    world_picked += 1
                elif enforce_diversity:
                    unmatched_report.append({
                        "mmdd": mmdd, "year": ev["solar_year"], "region": "world",
                        "title": ev.get("ko_title") or ev.get("en_title"),
                        "en_title": ev.get("en_title"),
                        "importance_score": ev.get("importance_score"),
                        "sitelinks": ev.get("sitelinks"),
                        "reason": status, "source_url": ev.get("source_url"),
                    })

        matched_all.extend(day_selected)
        summary_str = ", ".join(
            f"[{e['weather']['grade']}] {e['solar_year']} {e['raw_title'][:18]}"
            for e in day_selected
        )
        print(f"  {mmdd}: {len(day_selected)}건 매칭 → {summary_str or '(플래그십 커버 또는 사료 대기)'}")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(matched_all, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.unmatched.write_text(json.dumps(unmatched_report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"✅ 2단계 완료 → {args.output.relative_to(ROOT)} ({len(matched_all)}건: "
        f"S:{grade_counts['S']} A:{grade_counts['A']} B:{grade_counts['B']})"
    )
    print(f"📋 사료·미매칭 리포트 → {args.unmatched.relative_to(ROOT)} ({len(unmatched_report)}건)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
