#!/usr/bin/env python3
"""그날의 하늘 — SSOT(shared/theme-tokens.json) & docs/DESIGN.md 기반 카드 이미지 렌더러.

두 가지 분리 모드로 이미지를 생성합니다 (Cloudflare Pages 배포 용량 최적화):

  1. --mode og  (로컬 미리보기용 경량 이미지: 1200×630 JPEG/WebP, ~25~45KB)
     → out/cards-og/{MM-DD}/{slug}-og.jpg (또는 .webp)
     ※ 웹 공유 미리보기(og:image)는 public/og-default.png 단일 폴백을 쓰며 public/cards/ 는 배포하지 않는다.

  2. --mode sns --date MM-DD  (X·인스타그램용 1080×1350 3장 캐러셀 고화질 PNG + caption.txt)
     → out/cards/{MM-DD}/{slug}/
         • 검증된 PD/CC 기록 사진(archivalPhoto.verified === true)이 있을 때 (3장):
             01-weather.png (01/03 날씨 커버)
             02-photo.png   (02/03 기록 사진 단독 — 원본 비율 무크롭·무보정)
             03-story.png   (03/03 사건 해설 — 요약 · whyThisDaySky · 출처)
             caption.txt    (X용 짧은 훅 + 인스타용 3~4줄 설명 + 출처 + 해시태그)
         • 검증된 사진이 없으면 자동으로 2장 세트 폴백:
             01-weather.png (01/02 날씨 커버)
             02-story.png   (02/02 사건 해설)
             caption.txt
     → sensitive: true 사건은 자극적 문구 없이 차분한 추모·기록 톤으로 렌더링
       (일일 자동 회전에서 제외하려면 --exclude-sensitive 옵션 사용)

입력 데이터:
  - public/data/ko/days/{MM-DD}.json 또는 data/curated/{MM-DD}.json 직접 로드
    (--source auto|public|curated 또는 --input <파일경로>)

사용법:
  # 특정 날짜 SNS 3장 캐러셀(+2장 폴백) + 캡션 생성
  python3 scripts/render.py --mode sns --date 12-24
  python3 scripts/render.py --mode sns --date 12-24 --source curated
  python3 scripts/render.py --mode sns --input data/curated/01-02.json

  # 특정 사건 슬러그만 렌더링
  python3 scripts/render.py --mode sns --date 12-24 --source curated --slug ariane-1-first-launch-1979

  # 특정 날짜(또는 전체) 웹 OG용 경량 JPEG 생성
  python3 scripts/render.py --mode og --date 12-24 --format jpg
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import html
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKENS_PATH = ROOT / "shared" / "theme-tokens.json"
PUBLIC_DAYS_DIR = ROOT / "public" / "data" / "ko" / "days"
CURATED_DAYS_DIR = ROOT / "data" / "curated"
OUT_OG_DIR = ROOT / "out" / "cards-og"
OUT_SNS_DIR = ROOT / "out" / "cards"
PHOTO_CACHE_DIR = ROOT / "data" / "cache" / "photos"
FONT_CACHE_DIR = ROOT / "data" / "cache" / "fonts"
FONTS_DIR = ROOT / "fonts"

UA = "HistoryWeatherAtlas/0.3 (https://skyofthatday.wayvedev.workers.dev; sns-card-renderer)"
SITE_BASE_URL = "https://skyofthatday.wayvedev.workers.dev"
SITE_HOST = urllib.parse.urlparse(SITE_BASE_URL).netloc
MAX_PHOTO_BYTES = 15 * 1024 * 1024  # 15 MiB download cap for external Wikimedia photos
ALLOWED_PHOTO_HOSTS = {"upload.wikimedia.org"}

ERA_LABELS = {
    "three-kingdoms": "한국사 · 삼국~남북국",
    "goryeo": "한국사 · 고려",
    "joseon": "한국사 · 조선",
    "korean-modern": "한국사 · 근현대",
    "world-ancient": "세계사 · 고대",
    "world-medieval": "세계사 · 중세",
    "world-modern": "세계사 · 근현대",
}

ERA_HASHTAGS = {
    "three-kingdoms": "삼국시대",
    "goryeo": "고려사",
    "joseon": "조선시대",
    "korean-modern": "한국근현대사",
    "world-ancient": "세계고대사",
    "world-medieval": "세계중세사",
    "world-modern": "세계근현대사",
}

GRADE_LABELS = {
    "S": "S · 실측/직접기록",
    "A": "A · ERA5 재분석",
    "B": "B · 20CRv3 광역",
    "C": "C · 사료 원문",
}

GRADE_SHORT = {
    "S": "S등급 실측·직접기록",
    "A": "A등급 ERA5 재분석",
    "B": "B등급 20CRv3 광역재분석",
    "C": "C등급 사료 원문",
}

GRADE_PRIORITY = {"S": 0, "A": 1, "B": 2, "C": 3}

# docs/DESIGN.md §4 frosted glass & palette accents aligned with sky atmosphere
GLASS_THEMES = {
    "clear-cold": {
        "text": "#FFFFFF",
        "accent": "#BAE6FD",
        "panel_tint_rgb": "204, 229, 255",
        "panel_dark_a": 0.42,
        "story_dark_a": 0.62,
        "vignette": 0.24,
        "scrim_rgb": "5, 13, 28",
    },
    "clear-mild": {
        "text": "#FFFFFF",
        "accent": "#CBD5E1",
        "panel_tint_rgb": "214, 232, 255",
        "panel_dark_a": 0.44,
        "story_dark_a": 0.64,
        "vignette": 0.22,
        "scrim_rgb": "6, 15, 30",
    },
    "cloud-cold": {
        "text": "#FFFFFF",
        "accent": "#CBD5E1",
        "panel_tint_rgb": "206, 228, 242",
        "panel_dark_a": 0.38,
        "story_dark_a": 0.60,
        "vignette": 0.24,
        "scrim_rgb": "5, 12, 24",
    },
    "cloud-mild": {
        "text": "#FFFFFF",
        "accent": "#E2E8F0",
        "panel_tint_rgb": "215, 228, 240",
        "panel_dark_a": 0.40,
        "story_dark_a": 0.60,
        "vignette": 0.24,
        "scrim_rgb": "8, 14, 24",
    },
    "rain": {
        "text": "#FFFFFF",
        "accent": "#93C5FD",
        "panel_tint_rgb": "206, 224, 248",
        "panel_dark_a": 0.36,
        "story_dark_a": 0.58,
        "vignette": 0.28,
        "scrim_rgb": "4, 10, 20",
    },
    "downpour": {
        "text": "#FFFFFF",
        "accent": "#93C5FD",
        "panel_tint_rgb": "196, 218, 244",
        "panel_dark_a": 0.34,
        "story_dark_a": 0.58,
        "vignette": 0.30,
        "scrim_rgb": "4, 8, 16",
    },
    "drizzle-night": {
        "text": "#FFFFFF",
        "accent": "#CDBFFF",
        "panel_tint_rgb": "222, 218, 255",
        "panel_dark_a": 0.34,
        "story_dark_a": 0.58,
        "vignette": 0.30,
        "scrim_rgb": "4, 5, 15",
    },
    "snow": {
        "text": "#FFFFFF",
        "accent": "#DCEBFF",
        "panel_tint_rgb": "214, 230, 250",
        "panel_dark_a": 0.40,
        "story_dark_a": 0.60,
        "vignette": 0.22,
        "scrim_rgb": "5, 10, 23",
    },
    "wind": {
        "text": "#FFFFFF",
        "accent": "#BAE6FD",
        "panel_tint_rgb": "204, 226, 240",
        "panel_dark_a": 0.38,
        "story_dark_a": 0.58,
        "vignette": 0.26,
        "scrim_rgb": "6, 12, 20",
    },
    "joseon-ink": {
        "text": "#F7EFE2",
        "accent": "#F0B58D",
        "panel_tint_rgb": "246, 235, 214",
        "panel_dark_a": 0.34,
        "story_dark_a": 0.56,
        "vignette": 0.32,
        "scrim_rgb": "10, 8, 7",
    },
}

# Calm, dignified memorial palette for sensitive: true events
MEMORIAL_GLASS_THEME = {
    "text": "#F1F5F9",
    "accent": "#CBD5E1",
    "panel_tint_rgb": "214, 220, 228",
    "panel_dark_a": 0.46,
    "story_dark_a": 0.66,
    "vignette": 0.34,
    "scrim_rgb": "8, 11, 16",
    "gradient": ["#0b0f16", "#161d27", "#232c3a"],
}

TIME_OF_DAY_LABELS = {
    "dawn": "새벽",
    "morning": "오전",
    "afternoon": "오후",
    "dusk": "해 질 녘",
    "night": "밤",
}

FORBIDDEN_PHOTO_LICENSE_RE = re.compile(
    r"fair\s*use|\bnc\b|non-?commercial|\bnd\b|no-?deriv|all\s*rights\s*reserved",
    re.I,
)
ALLOWED_PHOTO_LICENSE_RE = re.compile(
    r"^(public\s*domain|pd[\s\-/]|cc0|cc[\s\-]by(?:[\s\-]sa)?(?:\s*[\d.]+)?)",
    re.I,
)
LOCALIZED_CONDITIONS = {"heavy-rain", "fog", "thunderstorm"}


def esc(val: object) -> str:
    return html.escape(str(val or ""), quote=True)


def fmt_minus(val: float, digits: int = 1) -> str:
    """Format signed float using typographic Unicode minus U+2212."""
    s = f"{val:.{digits}f}"
    return s.replace("-", "\u2212")


def is_documentary_weather(weather: dict) -> bool:
    if weather.get("measurement") == "documentary" or weather.get("grade") == "C":
        return True
    numeric_keys = ("temp_c", "temp_min_c", "temp_max_c", "precip_mm", "wind_kmh_max")
    return all(weather.get(k) is None for k in numeric_keys)


def format_temp_display(weather: dict) -> str:
    if is_documentary_weather(weather):
        return ""
    if weather.get("temp_c") is not None:
        return f"{fmt_minus(float(weather['temp_c']))}°C"
    if weather.get("temp_min_c") is not None and weather.get("temp_max_c") is not None:
        return f"{fmt_minus(float(weather['temp_min_c']))}° ~ {fmt_minus(float(weather['temp_max_c']))}°C"
    if weather.get("temp_max_c") is not None:
        return f"{fmt_minus(float(weather['temp_max_c']))}°C"
    if weather.get("temp_min_c") is not None:
        return f"{fmt_minus(float(weather['temp_min_c']))}°C"
    return "—"


def format_temp_short(weather: dict) -> str:
    if is_documentary_weather(weather):
        return ""
    if weather.get("temp_min_c") is not None and weather.get("temp_max_c") is not None:
        return f"{fmt_minus(float(weather['temp_min_c']))}° / {fmt_minus(float(weather['temp_max_c']))}°C"
    if weather.get("temp_c") is not None:
        return f"{fmt_minus(float(weather['temp_c']))}°C (일평균)"
    if weather.get("temp_max_c") is not None:
        return f"최고 {fmt_minus(float(weather['temp_max_c']))}°C"
    if weather.get("temp_min_c") is not None:
        return f"최저 {fmt_minus(float(weather['temp_min_c']))}°C"
    return "기록 없음"


def format_grade_badge(weather: dict) -> str:
    grade = weather["grade"]
    dist = weather.get("station_distance_km")
    if grade == "S":
        if weather.get("measurement") == "documentary":
            return "S · 사료 직접기록"
        return f"S · 관측소 실측 ({dist:.0f}km)" if isinstance(dist, (int, float)) else "S · 관측소 실측"
    if grade == "A":
        return f"A · ERA5 재분석 ({dist:.1f}km)" if isinstance(dist, (int, float)) else "A · ERA5 재분석"
    if grade == "B":
        return f"B · 20CRv3 광역 ({dist:.0f}km)" if isinstance(dist, (int, float)) else "B · 20CRv3 광역"
    return GRADE_LABELS.get(grade, grade)


def shorten_url(url: str, max_len: int = 58) -> str:
    parsed = urllib.parse.urlparse(url)
    host = parsed.netloc.removeprefix("www.")
    path = urllib.parse.unquote(parsed.path or "")
    combined = f"{host}{path}"
    if len(combined) > max_len:
        return combined[: max_len - 1] + "…"
    return combined


def normalize_event(raw: dict) -> dict:
    """Pass Unified Schema v2 through cleanly; normalize M0 camelCase if encountered."""
    if "mmdd" in raw and "editorial" in raw and "location" in raw:
        return raw
    try:
        sys.path.insert(0, str(ROOT / "scripts"))
        from build_snapshots import normalize_curated_event  # type: ignore

        return normalize_curated_event(raw)
    except Exception:
        return raw


# ---------------------------------------------------------------------------
# Archival Photo Verification, Caching & Pure-Stdlib Image Dimension Parser
# ---------------------------------------------------------------------------
def _is_allowed_photo_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(url)
    return (
        parsed.scheme == "https"
        and parsed.hostname in ALLOWED_PHOTO_HOSTS
        and not parsed.username
        and not parsed.password
    )


def is_valid_archival_photo_meta(ev: dict) -> bool:
    photo = ev.get("archivalPhoto")
    if not isinstance(photo, dict):
        return False
    if photo.get("verified") is not True:
        return False
    if int(ev.get("solar_year", 0)) < 1839:
        return False
    lic = str(photo.get("license") or "").strip()
    if not lic or FORBIDDEN_PHOTO_LICENSE_RE.search(lic) or not ALLOWED_PHOTO_LICENSE_RE.search(lic):
        return False
    url = str(photo.get("thumbUrl") or photo.get("url") or "").strip()
    if not _is_allowed_photo_url(url):
        return False
    return True


def parse_image_info(data: bytes) -> tuple[str, int, int] | None:
    """Detect (mime, width, height) from PNG, JPEG, or WebP bytes using stdlib only."""
    if len(data) < 24:
        return None
    # PNG
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        w, h = struct.unpack(">II", data[16:24])
        return ("image/png", w, h) if w > 0 and h > 0 else None
    # JPEG
    if data[:2] == b"\xff\xd8":
        i = 2
        n = len(data)
        while i + 9 < n:
            if data[i] != 0xFF:
                i += 1
                continue
            while i < n and data[i] == 0xFF:
                i += 1
            if i >= n:
                break
            marker = data[i]
            i += 1
            if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                continue
            if i + 2 > n:
                break
            seg_len = struct.unpack(">H", data[i : i + 2])[0]
            if seg_len < 2 or i + seg_len > n:
                break
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                if i + 7 <= n:
                    h, w = struct.unpack(">HH", data[i + 3 : i + 7])
                    return ("image/jpeg", w, h) if w > 0 and h > 0 else None
            i += seg_len
        return None
    # WebP
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        chunk = data[12:16]
        if chunk == b"VP8X" and len(data) >= 30:
            w = 1 + int.from_bytes(data[24:27], "little")
            h = 1 + int.from_bytes(data[27:30], "little")
            return ("image/webp", w, h)
        if chunk == b"VP8 " and len(data) >= 30:
            w = struct.unpack("<H", data[26:28])[0] & 0x3FFF
            h = struct.unpack("<H", data[28:30])[0] & 0x3FFF
            return ("image/webp", w, h)
        if chunk == b"VP8L" and len(data) >= 25:
            bits = struct.unpack("<I", data[21:25])[0]
            w = (bits & 0x3FFF) + 1
            h = ((bits >> 14) & 0x3FFF) + 1
            return ("image/webp", w, h)
    return None


def _candidate_photo_urls(photo: dict) -> list[str]:
    urls: list[str] = []
    for key in ("thumbUrl", "url"):
        u = str(photo.get(key) or "").strip()
        if _is_allowed_photo_url(u) and u not in urls:
            urls.append(u)
            # Strip tracking query params as fallback if present
            if "?" in u:
                clean = u.split("?", 1)[0]
                if _is_allowed_photo_url(clean) and clean not in urls:
                    urls.append(clean)
    return urls


def fetch_and_cache_photo(ev: dict, allow_network: bool = True) -> dict | None:
    """Verify archivalPhoto metadata, load/cache image bytes, and return render payload."""
    if not is_valid_archival_photo_meta(ev):
        return None
    photo = ev["archivalPhoto"]
    urls = _candidate_photo_urls(photo)
    if not urls:
        return None

    PHOTO_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    # Check local cache first across candidate URLs
    for u in urls:
        key = hashlib.sha256(u.encode("utf-8")).hexdigest()[:24]
        for ext in (".jpg", ".png", ".webp"):
            cached = PHOTO_CACHE_DIR / f"{key}{ext}"
            if cached.is_file():
                if cached.stat().st_size > MAX_PHOTO_BYTES:
                    continue
                raw = cached.read_bytes()
                info = parse_image_info(raw)
                if info:
                    mime, w, h = info
                    return {
                        "meta": photo,
                        "mime": mime,
                        "width": w,
                        "height": h,
                        "data_uri": f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}",
                        "cache_path": str(cached),
                    }

    if not allow_network:
        return None

    for u in urls:
        if not _is_allowed_photo_url(u):
            continue
        try:
            req = urllib.request.Request(
                u,
                headers={
                    "User-Agent": UA,
                    "Accept": "image/jpeg,image/png,image/webp,image/*;q=0.8",
                },
            )
            with urllib.request.urlopen(req, timeout=25) as resp:
                raw = resp.read(MAX_PHOTO_BYTES + 1)
            if len(raw) > MAX_PHOTO_BYTES:
                print(f"   ⚠ 기록 사진 크기 상한(15MB) 초과로 건너뜀 ({ev['slug']} ← {u[:72]})")
                continue
            info = parse_image_info(raw)
            if not info:
                continue
            mime, w, h = info
            ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}[mime]
            key = hashlib.sha256(u.encode("utf-8")).hexdigest()[:24]
            cached = PHOTO_CACHE_DIR / f"{key}{ext}"
            cached.write_bytes(raw)
            return {
                "meta": photo,
                "mime": mime,
                "width": w,
                "height": h,
                "data_uri": f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}",
                "cache_path": str(cached),
            }
        except Exception as exc:
            print(f"   ⚠ 기록 사진 다운로드 실패 ({ev['slug']} ← {u[:72]}): {exc}")
            continue

    print(f"   ℹ 검증 사진 로드 불가 — 2장 세트로 자동 폴백합니다: {ev['slug']}")
    return None


def fit_aspect_box(nat_w: int, nat_h: int, max_w: int, max_h: int) -> tuple[int, int]:
    """Scale (nat_w, nat_h) cleanly into (max_w, max_h) preserving exact aspect ratio without cropping."""
    scale = min(max_w / max(1, nat_w), max_h / max(1, nat_h))
    return max(1, round(nat_w * scale)), max(1, round(nat_h * scale))


# ---------------------------------------------------------------------------
# Shared HTML / CSS Primitives (docs/DESIGN.md + shared/theme-tokens.json)
# ---------------------------------------------------------------------------
def build_font_faces_css() -> str:
    rules: list[str] = []
    # Prefer bundled or cached OFL Pretendard (sleek modern Korean sans) + Noto Serif KR
    pretendard_weights = [
        ("Pretendard-Light.woff2", 300),
        ("Pretendard-Regular.woff2", 400),
        ("Pretendard-Medium.woff2", 500),
        ("Pretendard-SemiBold.woff2", 600),
        ("Pretendard-Bold.woff2", 700),
        ("Pretendard-Bold.woff2", 800),
    ]
    for base in (FONTS_DIR, FONT_CACHE_DIR):
        for fname, weight in pretendard_weights:
            fp = base / fname
            if fp.is_file():
                rules.append(
                    f"@font-face {{ font-family: 'Pretendard'; src: url('{fp.as_uri()}') format('woff2'); font-weight: {weight}; font-display: block; }}"
                )
        if rules:
            break

    for base in (FONTS_DIR, FONT_CACHE_DIR):
        sans_vf = base / "NotoSansKR-VF.ttf"
        if sans_vf.is_file():
            rules.append(
                f"@font-face {{ font-family: 'Noto Sans KR'; src: url('{sans_vf.as_uri()}') format('truetype'); font-weight: 100 900; font-display: block; }}"
            )
            break

    for base in (FONTS_DIR, FONT_CACHE_DIR):
        serif_vf = base / "NotoSerifKR-VF.ttf"
        if serif_vf.is_file():
            rules.append(
                f"@font-face {{ font-family: 'Noto Serif KR'; src: url('{serif_vf.as_uri()}') format('truetype'); font-weight: 100 900; font-display: block; }}"
            )
            break
    return "\n".join(rules)


def resolve_visual_theme(ev: dict, tokens: dict) -> dict:
    sensitive = bool(ev.get("sensitive", False))
    tone_key = ev.get("card_tone") or "cloud-cold"
    tone = tokens["cardTones"].get(tone_key, tokens["cardTones"]["cloud-cold"])
    if sensitive:
        g = MEMORIAL_GLASS_THEME
        grad_colors = g["gradient"]
    else:
        g = GLASS_THEMES.get(tone_key, GLASS_THEMES["cloud-cold"])
        grad_colors = tone["gradient"]

    tod = ev.get("time_of_day")
    if sensitive:
        tod_glow = "radial-gradient(ellipse 82% 46% at 50% 10%, rgba(190,204,220,0.08), transparent 68%)"
    elif tod == "dawn":
        tod_glow = "radial-gradient(ellipse 85% 48% at 78% 18%, rgba(251,191,148,0.28), transparent 64%), radial-gradient(ellipse 60% 40% at 22% 8%, rgba(125,168,230,0.18), transparent 62%)"
    elif tod == "dusk":
        tod_glow = "radial-gradient(ellipse 90% 50% at 74% 22%, rgba(244,142,102,0.32), transparent 64%), radial-gradient(ellipse 70% 42% at 24% 12%, rgba(92,82,160,0.22), transparent 64%)"
    elif tod == "night":
        tod_glow = "radial-gradient(ellipse 52% 36% at 78% 14%, rgba(210,224,255,0.18), transparent 60%), radial-gradient(ellipse 80% 50% at 25% 80%, rgba(15,23,42,0.45), transparent 70%)"
    elif tod == "morning":
        tod_glow = "radial-gradient(ellipse 76% 46% at 78% 14%, rgba(255,235,190,0.24), transparent 62%)"
    else:
        tod_glow = "radial-gradient(ellipse 74% 44% at 76% 16%, rgba(255,255,255,0.13), transparent 60%)"

    sky_bg = (
        f"{tod_glow}, "
        f"linear-gradient(168deg, {grad_colors[0]} 0%, {grad_colors[1]} 50%, {grad_colors[2]} 100%)"
    )

    seed = zlib.crc32(str(ev["id"]).encode("utf-8")) & 0xFFFF
    return {
        "sensitive": sensitive,
        "text": g["text"],
        "accent": g["accent"],
        "panel_tint_rgb": g["panel_tint_rgb"],
        "panel_dark_a": g["panel_dark_a"],
        "story_dark_a": g["story_dark_a"],
        "vignette": g["vignette"],
        "scrim_rgb": g["scrim_rgb"],
        "sky_bg": sky_bg,
        "seed": seed,
    }


def brand_mark_svg(accent: str) -> str:
    """Horizon-sun brand mark matching docs/DESIGN.md §8."""
    return (
        f'<svg width="38" height="32" viewBox="0 0 38 32" fill="none" xmlns="http://www.w3.org/2000/svg">'
        f'<path d="M5 20 A14 14 0 0 1 33 20 Z" fill="{accent}" fill-opacity="0.92"/>'
        f'<line x1="1" y1="21.5" x2="37" y2="21.5" stroke="{accent}" stroke-width="2.4" stroke-linecap="round"/>'
        f'<line x1="9" y1="28" x2="29" y2="28" stroke="{accent}" stroke-opacity="0.55" stroke-width="1.8" stroke-linecap="round"/>'
        f"</svg>"
    )


def location_pin_svg(accent: str) -> str:
    return (
        f'<svg width="20" height="24" viewBox="0 0 20 24" fill="none" xmlns="http://www.w3.org/2000/svg">'
        f'<path d="M10 1C5.03 1 1 5.03 1 10C1 16.25 10 23 10 23C10 23 19 16.25 19 10C19 5.03 14.97 1 10 1Z" fill="{accent}"/>'
        f'<circle cx="10" cy="10" r="3.4" fill="#0B111A" fill-opacity="0.88"/>'
        f"</svg>"
    )


def grain_svg_data_uri(seed: int) -> str:
    svg = (
        f"<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'>"
        f"<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' seed='{seed}' stitchTiles='stitch'/></filter>"
        f"<rect width='220' height='220' filter='url(%23n)' opacity='0.055'/></svg>"
    )
    return f"data:image/svg+xml;utf8,{urllib.parse.quote(svg)}"


def page_dots_html(active_idx: int, total: int, accent: str) -> str:
    dots = []
    for idx in range(total):
        if idx == active_idx:
            dots.append(f'<span class="dot-ind active" style="background:{accent};"></span>')
        else:
            dots.append('<span class="dot-ind"></span>')
    return "".join(dots)


def base_styles(vt: dict, width: int, height: int, blurred: bool = False) -> str:
    font_faces = build_font_faces_css()
    grain_uri = grain_svg_data_uri(vt["seed"])
    scrim_rgb = vt["scrim_rgb"]
    bg_filter = "filter: blur(22px) brightness(0.42) saturate(0.88); transform: scale(1.08);" if blurred else ""
    vignette_a = 0.44 if blurred else vt["vignette"]
    scrim_css = (
        f"radial-gradient(ellipse 100% 78% at 50% 46%, rgba({scrim_rgb},0.16) 0%, rgba({scrim_rgb},{vignette_a:.2f}) 100%), "
        f"linear-gradient(180deg, rgba({scrim_rgb},0.34) 0%, rgba({scrim_rgb},0.20) 32%, rgba({scrim_rgb},0.68) 100%)"
        if blurred
        else f"radial-gradient(ellipse 84% 48% at 24% 22%, rgba({scrim_rgb},0.36), transparent 68%), "
        f"radial-gradient(ellipse 96% 84% at 50% 50%, transparent 44%, rgba({scrim_rgb},{vignette_a:.2f}) 100%), "
        f"linear-gradient(180deg, rgba({scrim_rgb},0.22) 0%, rgba({scrim_rgb},0.14) 36%, rgba({scrim_rgb},0.72) 78%, rgba({scrim_rgb},0.88) 100%)"
    )

    return f"""
  {font_faces}
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: {width}px; height: {height}px; overflow: hidden;
    background: #070b12; color: {vt['text']};
    font-family: "Pretendard", "Noto Sans KR", "Noto Sans CJK KR", "WenQuanYi Zen Hei", sans-serif;
    -webkit-font-smoothing: antialiased;
    letter-spacing: -0.012em;
    word-break: keep-all;
    overflow-wrap: anywhere;
  }}
  .font-serif {{
    font-family: "Noto Serif KR", "Noto Serif CJK KR", "WenQuanYi Zen Hei", Georgia, serif;
  }}
  .sky-layer {{
    position: absolute; inset: 0;
    background: {vt['sky_bg']};
    {bg_filter}
  }}
  .scrim-layer {{
    position: absolute; inset: 0;
    background: {scrim_css};
    pointer-events: none;
  }}
  .grain-layer {{
    position: absolute; inset: 0;
    background-image: url("{grain_uri}");
    background-repeat: repeat;
    mix-blend-mode: overlay;
    opacity: 0.72;
    pointer-events: none;
  }}
  .canvas {{
    position: relative; z-index: 2;
    width: 100%; height: 100%;
    padding: 58px 72px 52px 72px;
    display: flex; flex-direction: column; justify-content: space-between;
  }}
  .topbar {{
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    min-height: 52px;
  }}
  .top-pills {{
    display: flex; align-items: center; gap: 10px; flex-wrap: nowrap; min-width: 0;
  }}
  .pill {{
    display: inline-flex; align-items: center; gap: 9px;
    height: 46px; padding: 0 20px; border-radius: 999px;
    background: rgba(8, 13, 22, 0.52);
    border: 1.3px solid rgba(255, 255, 255, 0.24);
    font-size: 21px; font-weight: 600; color: rgba(255, 255, 255, 0.96);
    white-space: nowrap;
  }}
  .pill-sub {{
    height: 42px; padding: 0 18px;
    background: rgba(8, 13, 22, 0.36);
    border: 1.2px solid rgba(255, 255, 255, 0.18);
    font-size: 19px; font-weight: 500; color: rgba(255, 255, 255, 0.86);
  }}
  .pill-memorial {{
    height: 42px; padding: 0 16px;
    background: rgba(203, 213, 225, 0.14);
    border: 1.2px solid rgba(203, 213, 225, 0.42);
    font-size: 18px; font-weight: 600; color: #e2e8f0;
  }}
  .region-dot {{ width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }}
  .slide-counter {{
    font-size: 22px; font-weight: 500; color: rgba(255, 255, 255, 0.56);
    white-space: nowrap; flex-shrink: 0; letter-spacing: 0.04em;
  }}
  .slide-counter strong {{
    font-size: 28px; font-weight: 800; color: rgba(255, 255, 255, 0.96);
  }}
  .grade-badge {{
    display: inline-flex; align-items: center; gap: 8px;
    height: 42px; padding: 0 18px; border-radius: 999px;
    font-size: 19px; font-weight: 700; white-space: nowrap; flex-shrink: 0;
    letter-spacing: 0.01em;
  }}
  .cue-row {{
    display: flex; align-items: center; justify-content: space-between;
    padding: 4px 2px;
  }}
  .dots {{ display: flex; align-items: center; gap: 9px; }}
  .dot-ind {{
    width: 10px; height: 10px; border-radius: 50%;
    background: rgba(255, 255, 255, 0.34);
  }}
  .dot-ind.active {{ width: 12px; height: 12px; }}
  .swipe-cue {{
    font-size: 20px; font-weight: 600; color: rgba(255, 255, 255, 0.92);
    letter-spacing: 0.02em; text-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
  }}
  .footer {{
    display: flex; align-items: center; justify-content: space-between; gap: 20px;
    padding-top: 18px; border-top: 1px solid rgba(255, 255, 255, 0.17);
    min-height: 76px;
  }}
  .brand-wrap {{ display: flex; align-items: center; gap: 12px; flex-shrink: 0; }}
  .brand-name {{ font-size: 24px; font-weight: 800; color: rgba(255, 255, 255, 0.96); letter-spacing: -0.01em; }}
  .footer-right {{ text-align: right; min-width: 0; flex: 1; }}
  .footer-line1 {{
    font-size: 17px; font-weight: 600; color: rgba(255, 255, 255, 0.88);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }}
  .footer-line2 {{
    font-size: 15px; font-weight: 400; color: rgba(255, 255, 255, 0.66);
    margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }}
