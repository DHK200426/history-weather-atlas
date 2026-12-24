#!/usr/bin/env python3
"""공통 기상·지리 순수 함수 (표준 라이브러리 전용).

- haversine_km: WGS84 구면 거리 (R = 6371.0088km, 소수 1자리 반올림)
- wmo_to_condition: WMO weather_code → (condition_code, Korean label, default card_tone)
"""
from __future__ import annotations

import math

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a)), 1)


def wmo_to_condition(wmo_code: int | None, temp_c: float | None = None) -> tuple[str, str, str]:
    """Return (condition_code, korean_label, card_tone) from WMO code."""
    is_cold = temp_c is not None and temp_c <= 3.0
    if wmo_code is None:
        return ("unknown", "기록 확인", "cloud-cold" if is_cold else "cloud-mild")
    if wmo_code == 0:
        return ("clear", "맑음", "clear-cold" if is_cold else "clear-mild")
    if wmo_code in (1, 2):
        return ("partly-cloudy", "구름 조금", "cloud-cold" if is_cold else "cloud-mild")
    if wmo_code == 3:
        return ("overcast", "흐림", "cloud-cold" if is_cold else "cloud-mild")
    if wmo_code in (45, 48):
        return ("fog", "안개", "cloud-cold")
    if wmo_code in (51, 53, 55, 56, 57):
        return ("drizzle", "이슬비", "drizzle-night")
    if wmo_code in (61, 63, 66):
        return ("rain", "비", "rain")
    if wmo_code in (65, 67, 82):
        return ("heavy-rain", "폭우", "downpour")
    if wmo_code in (71, 73, 75, 77, 85, 86):
        return ("snow", "눈", "snow")
    if wmo_code in (80, 81):
        return ("shower", "소나기", "rain")
    if wmo_code in (95, 96, 99):
        return ("thunderstorm", "뇌우", "downpour")
    return ("unknown", "흐림", "cloud-cold" if is_cold else "cloud-mild")