"""


def build_top_date_label(ev: dict) -> str:
    disp = str(ev.get("display_date") or "").strip()
    if len(disp) <= 26:
        return disp
    # Long lunar display_date → compact pill while preserving calendar honesty
    mmdd = ev.get("mmdd", "")
    m, d = int(mmdd[:2]), int(mmdd[3:])
    cal = ev.get("calendar_type")
    if cal == "lunar":
        return f"양력 {ev['solar_year']}.{m:02d}.{d:02d} (음력 환산)"
    if cal == "julian":
        return f"양력 {ev['solar_year']}.{m:02d}.{d:02d} (율리우스력)"
    return disp[:25] + "…"


# ---------------------------------------------------------------------------
# Slide 01: Weather Cover (also supports compact 1200×630 OG mode)
# ---------------------------------------------------------------------------
def render_slide1_html(
    ev: dict,
    tokens: dict,
    width: int = 1080,
    height: int = 1350,
    total_slides: int = 2,
    compact_og: bool = False,
) -> str:
    w = ev["weather"]
    vt = resolve_visual_theme(ev, tokens)
    grade_tk = tokens["grades"][w["grade"]]
    is_doc = is_documentary_weather(w)
    sensitive = vt["sensitive"]
    era_label = ERA_LABELS.get(ev["era"], ev["era"])
    grade_badge = format_grade_badge(w)
    region_dot = (
        "#cbd5e1"
        if sensitive
        else (tokens["palette"]["accent"]["korea"] if ev["region"] == "kr" else tokens["palette"]["accent"]["world"])
    )

    date_pill_text = build_top_date_label(ev)
    time_tag = ev.get("local_time_label") or TIME_OF_DAY_LABELS.get(ev.get("time_of_day") or "", "")

    if is_doc:
        seal_raw = str(w.get("hanja_seal") or "").strip()
        seal_html = (
            f'<div class="seal-box" aria-label="{esc(seal_raw)}">'
            f'<div class="seal-inner font-serif">{esc(seal_raw)}</div></div>'
            if seal_raw
            else ""
        )
        raw_full = str(w.get("raw_text") or "").strip()
        raw_display = raw_full if len(raw_full) <= 84 else raw_full[:83].rstrip("，。、 ") + "…"
        raw_short = raw_full if len(raw_full) <= 18 else raw_full[:17].rstrip("，。、 ") + "…"
        kicker_text = "승정원일기 당일 원문" if w["grade"] == "S" else "사료 원문 기록"
        if time_tag:
            kicker_text = f"{kicker_text} · {time_tag}"
        hero_html = f"""
        <div class="doc-hero">
          <div class="doc-left">
            <div class="kicker"><span class="k-dot"></span>{esc(kicker_text)}</div>
            <div class="doc-label font-serif">{esc(w['label'])}</div>
            <div class="hero-pills">
              <span class="cond-pill"><span class="k-dot"></span>기온 미측정 · 사료 원문</span>
              <span class="grade-badge" style="color:{grade_tk['color']};background:{grade_tk['bg']};border:1.4px solid {grade_tk['border']};">✓ {esc(grade_badge)}</span>
            </div>
            {f'<div class="doc-raw font-serif">「{esc(raw_display)}」</div>' if raw_display and not compact_og else ''}
          </div>
          {seal_html}
        </div>
        """
        src_short = str(w.get("source_name") or "역사 사료")
        if len(src_short) > 18:
            src_short = src_short[:17].rstrip(" (·-") + "…"
        metrics_html = f"""
        <div class="metrics">
          <div class="metric">
            <div class="m-head"><span class="m-k">기록 유형</span><span class="m-no">01</span></div>
            <div class="m-v">{'직접 관측 사료' if w['grade'] == 'S' else '정성 기상 사료'}</div>
            <div class="m-sub">기온·강수 추정 없음</div>
          </div>
          <div class="metric">
            <div class="m-head"><span class="m-k">사료 원문</span><span class="m-no">02</span></div>
            <div class="m-v font-serif">{esc(raw_short or w['label'])}</div>
            <div class="m-sub">원기록 인용</div>
          </div>
          <div class="metric">
            <div class="m-head"><span class="m-k">출처 서책</span><span class="m-no">03</span></div>
            <div class="m-v">{esc(src_short)}</div>
            <div class="m-sub">계측 이전 기록</div>
          </div>
        </div>
        """
    else:
        temp_big = format_temp_display(w)
        temp_cls = "temp-big temp-range" if "~" in temp_big else "temp-big"
        kicker_base = (
            "당일 일평균 기온"
            if (w.get("temp_c") is not None and w.get("temp_min_c") is None)
            else ("당일 기온" if w.get("temp_c") is not None else "당일 최저 · 최고 기온")
        )
        kicker_text = f"{kicker_base} · {time_tag}" if time_tag else kicker_base
        wmo_note = f" · WMO {w['wmo_code']}" if w.get("wmo_code") is not None else ""

        if w.get("temp_min_c") is not None and w.get("temp_max_c") is not None:
            temp_val = f"{fmt_minus(float(w['temp_min_c']))}° / {fmt_minus(float(w['temp_max_c']))}°C"
            temp_sub = f"일평균 {fmt_minus(float(w['temp_c']))}°C" if w.get("temp_c") is not None else "최저 / 최고"
        elif w.get("temp_c") is not None:
            temp_val = f"{fmt_minus(float(w['temp_c']))}°C"
            temp_sub = "일평균 기온"
        else:
            temp_val = format_temp_short(w)
            temp_sub = "당일 기록"

        if w.get("precip_mm") is not None:
            precip_val = f"{float(w['precip_mm']):.1f} mm"
            precip_sub = "당일 누적 강수"
        else:
            precip_val = "기록 없음"
            precip_sub = "강수 미제공"

        if w.get("wind_kmh_max") is not None:
            wkmh = float(w["wind_kmh_max"])
            wind_val = f"{wkmh:.1f} km/h"
            wind_sub = f"약 {wkmh / 3.6:.1f} m/s"
        else:
            wind_val = "기록 없음"
            dist = w.get("station_distance_km")
            wind_sub = f"격자 거리 {dist:.1f}km" if isinstance(dist, (int, float)) else "풍속 미제공"

        hero_html = f"""
        <div class="num-hero">
          <div class="kicker"><span class="k-dot"></span>{esc(kicker_text)}</div>
          <div class="{temp_cls}">{esc(temp_big)}</div>
          <div class="hero-pills">
            <span class="cond-pill"><span class="k-dot"></span><strong>{esc(w['label'])}</strong>{f'<span class="cond-wmo">{esc(wmo_note)}</span>' if wmo_note else ''}</span>
            <span class="grade-badge" style="color:{grade_tk['color']};background:{grade_tk['bg']};border:1.4px solid {grade_tk['border']};">✓ {esc(grade_badge)}</span>
          </div>
        </div>
        """
        metrics_html = f"""
        <div class="metrics">
          <div class="metric">
            <div class="m-head"><span class="m-k">기온 (최저/최고)</span><span class="m-no">01</span></div>
            <div class="m-v">{esc(temp_val)}</div>
            <div class="m-sub">{esc(temp_sub)}</div>
          </div>
          <div class="metric">
            <div class="m-head"><span class="m-k">강수량</span><span class="m-no">02</span></div>
            <div class="m-v">{esc(precip_val)}</div>
            <div class="m-sub">{esc(precip_sub)}</div>
          </div>
          <div class="metric">
            <div class="m-head"><span class="m-k">최대 풍속</span><span class="m-no">03</span></div>
            <div class="m-v">{esc(wind_val)}</div>
            <div class="m-sub">{esc(wind_sub)}</div>
          </div>
        </div>
        """

    uncertainty_html = ""
    if not compact_og and (
        w["grade"] == "B"
        or (w["grade"] in ("A", "B") and w.get("condition_code") in LOCALIZED_CONDITIONS)
    ):
        unc_text = w.get("uncertainty") or "격자 평균값 — 국지 기상과 차이가 있을 수 있음"
        uncertainty_html = f'<div class="unc-note">± {esc(unc_text)}</div>'

    if sensitive:
        swipe_text = "→  다음 장에서 기록 사진 보기" if total_slides == 3 else "→  다음 장에서 사건 기록 보기"
    else:
        swipe_text = "→  스와이프해서 기록 사진 보기" if total_slides == 3 else "→  스와이프해서 사건 해설 보기"

    title_font_cls = "title font-serif" if is_doc else "title"
    glass_bg = (
        f"linear-gradient(rgba({vt['panel_tint_rgb']}, 0.06), rgba({vt['panel_tint_rgb']}, 0.06)), "
        f"rgba(4, 10, 20, {vt['panel_dark_a']:.3f})"
    )

    # Compact OG overrides for 1200x630
    og_css = ""
    if compact_og:
        og_css = """
        .canvas { padding: 44px 60px 38px 60px; }
        .temp-big { font-size: 92px; }
        .temp-big.temp-range { font-size: 68px; }
        .doc-label { font-size: 52px; }
        .seal-box { width: 130px; height: 130px; }
        .seal-inner { font-size: 74px; }
        .title { font-size: 42px; }
        .oneliner { font-size: 21px; }
        .divider { margin: 16px 0; }
        """

    return f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<style>
  {base_styles(vt, width, height, blurred=False)}
  .kicker {{
    display: inline-flex; align-items: center; gap: 10px;
    font-size: 22px; font-weight: 600; color: {vt['accent']};
    letter-spacing: 0.08em; margin-bottom: 14px;
  }}
  .k-dot {{
    width: 10px; height: 10px; border-radius: 50%; background: {vt['accent']}; flex-shrink: 0;
  }}
  .center {{
    display: flex; flex-direction: column; justify-content: center;
    flex: 1; padding: 18px 0 12px 0;
  }}
  .num-hero {{ display: flex; flex-direction: column; }}
  .temp-big {{
    font-size: 148px; font-weight: 300; line-height: 1.0; letter-spacing: -0.045em;
    font-variant-numeric: tabular-nums;
    color: {vt['text']}; text-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
  }}
  .temp-big.temp-range {{ font-size: 100px; font-weight: 300; letter-spacing: -0.035em; }}
  .hero-pills {{
    display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
    margin-top: 22px;
  }}
  .cond-pill {{
    display: inline-flex; align-items: center; gap: 10px;
    height: 46px; padding: 0 22px; border-radius: 999px;
    background: rgba(10, 16, 26, 0.54);
    border: 1.4px solid rgba(255, 255, 255, 0.28);
    font-size: 23px; font-weight: 700; color: rgba(255, 255, 255, 0.98);
  }}
  .cond-wmo {{ font-size: 18px; font-weight: 500; color: rgba(255, 255, 255, 0.72); }}
  .doc-hero {{
    display: flex; align-items: flex-start; justify-content: space-between; gap: 28px;
  }}
  .doc-left {{ flex: 1; min-width: 0; }}
  .doc-label {{
    font-size: 86px; font-weight: 900; line-height: 1.08;
    color: {vt['text']}; text-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
  }}
  .doc-raw {{
    margin-top: 20px; padding: 16px 20px; border-radius: 18px;
    background: rgba(18, 13, 10, 0.56); border: 1px solid rgba(240, 181, 141, 0.34);
    font-size: 23px; line-height: 1.5; color: #F7EFE2;
  }}
  .seal-box {{
    width: 196px; height: 196px; border-radius: 26px; flex-shrink: 0;
    background: #C53A2A; padding: 12px; transform: rotate(-2.4deg);
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.48), 0 0 28px rgba(197, 58, 42, 0.28);
    margin-top: 12px;
  }}
  .seal-inner {{
    width: 100%; height: 100%; border-radius: 16px;
    border: 3.5px solid rgba(250, 236, 218, 0.84);
    display: flex; align-items: center; justify-content: center;
    font-size: 112px; font-weight: 900; color: #FBF0E2; line-height: 1;
  }}
  .divider {{
    position: relative; height: 1px; width: 100%;
    background: rgba(255, 255, 255, 0.22); margin: 34px 0 28px 0;
  }}
  .divider::before {{
    content: ""; position: absolute; left: 0; top: -1px;
    width: 64px; height: 3px; border-radius: 99px; background: {vt['accent']};
  }}
  .place-row {{
    display: flex; align-items: center; gap: 10px;
    font-size: 27px; font-weight: 700; color: {vt['accent']};
    text-shadow: 0 3px 12px rgba(0, 0, 0, 0.52);
  }}
  .title {{
    margin-top: 14px; font-size: 50px; font-weight: 700; line-height: 1.28;
    letter-spacing: -0.025em; color: {vt['text']};
    text-shadow: 0 5px 18px rgba(0, 0, 0, 0.52);
  }}
  .oneliner {{
    margin-top: 18px; font-size: 27px; font-weight: 400; line-height: 1.54;
    color: rgba(255, 255, 255, 0.92);
    text-shadow: 0 3px 12px rgba(0, 0, 0, 0.52);
  }}
  .bottom-stack {{ display: flex; flex-direction: column; gap: 16px; }}
  .metrics {{
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px;
  }}
  .metric {{
    min-width: 0; overflow: hidden;
    height: 158px; padding: 20px 22px; border-radius: 24px;
    background: {glass_bg};
    border: 1.3px solid rgba(255, 255, 255, 0.20);
    backdrop-filter: blur(12px);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.22);
    display: flex; flex-direction: column; justify-content: space-between;
  }}
  .m-head {{ display: flex; align-items: center; justify-content: space-between; }}
  .m-k {{ font-size: 17px; font-weight: 600; color: rgba(255, 255, 255, 0.68); letter-spacing: 0.03em; }}
  .m-no {{ font-size: 14px; font-weight: 800; color: rgba(255, 255, 255, 0.34); }}
  .m-v {{
    font-size: 30px; font-weight: 700; color: #FFFFFF; line-height: 1.15;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }}
  .m-sub {{
    font-size: 17px; font-weight: 400; color: rgba(255, 255, 255, 0.68);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }}
  .unc-note {{
    font-size: 16px; color: rgba(254, 243, 199, 0.88);
    background: rgba(15, 23, 42, 0.56); border: 1px solid rgba(251, 191, 36, 0.30);
    border-radius: 14px; padding: 9px 16px;
  }}
  {og_css}
</style>
</head>
<body>
  <div class="sky-layer"></div>
  <div class="scrim-layer"></div>
  <div class="grain-layer"></div>
  <div class="canvas">
    <div class="topbar">
      <div class="top-pills">
        <span class="pill"><span class="region-dot" style="background:{region_dot};"></span>{esc(date_pill_text)}</span>
        <span class="pill pill-sub">{esc(era_label)}</span>
        {'<span class="pill pill-memorial">추모 · 기록</span>' if sensitive else ''}
      </div>
      {'' if compact_og else f'<span class="slide-counter"><strong>01</strong> / 0{total_slides}</span>'}
    </div>

    <div class="center">
      {hero_html}
      <div class="divider"></div>
      <div class="place-row">{location_pin_svg(vt['accent'])}<span>{esc(ev['location']['name'])}</span></div>
      <div class="title font-serif" id="title">{esc(ev['title'])}</div>
      <div class="oneliner" id="oneliner">{esc(ev['one_liner'])}</div>
    </div>

    <div class="bottom-stack">
      {'' if compact_og else f'''
      <div class="cue-row">
        <div class="dots">{page_dots_html(0, total_slides, vt['accent'])}</div>
        <div class="swipe-cue">{esc(swipe_text)}</div>
      </div>
      {metrics_html}
      {uncertainty_html}
      '''}
      <div class="footer">
        <div class="brand-wrap">
          {brand_mark_svg(vt['accent'])}
          <span class="brand-name">그날의 하늘</span>
        </div>
        <div class="footer-right">
          <div class="footer-line1">{esc(w['source_name'])}</div>
          <div class="footer-line2">{esc('S등급 사료 직접기록' if w['grade'] == 'S' and is_doc else GRADE_SHORT.get(w['grade'], w['grade']))} · 확인일 {esc(ev['verified_date'])}</div>
        </div>
      </div>
    </div>
  </div>
  <script>
    (() => {{
      const title = document.getElementById('title');
      if (title) {{
        let sz = parseFloat(getComputedStyle(title).fontSize);
        while (title.scrollHeight > sz * 1.26 * 2.35 && sz > 34) {{
          sz -= 2;
          title.style.fontSize = sz + 'px';
        }}
      }}
      const ol = document.getElementById('oneliner');
      if (ol) {{
        let sz = parseFloat(getComputedStyle(ol).fontSize);
        while (ol.scrollHeight > sz * 1.54 * 3.35 && sz > 20) {{
          sz -= 1;
          ol.style.fontSize = sz + 'px';
        }}
      }}
      document.querySelectorAll('.m-v').forEach((el) => {{
        let sz = parseFloat(getComputedStyle(el).fontSize);
        while (el.scrollWidth > el.clientWidth + 1 && sz > 21) {{
          sz -= 1;
          el.style.fontSize = sz + 'px';
        }}
      }});
    }})();
  </script>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Slide 02: Archival Photograph Standalone (02/03 — ONLY when verified!)
# ---------------------------------------------------------------------------
def render_slide2_photo_html(
    ev: dict,
    photo_payload: dict,
    tokens: dict,
    width: int = 1080,
    height: int = 1350,
) -> str:
    vt = resolve_visual_theme(ev, tokens)
    sensitive = vt["sensitive"]
    w = ev["weather"]
    photo = photo_payload["meta"]
    is_doc = is_documentary_weather(w)
    era_label = ERA_LABELS.get(ev["era"], ev["era"])
    region_dot = (
        "#cbd5e1"
        if sensitive
        else (tokens["palette"]["accent"]["korea"] if ev["region"] == "kr" else tokens["palette"]["accent"]["world"])
    )
    date_pill_text = build_top_date_label(ev)

    # Preserve exact original aspect ratio with ZERO cropping and ZERO color/tone adjustment
    disp_w, disp_h = fit_aspect_box(photo_payload["width"], photo_payload["height"], 904, 650)

    gallery_bg = (
        f"linear-gradient(rgba({vt['panel_tint_rgb']}, 0.065), rgba({vt['panel_tint_rgb']}, 0.065)), "
        f"rgba(4, 10, 20, {vt['story_dark_a']:.3f})"
    )

    credit_clean = re.sub(r"\s+", " ", str(photo.get("credit") or "Wikimedia Commons")).strip()
    if len(credit_clean) > 84:
        credit_clean = credit_clean[:83].rstrip(" .,;/") + "…"
    license_clean = str(photo.get("license") or "Public Domain").strip()
    date_label = str(photo.get("dateLabel") or ev["display_date"]).strip()
    caption_ko = str(photo.get("captionKo") or ev["title"]).strip()
    page_short = shorten_url(str(photo.get("pageUrl") or ""), 54)

    first_src = (ev.get("editorial", {}).get("sources") or [{}])[0]
    ev_src_title = str(first_src.get("title") or "역사 사료")
    swipe_text = "→  다음 장에서 사건 해설 보기" if sensitive else "→  스와이프해서 해설 보기"
    kicker_text = "그날의 기록 · 추모 아카이브" if sensitive else "그날의 기록 · ARCHIVAL PHOTO"

    return f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<style>
  {base_styles(vt, width, height, blurred=True)}
  .header-block {{ margin-top: 14px; }}
  .kicker-row {{
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
  }}
  .kicker {{
    display: inline-flex; align-items: center; gap: 10px;
    font-size: 21px; font-weight: 600; color: {vt['accent']};
    letter-spacing: 0.08em;
  }}
  .k-dot {{
    width: 10px; height: 10px; border-radius: 50%; background: {vt['accent']}; flex-shrink: 0;
  }}
  .place-inline {{
    display: inline-flex; align-items: center; gap: 8px;
    font-size: 23px; font-weight: 700; color: {vt['accent']};
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }}
  .photo-title {{
    margin-top: 14px; font-size: 46px; font-weight: 800; line-height: 1.24;
    letter-spacing: -0.02em; color: {vt['text']};
    text-shadow: 0 5px 18px rgba(0, 0, 0, 0.55);
  }}
  .gallery-stage {{
    flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 16px 0 8px 0;
  }}
  .gallery-frame {{
    padding: 16px; border-radius: 30px;
    background: {gallery_bg};
    border: 1.4px solid rgba(255, 255, 255, 0.22);
    backdrop-filter: blur(14px);
    box-shadow: 0 18px 46px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.24);
    display: inline-flex; align-items: center; justify-content: center;
  }}
  .photo-wrap {{
    border-radius: 18px; overflow: hidden;
    border: 1.4px solid rgba(255, 255, 255, 0.20);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.42);
    background: #06090f;
    line-height: 0;
  }}
  .photo-wrap img {{
    display: block;
    width: {disp_w}px;
    height: {disp_h}px;
    object-fit: contain;
    /* 무크롭 · 무보정 (no filter, no tint, exact original pixels) */
    filter: none;
  }}
  .meta-block {{
    width: 100%; margin-top: 22px; padding: 16px 22px; border-radius: 20px;
    background: rgba(6, 10, 18, 0.62); border: 1px solid rgba(255, 255, 255, 0.14);
  }}
  .caption-line {{
    display: flex; align-items: flex-start; gap: 10px;
    font-size: 21px; line-height: 1.46; color: rgba(255, 255, 255, 0.94);
  }}
  .cap-dot {{
    width: 8px; height: 8px; border-radius: 50%; background: {vt['accent']};
    margin-top: 11px; flex-shrink: 0;
  }}
  .cap-date {{ font-weight: 700; color: {vt['accent']}; }}
  .cap-sep {{ color: rgba(255, 255, 255, 0.45); margin: 0 6px; }}
  .credit-line {{
    margin-top: 10px; padding-left: 18px;
    font-size: 16px; font-weight: 500; line-height: 1.42;
    color: rgba(226, 232, 240, 0.74);
  }}
  .license-pill {{
    display: inline-block; margin-left: 8px; padding: 2px 10px; border-radius: 999px;
    font-size: 14px; font-weight: 700; color: {vt['accent']};
    background: rgba(255, 255, 255, 0.09); border: 1px solid rgba(255, 255, 255, 0.22);
    vertical-align: middle;
  }}
  .bottom-block {{ display: flex; flex-direction: column; gap: 14px; }}
</style>
</head>
<body>
  <div class="sky-layer"></div>
  <div class="scrim-layer"></div>
  <div class="grain-layer"></div>
  <div class="canvas">
    <div>
      <div class="topbar">
        <div class="top-pills">
          <span class="pill"><span class="region-dot" style="background:{region_dot};"></span>{esc(date_pill_text)}</span>
          <span class="pill pill-sub">{esc(era_label)}</span>
          {'<span class="pill pill-memorial">추모 · 기록</span>' if sensitive else ''}
        </div>
        <span class="slide-counter"><strong>02</strong> / 03</span>
      </div>

      <div class="header-block">
        <div class="kicker-row">
          <span class="kicker"><span class="k-dot"></span>{esc(kicker_text)}</span>
          <span class="place-inline">{location_pin_svg(vt['accent'])}<span>{esc(ev['location']['name'])}</span></span>
        </div>
        <div class="photo-title {'font-serif' if is_doc else ''}" id="ptitle">{esc(ev['title'])}</div>
      </div>
    </div>

    <div class="gallery-stage">
      <div class="gallery-frame">
        <div class="photo-wrap">
          <img src="{photo_payload['data_uri']}" alt="{esc(caption_ko)}" />
        </div>
      </div>

      <div class="meta-block">
        <div class="caption-line">
          <span class="cap-dot"></span>
          <div>
            <span class="cap-date">{esc(date_label)}</span><span class="cap-sep">·</span><span>{esc(caption_ko)}</span>
          </div>
        </div>
        <div class="credit-line">
          출처: {esc(credit_clean)}
          <span class="license-pill">{esc(license_clean)}</span>
          {f' · {esc(page_short)}' if page_short else ''}
        </div>
      </div>
    </div>

    <div class="bottom-block">
      <div class="cue-row">
        <div class="dots">{page_dots_html(1, 3, vt['accent'])}</div>
        <div class="swipe-cue">{esc(swipe_text)}</div>
      </div>
      <div class="footer">
        <div class="brand-wrap">
          {brand_mark_svg(vt['accent'])}
          <span class="brand-name">그날의 하늘</span>
        </div>
        <div class="footer-right">
          <div class="footer-line1">사건 출처 · {esc(ev_src_title)}</div>
          <div class="footer-line2">원본 비율 유지 · 무크롭 · 무보정 기록 사진</div>
        </div>
      </div>
    </div>
  </div>
  <script>
    (() => {{
      const t = document.getElementById('ptitle');
      if (t) {{
        let sz = parseFloat(getComputedStyle(t).fontSize);
        while (t.scrollHeight > sz * 1.24 * 2.35 && sz > 32) {{
          sz -= 2;
          t.style.fontSize = sz + 'px';
        }}
      }}
    }})();
  </script>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Slide 03 (or 02 in 2-slide fallback): Story & Sources
# ---------------------------------------------------------------------------
def render_story_slide_html(
    ev: dict,
    tokens: dict,
    slide_num: int = 3,
    total_slides: int = 3,
    width: int = 1080,
    height: int = 1350,
) -> str:
    w = ev["weather"]
    vt = resolve_visual_theme(ev, tokens)
    grade_tk = tokens["grades"][w["grade"]]
    is_doc = is_documentary_weather(w)
    sensitive = vt["sensitive"]
    era_label = ERA_LABELS.get(ev["era"], ev["era"])
    grade_badge = format_grade_badge(w)
    region_dot = (
        "#cbd5e1"
        if sensitive
        else (tokens["palette"]["accent"]["korea"] if ev["region"] == "kr" else tokens["palette"]["accent"]["world"])
    )
    date_pill_text = build_top_date_label(ev)

    if is_doc:
        raw_excerpt = str(w.get("raw_text") or "").strip()
        if len(raw_excerpt) > 36:
            raw_excerpt = raw_excerpt[:35].rstrip("，。、 ") + "…"
        ribbon_summary = f"{w['label']} · 「{raw_excerpt}」" if raw_excerpt else f"{w['label']} · 사료 원문 기록"
    else:
        parts = [w["label"]]
        t_str = format_temp_short(w)
        if t_str and t_str != "기록 없음":
            parts.append(t_str)
        if w.get("precip_mm") is not None:
            parts.append(f"강수 {float(w['precip_mm']):.1f}mm")
        if w.get("wind_kmh_max") is not None:
            parts.append(f"풍속 {float(w['wind_kmh_max']):.1f}km/h")
        ribbon_summary = " · ".join(parts)

    why_sky = str(ev.get("whyThisDaySky") or "").strip()
    why_html = ""
    if why_sky:
        why_heading = "그날의 하늘을 기억하며" if sensitive else "왜 이날의 하늘인가 · WHY THIS DAY'S SKY"
        why_html = f"""
        <div class="why-box">
          <div class="why-k">{esc(why_heading)}</div>
          <div class="why-v font-serif">{esc(why_sky)}</div>
        </div>
        """

    raw_box = ""
    if w.get("raw_text"):
        raw_box = f"""
        <div class="raw-box">
          <div class="raw-k">사료 원문 인용</div>
          <div class="raw-v font-serif">「{esc(w['raw_text'])}」</div>
        </div>
        """

    cal_box = ""
    if ev.get("calendar_note"):
        cal_box = f'<div class="meta-note">달력 환산 · {esc(ev["calendar_note"])}</div>'

    sources = ev.get("editorial", {}).get("sources") or []
    src_items = []
    for src in sources[:2]:
        s_title = str(src.get("title") or "").strip()
        s_url = str(src.get("url") or "").strip()
        if s_title and s_url:
            src_items.append(
                f'<div class="src-item"><strong>사건</strong> · {esc(s_title)} '
                f'<span class="src-url">({esc(shorten_url(s_url, 48))})</span></div>'
            )
        elif s_title:
            src_items.append(f'<div class="src-item"><strong>사건</strong> · {esc(s_title)}</div>')
    src_items.append(f'<div class="src-item"><strong>기상</strong> · {esc(w["source_name"])}</div>')
    sources_html = "\n".join(src_items)

    panel_bg = (
        f"linear-gradient(rgba({vt['panel_tint_rgb']}, 0.063), rgba({vt['panel_tint_rgb']}, 0.063)), "
        f"rgba(4, 10, 20, {max(0.72, vt['story_dark_a'] + 0.14):.3f})"
    )
    sec_heading_cls = "sec-title font-serif" if is_doc else "sec-title"

    return f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<style>
  {base_styles(vt, width, height, blurred=True)}
  .story-head {{ margin-top: 14px; margin-bottom: 18px; }}
  .story-title {{
    font-size: 44px; font-weight: 800; line-height: 1.24; letter-spacing: -0.02em;
    color: {vt['text']}; text-shadow: 0 5px 18px rgba(0, 0, 0, 0.55);
  }}
  .story-place {{
    margin-top: 10px; display: inline-flex; align-items: center; gap: 8px;
    font-size: 22px; font-weight: 700; color: {vt['accent']};
  }}
  .panel {{
    flex: 1; min-height: 0;
    border-radius: 30px; padding: 30px 36px 26px 36px;
    background: {panel_bg};
    border: 1.4px solid rgba(255, 255, 255, 0.21);
    backdrop-filter: blur(14px);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.46), inset 0 1px 0 rgba(255, 255, 255, 0.22);
    display: flex; flex-direction: column; justify-content: space-between;
    overflow: hidden;
  }}
  .panel-body {{
    display: flex; flex-direction: column; gap: 18px;
    min-height: 0;
  }}
  .ribbon {{
    position: relative; border-radius: 20px;
    background: rgba(255, 255, 255, 0.055);
    border: 1.2px solid rgba(255, 255, 255, 0.20);
    padding: 15px 18px 15px 28px;
    display: flex; align-items: center; justify-content: space-between; gap: 14px;
  }}
  .ribbon::before {{
    content: ""; position: absolute; left: 12px; top: 14px; bottom: 14px;
    width: 4px; border-radius: 99px; background: {vt['accent']};
  }}
  .rib-k {{
    font-size: 15px; font-weight: 700; letter-spacing: 0.08em;
    color: {vt['accent']}; text-transform: uppercase;
  }}
  .rib-v {{
    margin-top: 5px; font-size: 21px; font-weight: 700; color: rgba(255, 255, 255, 0.96);
    line-height: 1.32;
  }}
  .why-box {{
    padding: 15px 20px; border-radius: 18px;
    background: rgba(255, 255, 255, 0.055);
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-left: 3.5px solid {vt['accent']};
  }}
  .why-k {{
    font-size: 14px; font-weight: 700; letter-spacing: 0.08em;
    color: {vt['accent']}; margin-bottom: 6px;
  }}
  .why-v {{
    font-size: 21px; font-weight: 500; line-height: 1.48; color: #FFFFFF;
  }}
  .sections {{ display: flex; flex-direction: column; gap: 16px; }}
  .sec {{
    padding-top: 14px; border-top: 1px solid rgba(255, 255, 255, 0.13);
  }}
  .sec:first-child {{ padding-top: 2px; border-top: none; }}
  .sec-head {{
    display: flex; align-items: center; justify-content: space-between; margin-bottom: 7px;
  }}
  .sec-title {{
    display: inline-flex; align-items: center; gap: 10px;
    font-size: 19px; font-weight: 700; color: {vt['accent']}; letter-spacing: 0.03em;
  }}
  .sec-tick {{
    width: 4.5px; height: 17px; border-radius: 2px; background: {vt['accent']}; flex-shrink: 0;
  }}
  .sec-no {{ font-size: 14px; font-weight: 800; color: rgba(255, 255, 255, 0.34); }}
  .sec-v {{
    font-size: 21px; font-weight: 400; line-height: 1.54; color: rgba(241, 245, 249, 0.93);
  }}
  .raw-box {{
    padding: 13px 18px; border-radius: 16px;
    background: rgba(120, 53, 15, 0.28); border: 1px solid rgba(240, 181, 141, 0.36);
  }}
  .raw-k {{ font-size: 14px; font-weight: 700; color: #fcd34d; margin-bottom: 4px; }}
  .raw-v {{ font-size: 19px; line-height: 1.46; color: #F7EFE2; }}
  .meta-note {{
    font-size: 15px; line-height: 1.45; color: #bae6fd;
    padding: 10px 14px; border-radius: 12px;
    background: rgba(12, 74, 110, 0.28); border: 1px solid rgba(125, 211, 252, 0.28);
  }}
  .sources-box {{
    margin-top: 14px; padding-top: 14px; border-top: 1px solid rgba(255, 255, 255, 0.14);
    display: flex; flex-direction: column; gap: 5px;
  }}
  .src-item {{
    font-size: 15px; line-height: 1.4; color: rgba(226, 232, 240, 0.84);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }}
  .src-item strong {{ color: {vt['accent']}; font-weight: 700; }}
  .src-url {{ color: rgba(186, 230, 253, 0.78); }}
  .story-footer {{ margin-top: 16px; }}
</style>
</head>
<body>
  <div class="sky-layer"></div>
  <div class="scrim-layer"></div>
  <div class="grain-layer"></div>
  <div class="canvas">
    <div>
      <div class="topbar">
        <div class="top-pills">
          <span class="pill"><span class="region-dot" style="background:{region_dot};"></span>{esc(date_pill_text)}</span>
          <span class="pill pill-sub">{esc(era_label)}</span>
          {'<span class="pill pill-memorial">추모 · 기록</span>' if sensitive else ''}
        </div>
        <span class="slide-counter"><strong>0{slide_num}</strong> / 0{total_slides}</span>
      </div>

      <div class="story-head">
        <div class="story-title {'font-serif' if is_doc else ''}" id="stitle">{esc(ev['title'])}</div>
        <div class="story-place">{location_pin_svg(vt['accent'])}<span>{esc(ev['location']['name'])}</span></div>
      </div>
    </div>

    <div class="panel" id="story-panel">
      <div class="panel-body" id="panel-body">
        <div class="ribbon">
          <div style="min-width:0;">
            <div class="rib-k">당일 날씨 · DAY'S WEATHER</div>
            <div class="rib-v">{esc(ribbon_summary)}</div>
          </div>
          <span class="grade-badge" style="color:{grade_tk['color']};background:{grade_tk['bg']};border:1.3px solid {grade_tk['border']};">✓ {esc(grade_badge)}</span>
        </div>

        {why_html}

        <div class="sections">
          <div class="sec">
            <div class="sec-head">
              <div class="{sec_heading_cls}"><span class="sec-tick"></span><span>무슨 일이 있었나</span></div>
              <span class="sec-no">01</span>
            </div>
            <div class="sec-v">{esc(ev['editorial']['summary'])}</div>
          </div>

          <div class="sec">
            <div class="sec-head">
              <div class="{sec_heading_cls}"><span class="sec-tick"></span><span>그날의 날씨와 현장</span></div>
              <span class="sec-no">02</span>
            </div>
            <div class="sec-v">{esc(ev['editorial']['weather_context'])}</div>
          </div>

          <div class="sec">
            <div class="sec-head">
              <div class="{sec_heading_cls}"><span class="sec-tick"></span><span>역사적 의미</span></div>
              <span class="sec-no">03</span>
            </div>
            <div class="sec-v">{esc(ev['editorial']['significance'])}</div>
          </div>
        </div>

        {raw_box}
        {cal_box}
      </div>

      <div class="sources-box" id="sources-box">
        {sources_html}
      </div>
    </div>

    <div class="footer story-footer">
      <div class="brand-wrap">
        {brand_mark_svg(vt['accent'])}
        <span class="brand-name">그날의 하늘</span>
      </div>
      <div class="footer-right">
        <div class="footer-line1">{esc(SITE_HOST)}/{esc(ev['mmdd'])}/{esc(ev['slug'])}/</div>
        <div class="footer-line2">확인일 {esc(ev['verified_date'])} · 0{slide_num} / 0{total_slides}</div>
      </div>
    </div>
  </div>
  <script>
    (() => {{
      const st = document.getElementById('stitle');
      if (st) {{
        let sz = parseFloat(getComputedStyle(st).fontSize);
        while (st.scrollHeight > sz * 1.24 * 2.35 && sz > 30) {{
          sz -= 2;
          st.style.fontSize = sz + 'px';
        }}
      }}
      const panel = document.getElementById('story-panel');
      const body = document.getElementById('panel-body');
      const secs = Array.from(document.querySelectorAll('.sec-v'));
      const whyV = document.querySelector('.why-v');
      const rawV = document.querySelector('.raw-v');
      let bodySz = 21;
      let gap = 16;
      while (panel && panel.scrollHeight > panel.clientHeight + 1 && bodySz > 15) {{
        bodySz -= 1;
        gap = Math.max(9, gap - 1);
        secs.forEach((el) => {{
          el.style.fontSize = bodySz + 'px';
          el.style.lineHeight = '1.48';
        }});
        if (whyV) whyV.style.fontSize = Math.max(16, bodySz) + 'px';
        if (rawV) rawV.style.fontSize = Math.max(15, bodySz - 1) + 'px';
        if (body) body.style.gap = gap + 'px';
        document.querySelectorAll('.sections').forEach((s) => {{ s.style.gap = gap + 'px'; }});
        document.querySelectorAll('.sec').forEach((s, i) => {{
          if (i > 0) s.style.paddingTop = Math.max(8, gap - 2) + 'px';
        }});
      }}
    }})();
  </script>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Caption Generator (X short hook + Instagram 3~4 lines + sources + hashtags)
# ---------------------------------------------------------------------------
def _first_sentence(text: str, max_chars: int = 120) -> str:
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean:
        return ""
    m = re.search(r"(.+?(?:다\.|요\.|니다\.|습니다\.|\.))(?:\s|$)", clean)
    sent = m.group(1).strip() if m else clean
    if len(sent) > max_chars:
        sent = sent[: max_chars - 1].rstrip(" ,·;") + "…"
    return sent


def _calm_text(text: str) -> str:
    """Remove exclamation marks or sensational punctuation for sensitive events."""
    return re.sub(r"[!！]+", ".", (text or "").strip())


def _weather_caption_phrase(w: dict) -> str:
    if is_documentary_weather(w):
        raw = str(w.get("raw_text") or "").strip()
        if len(raw) > 22:
            raw = raw[:21].rstrip("，。、 ") + "…"
        return f"사료 원문 「{raw}」 ({w['label']}, 기온 미측정)" if raw else f"{w['label']} (사료 기록, 기온 미측정)"
    t_disp = format_temp_short(w)
    extras = [w["label"]]
    if t_disp and t_disp != "기록 없음":
        extras.append(t_disp)
    if w.get("precip_mm") is not None and float(w["precip_mm"]) > 0:
        extras.append(f"강수 {float(w['precip_mm']):.1f}mm")
    return " · ".join(extras)


def _x_weighted_len(text: str) -> int:
    # X counts every https URL as 23 chars
    return len(re.sub(r"https?://\S+", "x" * 23, text))


def build_event_caption(ev: dict, has_photo: bool) -> str:
    w = ev["weather"]
    mmdd = ev["mmdd"]
    m, d = int(mmdd[:2]), int(mmdd[3:])
    sensitive = bool(ev.get("sensitive", False))
    url = f"{SITE_BASE_URL}/{mmdd}/{ev['slug']}/"
    weather_str = _weather_caption_phrase(w)
    grade_str = GRADE_SHORT.get(w["grade"], w["grade"])
    era_tag = ERA_HASHTAGS.get(ev["era"], "역사")
    region_tag = "한국사" if ev["region"] == "kr" else "세계사"

    why = str(ev.get("whyThisDaySky") or "").strip()
    one_liner = str(ev.get("one_liner") or "").strip()
    summary_1 = _first_sentence(ev.get("editorial", {}).get("summary", ""), 130)
    weather_ctx_1 = _first_sentence(ev.get("editorial", {}).get("weather_context", ""), 130)
    sig_1 = _first_sentence(ev.get("editorial", {}).get("significance", ""), 120)

    if sensitive:
        # Calm, respectful memorial & archival record tone
        hook_body = _calm_text(why or one_liner)
        if len(hook_body) > 95:
            hook_body = hook_body[:94].rstrip(" ,·;") + "…"
        x_tags = f"#그날의하늘 #역사기록 #{region_tag}"
        x_post = (
            f"{ev['display_date']}, {ev['location']['name']}.\n"
            f"{_calm_text(ev['title'])} — {weather_str}.\n"
            f"{hook_body}\n"
            f"{url}\n"
            f"{x_tags}"
        )
        if _x_weighted_len(x_post) > 275:
            x_post = (
                f"{ev['display_date']}, {ev['location']['name']}.\n"
                f"{_calm_text(ev['title'])} ({weather_str})\n"
                f"그날의 사실과 날씨를 차분히 기록합니다.\n"
                f"{url}\n"
                f"{x_tags}"
            )

        ig_lines = [
            f"{ev['display_date']}, {ev['location']['name']}의 하늘. ({weather_str})",
            _calm_text(why or one_liner),
            _calm_text(summary_1) if summary_1 and summary_1 != one_liner else _calm_text(weather_ctx_1),
            "그날의 기억과 희생을 잊지 않기 위해 사실과 기록으로 남깁니다.",
        ]
        hashtags = f"#그날의하늘 #역사기록 #기억과기록 #{m}월{d}일 #{region_tag} #{era_tag}"
    else:
        hook_lead = why or one_liner
        if len(hook_lead) > 96:
            hook_lead = hook_lead[:95].rstrip(" ,·;") + "…"
        x_tags = f"#그날의하늘 #역사날씨 #{region_tag}"
        x_post = (
            f"{ev['display_date']}, {ev['location']['name']}의 하늘.\n"
            f"{ev['title']} ({weather_str})\n"
            f"{hook_lead}\n"
            f"{url}\n"
            f"{x_tags}"
        )
        if _x_weighted_len(x_post) > 275:
            x_post = (
                f"{ev['display_date']}, {ev['location']['name']}.\n"
                f"{ev['title']} ({weather_str})\n"
                f"{url}\n"
                f"{x_tags}"
            )

        line2 = why or one_liner
        line3 = summary_1 if summary_1 and summary_1 != line2 else weather_ctx_1
        line4 = sig_1 or weather_ctx_1
        ig_lines = [
            f"{ev['display_date']}, {ev['location']['name']}의 하늘 ({weather_str}).",
            line2,
            line3,
            line4,
        ]
        hashtags = f"#그날의하늘 #역사날씨 #오늘의역사 #{m}월{d}일 #{region_tag} #{era_tag}"

    # Deduplicate adjacent Instagram lines while keeping 3~4 lines cleanly
    dedup_ig: list[str] = []
    for ln in ig_lines:
        ln_clean = ln.strip()
        if ln_clean and ln_clean not in dedup_ig:
            dedup_ig.append(ln_clean)

    sources_lines: list[str] = ["출처"]
    for src in (ev.get("editorial", {}).get("sources") or [])[:2]:
        sources_lines.append(f"- 사건: {src.get('title', '역사 자료')} ({src.get('url', '')})")
    sources_lines.append(f"- 기상: {w['source_name']} [{grade_str}]")
    if has_photo and isinstance(ev.get("archivalPhoto"), dict):
        ap = ev["archivalPhoto"]
        sources_lines.append(
            f"- 사진: {ap.get('credit', 'Wikimedia Commons')} · {ap.get('license', '')} ({ap.get('pageUrl', '')})"
        )
    sources_lines.append(f"- 아카이브: {url}")

    slide_note = "3장 캐러셀 (01-weather / 02-photo / 03-story)" if has_photo else "2장 캐러셀 (01-weather / 02-story)"
    tone_note = "차분한 추모·기록 톤 (sensitive: true)" if sensitive else "일반 에디토리얼 톤"

    return "\n".join(
        [
            f"# {ev['display_date']} · {ev['title']}",
            f"# 구성: {slide_note} | 톤: {tone_note}",
            "",
            "[X (트위터)용]",
            x_post,
            "",
            "[Instagram용]",
            *dedup_ig,
            "",
            *sources_lines,
            "",
            hashtags,
            "",
        ]
    )


def build_day_summary_caption(mmdd: str, rendered_items: list[tuple[dict, bool]]) -> str:
    m, d = int(mmdd[:2]), int(mmdd[3:])
    all_sensitive = all(bool(ev.get("sensitive", False)) for ev, _ in rendered_items)
    header = (
        f"{m}월 {d}일, 그날의 하늘 — 역사 기록 아카이브"
        if all_sensitive
        else f"{m}월 {d}일, 그날의 하늘 (History Weather Atlas)"
    )
    lines = [header, ""]
    for i, (ev, has_photo) in enumerate(rendered_items, start=1):
        w = ev["weather"]
        slides_tag = "3장" if has_photo else "2장"
        tone_tag = " · 추모·기록" if ev.get("sensitive") else ""
        lines.append(f"{i}. [{ev['display_date']}] {ev['title']} ({slides_tag}{tone_tag})")
        lines.append(f"   위치: {ev['location']['name']} · {_weather_caption_phrase(w)} [{w['grade']}등급]")
        lines.append(f"   폴더: {ev['slug']}/caption.txt")
        lines.append(f"   링크: {SITE_BASE_URL}/{ev['mmdd']}/{ev['slug']}/")
        lines.append("")
    lines.append(f"전체 지도 보기: {SITE_BASE_URL}/{mmdd}/")
    lines.append("#그날의하늘 #역사날씨 #한국사 #세계사" if not all_sensitive else "#그날의하늘 #역사기록 #기억과기록")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# Chromium / Playwright Rendering Backend
# ---------------------------------------------------------------------------
def find_playwright_dir() -> Path | None:
    for cand in (ROOT / "node_modules" / "playwright", Path("/tmp/pw/node_modules/playwright")):
        if cand.is_dir():
            return cand
    return None


def find_chromium_binary() -> Path | None:
    search_roots = []
    env_pw = os.environ.get("PLAYWRIGHT_BROWSERS_PATH")
    if env_pw:
        search_roots.append(Path(env_pw))
    search_roots.append(Path.home() / ".cache" / "ms-playwright")

    # Prefer chrome-headless-shell (fastest) then full chrome from Playwright cache
    for base in search_roots:
        if not base.is_dir():
            continue
        for pat in (
            "chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell",
            "chromium-*/chrome-linux64/chrome",
            "chromium-*/chrome-linux/chrome",
        ):
            matches = sorted(base.glob(pat), reverse=True)
            for m in matches:
                if m.is_file() and os.access(m, os.X_OK):
                    return m

    for name in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable"):
        found = shutil.which(name)
        if found:
            return Path(found)
    return None


def find_ffmpeg_binary() -> Path | None:
    found = shutil.which("ffmpeg")
    if found:
        return Path(found)
    base = Path.home() / ".cache" / "ms-playwright"
    if base.is_dir():
        for m in sorted(base.glob("ffmpeg-*/ffmpeg-linux"), reverse=True):
            if m.is_file() and os.access(m, os.X_OK):
                return m
    return None


def _convert_png_to_jpeg(png_path: Path, jpg_path: Path, quality: int = 82) -> None:
    try:
        from PIL import Image  # type: ignore

        with Image.open(png_path) as img:
            img.convert("RGB").save(jpg_path, "JPEG", quality=quality, optimize=True)
        return
    except Exception:
        pass
    ffmpeg = find_ffmpeg_binary()
    if ffmpeg is not None:
        res = subprocess.run(
            [str(ffmpeg), "-y", "-i", str(png_path), "-q:v", "4", str(jpg_path)],
            capture_output=True,
            text=True,
        )
        if res.returncode == 0 and jpg_path.is_file():
            return
    shutil.copy2(png_path, jpg_path)


def run_chromium_batch(jobs: list[dict]) -> None:
    if not jobs:
        return

    pw_dir = find_playwright_dir()
    if pw_dir is not None:
        worker_js = """
const fs = require('node:fs');
const { chromium } = require(process.argv[2]);
const jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf-8'));

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const job of jobs) {
      await page.setViewportSize({ width: job.width, height: job.height });
      await page.setContent(job.html, { waitUntil: 'load' });
      const opts = { path: job.outPath, type: job.type };
      if (job.type === 'jpeg') opts.quality = job.quality || 82;
      await page.screenshot(opts);
    }
  } finally {
    await browser.close();
  }
})();
"""
        with tempfile.TemporaryDirectory() as tmp:
            jobs_path = Path(tmp) / "jobs.json"
            worker_path = Path(tmp) / "worker.cjs"
            jobs_path.write_text(json.dumps(jobs, ensure_ascii=False), encoding="utf-8")
            worker_path.write_text(worker_js, encoding="utf-8")
            res = subprocess.run(
                ["node", str(worker_path), str(pw_dir), str(jobs_path)],
                capture_output=True,
                text=True,
            )
            if res.returncode != 0:
                raise RuntimeError(f"Playwright Chromium 렌더 실패:\n{res.stderr or res.stdout}")
        return

    chrome_bin = find_chromium_binary()
    if chrome_bin is None:
        raise RuntimeError(
            "Chromium 또는 Playwright를 찾을 수 없습니다. "
            "`npm --prefix /tmp/pw install --no-save playwright && /tmp/pw/node_modules/.bin/playwright install chromium` 를 실행하세요."
        )

    is_headless_shell = "headless-shell" in chrome_bin.name
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for idx, job in enumerate(jobs):
            html_path = tmp_dir / f"job_{idx:04d}.html"
            html_path.write_text(job["html"], encoding="utf-8")
            out_path = Path(job["outPath"])
            out_path.parent.mkdir(parents=True, exist_ok=True)
            shot_target = tmp_dir / f"shot_{idx:04d}.png" if job["type"] == "jpeg" else out_path

            cmd = [str(chrome_bin)]
            if not is_headless_shell:
                cmd.append("--headless=new")
            cmd.extend(
                [
                    "--no-sandbox",
                    "--disable-gpu",
                    "--disable-dev-shm-usage",
                    "--hide-scrollbars",
                    "--force-device-scale-factor=1",
                    f"--window-size={job['width']},{job['height']}",
                    f"--screenshot={shot_target}",
                    html_path.as_uri(),
                ]
            )
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
            if res.returncode != 0 or not shot_target.is_file():
                raise RuntimeError(
                    f"Chromium 스크린샷 실패 ({out_path.name}):\n{res.stderr or res.stdout}"
                )
            if job["type"] == "jpeg":
                _convert_png_to_jpeg(shot_target, out_path, int(job.get("quality", 82)))


def convert_jpeg_to_webp_if_needed(jobs: list[dict], want_webp: bool) -> None:
    if not want_webp:
        return
    for job in jobs:
        jpg_path = Path(job["outPath"])
        webp_path = jpg_path.with_suffix(".webp")
        try:
            from PIL import Image  # type: ignore

            with Image.open(jpg_path) as img:
                img.save(webp_path, "WEBP", quality=80, method=4)
            jpg_path.unlink(missing_ok=True)
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Input File Discovery & Event Ordering
# ---------------------------------------------------------------------------
def resolve_day_files(args: argparse.Namespace) -> list[Path]:
    if args.input is not None:
        return [args.input]

    if args.date:
        mmdd = args.date.strip()
        pub_path = PUBLIC_DAYS_DIR / f"{mmdd}.json"
        cur_path = CURATED_DAYS_DIR / f"{mmdd}.json"
        if args.source == "public":
            return [pub_path]
        if args.source == "curated":
            return [cur_path]
        # auto: prefer public/data/ko/days/{MM-DD}.json if present, else data/curated/{MM-DD}.json
        return [pub_path if pub_path.is_file() else cur_path]

    # --all
    if args.source == "public":
        return sorted(PUBLIC_DAYS_DIR.glob("*.json"))
    if args.source == "curated":
        return sorted(CURATED_DAYS_DIR.glob("*.json"))
    # auto: union of public (preferred) + curated
    by_mmdd: dict[str, Path] = {}
    if CURATED_DAYS_DIR.is_dir():
        for p in sorted(CURATED_DAYS_DIR.glob("*.json")):
            by_mmdd[p.stem] = p
    if PUBLIC_DAYS_DIR.is_dir():
        for p in sorted(PUBLIC_DAYS_DIR.glob("*.json")):
            by_mmdd[p.stem] = p
    return [by_mmdd[k] for k in sorted(by_mmdd)]


def sort_sns_events(events: list[dict]) -> list[dict]:
    """Prioritize non-sensitive, Korean history, higher confidence grade, and verified photo."""
    return sorted(
        events,
        key=lambda e: (
            1 if e.get("sensitive") else 0,
            0 if e.get("region") == "kr" else 1,
            0 if is_valid_archival_photo_meta(e) else 1,
            GRADE_PRIORITY.get(e.get("weather", {}).get("grade", "C"), 9),
            -int(e.get("solar_year", 0)),
            str(e.get("id", "")),
        ),
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="그날의 하늘 — OG / SNS 3장 캐러셀(+2장 폴백) 카드 렌더러"
    )
    parser.add_argument(
        "--mode",
        choices=("og", "sns"),
        required=True,
        help="og=경량 웹 OG (1200×630), sns=1080×1350 3장 캐러셀 PNG + caption.txt",
    )
    parser.add_argument("--date", type=str, default=None, help="대상 날짜 MM-DD (예: 12-24)")
    parser.add_argument("--all", action="store_true", help="모든 활성 날짜 렌더링 (--mode og 권장)")
    parser.add_argument(
        "--source",
        choices=("auto", "public", "curated"),
        default="auto",
        help="입력 데이터 소스 (auto=public 우선 후 curated 폴백, public=public/data/ko/days, curated=data/curated)",
    )
    parser.add_argument("--input", type=Path, default=None, help="직접 읽을 JSON 파일 경로")
    parser.add_argument(
        "--slug",
        type=str,
        default=None,
        help="특정 사건 slug만 렌더링 (쉼표 구분 가능)",
    )
    parser.add_argument("--format", choices=("jpg", "webp"), default="jpg", help="og 모드 출력 포맷 (기본 jpg)")
    parser.add_argument("--max-cards", type=int, default=4, help="sns 모드 일별 최대 사건 수 (기본 4)")
    parser.add_argument(
        "--exclude-sensitive",
        action="store_true",
        default=True,
        help="sns 모드에서 sensitive: true 사건 제외 (기본 활성화, 일일 자동 회전 규칙)",
    )
    parser.add_argument(
        "--include-sensitive",
        action="store_true",
        help="sns 모드에서 sensitive: true 사건도 차분한 추모·기록 톤으로 포함 렌더링",
    )
    parser.add_argument(
        "--no-photo-fetch",
        action="store_true",
        help="네트워크로 기록 사진을 새로 내려받지 않고 로컬 캐시만 사용 (없으면 2장 폴백)",
    )
    parser.add_argument("--out-dir", type=Path, default=None, help="출력 루트 디렉토리 재정의")
    args = parser.parse_args()

    if not args.date and not args.all and args.input is None:
        print("❌ --date MM-DD, --input <파일>, 또는 --all 중 하나를 지정하세요.")
        return 1

    tokens = json.loads(TOKENS_PATH.read_text(encoding="utf-8"))
    day_files = resolve_day_files(args)
    slug_filter = (
        {s.strip() for s in args.slug.split(",") if s.strip()} if args.slug else None
    )

    jobs: list[dict] = []
    captions: list[tuple[Path, str]] = []
    summary_rows: list[str] = []

    for df in day_files:
        if not df.is_file():
            print(f"⚠ 날짜 파일이 없습니다: {df}")
            continue
        raw_items = json.loads(df.read_text(encoding="utf-8"))
        if isinstance(raw_items, dict) and isinstance(raw_items.get("events"), list):
            raw_items = raw_items["events"]
        events = [normalize_event(e) for e in raw_items]
        if not events:
            continue

        mmdd = events[0].get("mmdd") or df.stem

        if slug_filter is not None:
            events = [e for e in events if e.get("slug") in slug_filter]
            if not events:
                continue

        if args.mode == "og":
            out_base = (args.out_dir or OUT_OG_DIR) / mmdd
            out_base.mkdir(parents=True, exist_ok=True)
            for ev in events:
                out_file = out_base / f"{ev['slug']}-og.jpg"
                jobs.append(
                    {
                        "width": 1200,
                        "height": 630,
                        "type": "jpeg",
                        "quality": 82,
                        "outPath": str(out_file),
                        "html": render_slide1_html(ev, tokens, 1200, 630, total_slides=2, compact_og=True),
                    }
                )
        else:
            exclude_sensitive = not args.include_sensitive
            candidates = (
                [e for e in events if not e.get("sensitive", False)]
                if exclude_sensitive
                else list(events)
            )
            eligible = sort_sns_events(candidates)[: args.max_cards]
            if not eligible:
                continue

            day_out = (args.out_dir or OUT_SNS_DIR) / mmdd
            day_out.mkdir(parents=True, exist_ok=True)
            rendered_for_day: list[tuple[dict, bool]] = []

            for ev in eligible:
                ev_dir = day_out / ev["slug"]
                ev_dir.mkdir(parents=True, exist_ok=True)

                photo_payload = fetch_and_cache_photo(ev, allow_network=not args.no_photo_fetch)
                has_photo = photo_payload is not None
                total_slides = 3 if has_photo else 2

                # Remove stale slide files from previous runs with different slide count
                if has_photo:
                    (ev_dir / "02-story.png").unlink(missing_ok=True)
                else:
                    (ev_dir / "02-photo.png").unlink(missing_ok=True)
                    (ev_dir / "03-story.png").unlink(missing_ok=True)

                # Slide 01: Weather cover
                jobs.append(
                    {
                        "width": 1080,
                        "height": 1350,
                        "type": "png",
                        "outPath": str(ev_dir / "01-weather.png"),
                        "html": render_slide1_html(
                            ev, tokens, 1080, 1350, total_slides=total_slides, compact_og=False
                        ),
                    }
                )

                # Slide 02: Verified archival photo (only if verified PD/CC photo exists)
                if has_photo and photo_payload is not None:
                    jobs.append(
                        {
                            "width": 1080,
                            "height": 1350,
                            "type": "png",
                            "outPath": str(ev_dir / "02-photo.png"),
                            "html": render_slide2_photo_html(ev, photo_payload, tokens, 1080, 1350),
                        }
                    )

                # Final slide: Story (03-story.png or 02-story.png fallback)
                story_name = "03-story.png" if has_photo else "02-story.png"
                jobs.append(
                    {
                        "width": 1080,
                        "height": 1350,
                        "type": "png",
                        "outPath": str(ev_dir / story_name),
                        "html": render_story_slide_html(
                            ev,
                            tokens,
                            slide_num=total_slides,
                            total_slides=total_slides,
                            width=1080,
                            height=1350,
                        ),
                    }
                )

                captions.append((ev_dir / "caption.txt", build_event_caption(ev, has_photo)))
                rendered_for_day.append((ev, has_photo))
                mode_tag = "3장(사진 포함)" if has_photo else "2장(사진 없음 폴백)"
                sens_tag = " [추모·기록 톤]" if ev.get("sensitive") else ""
                summary_rows.append(f"  - {mmdd}/{ev['slug']} ← {df.relative_to(ROOT)} | {mode_tag}{sens_tag}")

            captions.append((day_out / "caption.txt", build_day_summary_caption(mmdd, rendered_for_day)))

    if not jobs:
        print("⚠ 렌더링할 작업이 없습니다.")
        return 0

    print(f"🎨 Chromium 렌더링 시작 ({args.mode} 모드, 총 {len(jobs)}장)...")
    run_chromium_batch(jobs)
    if args.mode == "og" and args.format == "webp":
        convert_jpeg_to_webp_if_needed(jobs, want_webp=True)
    for cap_path, cap_text in captions:
        cap_path.write_text(cap_text, encoding="utf-8")

    total_kb = sum(Path(j["outPath"]).stat().st_size for j in jobs if Path(j["outPath"]).is_file()) / 1024
    print(f"✅ 렌더링 완료 — {len(jobs)}장 (총 {total_kb:.1f} KB, 장당 평균 {total_kb / max(1, len(jobs)):.1f} KB)")
    for row in summary_rows:
        print(row)
    return 0


if __name__ == "__main__":
    sys.exit(main())
