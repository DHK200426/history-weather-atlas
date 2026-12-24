#!/usr/bin/env python3
"""그날의 하늘 — SSOT(shared/theme-tokens.json) 기반 카드 이미지 렌더러.

README.md 및 docs/SPEC.md §8 디자인 양식과 shared/theme-tokens.json 을 단일 원천으로
사용해 두 가지 분리 모드로 이미지를 생성합니다 (Cloudflare Pages 배포 용량 최적화):

  1. --mode og  (웹 OG용 경량 이미지: 1200×630 JPEG/WebP, ~25~45KB)
     → public/cards/{MM-DD}/{slug}-og.jpg (또는 .webp)
     → 1,200~1,500건 전체에도 가벼운 정적 배포 유지

  2. --mode sns --date MM-DD  (X·인스타그램용 1080×1350 2장 캐러셀 고화질 PNG + caption.txt)
     → out/cards/{MM-DD}/{slug}-slide1.png, {slug}-slide2.png, caption.txt
     → 민감 사건(sensitive: true) 자동 제외, 한국사 ≥1 우선 선정

사용법:
  # 특정 날짜 SNS용 1080×1350 2장 PNG + 캡션 생성
  python3 scripts/render.py --mode sns --date 03-01

  # 특정 날짜(또는 전체) 웹 OG용 경량 JPEG 생성
  python3 scripts/render.py --mode og --date 03-01 --format jpg
  python3 scripts/render.py --mode og --all --format webp
"""
from __future__ import annotations

import argparse
import html
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKENS_PATH = ROOT / "shared" / "theme-tokens.json"
DAYS_DIR = ROOT / "public" / "data" / "ko" / "days"
PUBLIC_CARDS_DIR = ROOT / "public" / "cards"
OUT_SNS_DIR = ROOT / "out" / "cards"

ERA_LABELS = {
    "three-kingdoms": "한국사 · 삼국~남북국",
    "goryeo": "한국사 · 고려",
    "joseon": "한국사 · 조선",
    "korean-modern": "한국사 · 근현대",
    "world-ancient": "세계사 · 고대",
    "world-medieval": "세계사 · 중세",
    "world-modern": "세계사 · 근현대",
}

GRADE_LABELS = {
    "S": "S · 실측/직접기록",
    "A": "A · ERA5 재분석",
    "B": "B · 20CRv3 광역",
    "C": "C · 사료 원문",
}


def esc(val: object) -> str:
    return html.escape(str(val or ""), quote=True)


def format_temp_display(weather: dict) -> str:
    if weather["measurement"] == "documentary":
        return ""
    if weather.get("temp_c") is not None:
        return f"{weather['temp_c']:.1f}°"
    if weather.get("temp_min_c") is not None and weather.get("temp_max_c") is not None:
        return f"{weather['temp_min_c']:.1f}° / {weather['temp_max_c']:.1f}°"
    if weather.get("temp_max_c") is not None:
        return f"{weather['temp_max_c']:.1f}°"
    if weather.get("temp_min_c") is not None:
        return f"{weather['temp_min_c']:.1f}°"
    return "—"


def render_slide1_html(ev: dict, tokens: dict, width: int, height: int, compact_og: bool = False) -> str:
    w = ev["weather"]
    tone = tokens["cardTones"].get(ev["card_tone"], tokens["cardTones"]["cloud-cold"])
    grade_tk = tokens["grades"][w["grade"]]
    grad = f"linear-gradient(165deg, {tone['gradient'][0]} 0%, {tone['gradient'][1]} 52%, {tone['gradient'][2]} 100%)"
    is_doc = w["measurement"] == "documentary"
    era_label = ERA_LABELS.get(ev["era"], ev["era"])
    grade_badge = GRADE_LABELS[w["grade"]]
    region_dot = tokens["palette"]["accent"]["korea"] if ev["region"] == "kr" else tokens["palette"]["accent"]["world"]

    if is_doc:
        seal = esc(w.get("hanja_seal") or "史")
        raw_excerpt = esc(w.get("raw_text") or "")
        hero_html = f"""
        <div class="doc-hero">
          <div class="seal">{seal}</div>
          <div>
            <div class="doc-label">{esc(w['label'])}</div>
            <div class="doc-sub">기온 미측정 · 사료 원문</div>
            {f'<div class="doc-raw">「{raw_excerpt}」</div>' if raw_excerpt and not compact_og else ''}
          </div>
        </div>
        """
        raw_short = w.get("raw_text") or ""
        if len(raw_short) > 16:
            raw_short = raw_short[:15].rstrip("，。、 ") + "…"
        metrics_html = f"""
        <div class="metrics">
          <div class="metric"><span class="m-k">기록 유형</span><span class="m-v">사료 정성 기록</span></div>
          <div class="metric"><span class="m-k">사료 원문</span><span class="m-v">{esc(raw_short)}</span></div>
          <div class="metric"><span class="m-k">수치 원칙</span><span class="m-v">기온 추정 없음</span></div>
        </div>
        """
    else:
        temp_big = esc(format_temp_display(w))
        minmax = (
            f"{w['temp_min_c']:.1f}° / {w['temp_max_c']:.1f}°C"
            if w.get("temp_min_c") is not None and w.get("temp_max_c") is not None
            else (f"{w['temp_c']:.1f}°C (일평균)" if w.get("temp_c") is not None else "—")
        )
        precip = f"{w['precip_mm']:.1f} mm" if w.get("precip_mm") is not None else "기록 없음"
        wind = (
            f"{w['wind_kmh_max']:.1f} km/h"
            if w.get("wind_kmh_max") is not None
            else (f"거리 {w['station_distance_km']} km" if w.get("station_distance_km") is not None else "—")
        )
        wind_label = "최대 풍속" if w.get("wind_kmh_max") is not None else "관측·격자 거리"
        hero_html = f"""
        <div class="num-hero">
          <div class="temp-big">{temp_big}</div>
          <div class="cond-col">
            <div class="cond-label">{esc(w['label'])}</div>
            <div class="cond-sub">{esc(minmax)}</div>
          </div>
        </div>
        """
        metrics_html = f"""
        <div class="metrics">
          <div class="metric"><span class="m-k">최저 / 최고</span><span class="m-v">{esc(minmax)}</span></div>
          <div class="metric"><span class="m-k">강수량</span><span class="m-v">{esc(precip)}</span></div>
          <div class="metric"><span class="m-k">{esc(wind_label)}</span><span class="m-v">{esc(wind)}</span></div>
        </div>
        """

    pad_x = 64 if compact_og else 76
    pad_y = 48 if compact_og else 78
    title_size = 44 if compact_og else 54
    temp_size = 84 if compact_og else 124
    seal_size = 96 if compact_og else 128

    return f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: {width}px; height: {height}px; overflow: hidden;
    background: {grad}; color: {tone['textColor']};
    font-family: "Noto Sans CJK KR", "WenQuanYi Zen Hei", "Pretendard", sans-serif;
    display: flex; flex-direction: column; justify-content: space-between;
    padding: {pad_y}px {pad_x}px; position: relative;
  }}
  .scrim {{
    position: absolute; inset: 0;
    background: radial-gradient(circle at 80% 15%, rgba(255,255,255,0.08), transparent 45%),
                linear-gradient(180deg, rgba(6,10,18,0.18) 0%, rgba(6,10,18,0.62) 100%);
    pointer-events: none;
  }}
  .wrap {{ position: relative; z-index: 2; display: flex; flex-direction: column; justify-content: space-between; height: 100%; }}
  .top {{ display: flex; align-items: center; justify-content: space-between; gap: 16px; }}
  .pills {{ display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }}
  .pill {{
    display: inline-flex; align-items: center; gap: 8px;
    padding: 10px 18px; border-radius: 999px;
    background: rgba(9, 13, 20, 0.52); border: 1px solid rgba(255,255,255,0.16);
    font-size: {18 if compact_og else 22}px; font-weight: 600;
  }}
  .dot {{ width: 10px; height: 10px; border-radius: 50%; background: {region_dot}; }}
  .page-num {{ font-size: {18 if compact_og else 22}px; color: rgba(255,255,255,0.65); letter-spacing: 0.14em; font-weight: 600; }}
  .center {{ display: flex; flex-direction: column; gap: {20 if compact_og else 34}px; my: auto; }}
  .num-hero {{ display: flex; align-items: baseline; gap: 28px; flex-wrap: wrap; }}
  .temp-big {{ font-size: {temp_size}px; font-weight: 300; letter-spacing: -0.04em; line-height: 1; }}
  .cond-label {{ font-size: {30 if compact_og else 40}px; font-weight: 600; }}
  .cond-sub {{ font-size: {18 if compact_og else 24}px; color: rgba(241,245,249,0.75); margin-top: 6px; }}
  .doc-hero {{ display: flex; align-items: center; gap: 30px; }}
  .seal {{
    width: {seal_size}px; height: {seal_size}px; border-radius: 22px; flex-shrink: 0;
    background: rgba(181, 59, 46, 0.92); border: 3px solid rgba(246,231,220,0.65);
    display: flex; align-items: center; justify-content: center;
    font-size: {56 if compact_og else 74}px; font-weight: 700; color: #f6e7dc;
    box-shadow: 0 14px 36px rgba(0,0,0,0.45);
  }}
  .doc-label {{ font-size: {44 if compact_og else 60}px; font-weight: 700; line-height: 1.15; }}
  .doc-sub {{ font-size: {18 if compact_og else 24}px; color: #fde68a; margin-top: 8px; }}
  .doc-raw {{ font-size: 24px; color: rgba(254,243,199,0.85); margin-top: 12px; line-height: 1.45; }}
  .title {{ font-size: {title_size}px; font-weight: 700; line-height: 1.28; letter-spacing: -0.02em; }}
  .place {{ font-size: {20 if compact_og else 26}px; color: {tone['accentColor']}; font-weight: 600; }}
  .oneliner {{ font-size: {21 if compact_og else 28}px; line-height: 1.5; color: rgba(241,245,249,0.88); }}
  .metrics {{
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px;
    padding: 22px 24px; border-radius: 24px;
    background: rgba(9, 13, 20, 0.56); border: 1px solid rgba(255,255,255,0.14);
  }}
  .metric {{ display: flex; flex-direction: column; gap: 6px; }}
  .m-k {{ font-size: 18px; color: rgba(148,163,184,0.9); }}
  .m-v {{ font-size: 22px; font-weight: 600; color: #ffffff; }}
  .footer {{
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    padding-top: 20px; border-top: 1px solid rgba(255,255,255,0.16);
  }}
  .brand {{ font-size: {22 if compact_og else 26}px; font-weight: 700; letter-spacing: -0.01em; }}
  .src {{ font-size: {15 if compact_og else 18}px; color: rgba(203,213,225,0.75); margin-top: 4px; }}
  .grade {{
    padding: 10px 18px; border-radius: 999px; font-size: {17 if compact_og else 21}px; font-weight: 700;
    color: {grade_tk['color']}; background: {grade_tk['bg']}; border: 1.5px solid {grade_tk['border']};
    white-space: nowrap;
  }}
</style>
</head>
<body>
  <div class="scrim"></div>
  <div class="wrap">
    <div class="top">
      <div class="pills">
        <span class="pill"><span class="dot"></span>{esc(ev['display_date'])}</span>
        <span class="pill">{esc(era_label)}</span>
      </div>
      {'' if compact_og else '<span class="page-num">01 / 02</span>'}
    </div>
    <div class="center">
      {hero_html}
      <div>
        <div class="place">{esc(ev['location']['name'])}</div>
        <div class="title" style="margin-top: 10px;">{esc(ev['title'])}</div>
        <div class="oneliner" style="margin-top: 14px;">{esc(ev['one_liner'])}</div>
      </div>
    </div>
    <div style="display:flex;flex-direction:column;gap:22px;">
      {'' if compact_og else metrics_html}
      <div class="footer">
        <div>
          <div class="brand">그날의 하늘 · History Weather Atlas</div>
          <div class="src">자료: {esc(w['source_name'])}</div>
        </div>
        <span class="grade">{esc(grade_badge)}</span>
      </div>
    </div>
  </div>
</body>
</html>"""


def render_slide2_html(ev: dict, tokens: dict, width: int = 1080, height: int = 1350) -> str:
    w = ev["weather"]
    tone = tokens["cardTones"].get(ev["card_tone"], tokens["cardTones"]["cloud-cold"])
    grade_tk = tokens["grades"][w["grade"]]
    grad = f"linear-gradient(165deg, {tone['gradient'][0]} 0%, {tone['gradient'][1]} 52%, {tone['gradient'][2]} 100%)"
    grade_badge = GRADE_LABELS[w["grade"]]
    raw_box = ""
    if w.get("raw_text"):
        raw_box = f"""
        <div class="raw-box">
          <div class="sec-k" style="color:#fcd34d;">사료 원문 인용</div>
          <div class="raw-v">「{esc(w['raw_text'])}」</div>
        </div>
        """

    return f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: {width}px; height: {height}px; overflow: hidden;
    background: {grad}; color: #f4f6fa;
    font-family: "Noto Sans CJK KR", "WenQuanYi Zen Hei", "Pretendard", sans-serif;
    padding: 68px 68px; position: relative;
  }}
  .blur-veil {{
    position: absolute; inset: 0;
    background: rgba(7, 11, 18, 0.72);
    backdrop-filter: blur(22px);
  }}
  .panel {{
    position: relative; z-index: 2; height: 100%;
    border-radius: 36px; border: 1.5px solid rgba(255,255,255,0.16);
    background: rgba(11, 16, 27, 0.84);
    padding: 58px 56px;
    display: flex; flex-direction: column; justify-content: space-between;
  }}
  .top {{ display: flex; justify-content: space-between; align-items: center; }}
  .date {{ font-size: 22px; color: #94a3b8; font-weight: 600; }}
  .page-num {{ font-size: 22px; color: rgba(255,255,255,0.65); letter-spacing: 0.14em; font-weight: 600; }}
  .title {{ font-size: 40px; font-weight: 700; line-height: 1.3; margin-top: 14px; color: #ffffff; }}
  .sections {{ display: flex; flex-direction: column; gap: 30px; margin: 28px 0; }}
  .sec-k {{ font-size: 19px; font-weight: 700; letter-spacing: 0.14em; color: #d8b46c; margin-bottom: 10px; }}
  .sec-v {{ font-size: 25px; line-height: 1.62; color: #e2e8f0; }}
  .raw-box {{
    padding: 22px 26px; border-radius: 20px;
    background: rgba(120, 53, 15, 0.28); border: 1px solid rgba(251, 191, 36, 0.3);
  }}
  .raw-v {{ font-size: 25px; line-height: 1.5; color: #fef3c7; }}
  .footer {{
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    padding-top: 24px; border-top: 1px solid rgba(255,255,255,0.14);
  }}
  .url {{ font-size: 20px; color: #7dd3fc; font-weight: 600; }}
  .src {{ font-size: 17px; color: #94a3b8; margin-top: 6px; }}
  .grade {{
    padding: 10px 18px; border-radius: 999px; font-size: 20px; font-weight: 700;
    color: {grade_tk['color']}; background: {grade_tk['bg']}; border: 1.5px solid {grade_tk['border']};
    white-space: nowrap;
  }}
</style>
</head>
<body>
  <div class="blur-veil"></div>
  <div class="panel">
    <div>
      <div class="top">
        <span class="date">{esc(ev['display_date'])} · {esc(ev['location']['name'])}</span>
        <span class="page-num">02 / 02</span>
      </div>
      <div class="title">{esc(ev['title'])}</div>
    </div>
    <div class="sections">
      <div>
        <div class="sec-k">그날의 사건</div>
        <div class="sec-v">{esc(ev['editorial']['summary'])}</div>
      </div>
      <div>
        <div class="sec-k" style="color:#7dd3fc;">당일의 하늘과 대기</div>
        <div class="sec-v">{esc(ev['editorial']['weather_context'])}</div>
      </div>
      <div>
        <div class="sec-k" style="color:#94a3b8;">역사적 맥락</div>
        <div class="sec-v">{esc(ev['editorial']['significance'])}</div>
      </div>
      {raw_box}
    </div>
    <div class="footer">
      <div>
        <div class="url">history-weather-atlas.pages.dev/{esc(ev['mmdd'])}/{esc(ev['slug'])}/</div>
        <div class="src">출처: {esc(w['source_name'])} · 확인일 {esc(ev['verified_date'])}</div>
      </div>
      <span class="grade">{esc(grade_badge)}</span>
    </div>
  </div>
</body>
</html>"""


def find_playwright_dir() -> Path | None:
    for cand in (ROOT / "node_modules" / "playwright", Path("/tmp/pw/node_modules/playwright")):
        if cand.is_dir():
            return cand
    return None


def run_chromium_batch(jobs: list[dict]) -> None:
    if not jobs:
        return
    pw_dir = find_playwright_dir()
    if pw_dir is None:
        raise RuntimeError(
            "Playwright가 설치되어 있지 않습니다. "
            "`npm --prefix /tmp/pw install --no-save playwright && /tmp/pw/node_modules/.bin/playwright install chromium` 를 실행하세요."
        )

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
            raise RuntimeError(f"Chromium 렌더 실패:\n{res.stderr or res.stdout}")


def convert_jpeg_to_webp_if_needed(jobs: list[dict], want_webp: bool) -> None:
    if not want_webp:
        return
    # Optional cwebp/PIL conversion if installed; otherwise keep jpg cleanly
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


def build_caption(mmdd: str, selected: list[dict]) -> str:
    m, d = int(mmdd[:2]), int(mmdd[3:])
    lines = [f"🌍 {m}월 {d}일, 그날의 하늘 (History Weather Atlas)", ""]
    for i, ev in enumerate(selected, start=1):
        w = ev["weather"]
        temp_part = (
            f"사료 원문 「{w['raw_text']}」 (기온 미측정)"
            if w["measurement"] == "documentary"
            else f"{w['label']} ({format_temp_display(w)})"
        )
        lines.append(f"{i}. [{ev['display_date']}] {ev['title']}")
        lines.append(f"   📍 {ev['location']['name']} · {temp_part} [{w['grade']}등급]")
        lines.append(f"   🔗 https://history-weather-atlas.pages.dev/{ev['mmdd']}/{ev['slug']}/")
        lines.append("")
    lines.append(f"전체 지도 보기 👉 https://history-weather-atlas.pages.dev/{mmdd}/")
    lines.append("#그날의하늘 #역사날씨 #한국사 #세계사")
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="그날의 하늘 — OG / SNS 2장 캐러셀 카드 렌더러")
    parser.add_argument("--mode", choices=("og", "sns"), required=True, help="og=경량 웹 OG, sns=1080×1350 2장 PNG")
    parser.add_argument("--date", type=str, default=None, help="대상 날짜 MM-DD (예: 03-01)")
    parser.add_argument("--all", action="store_true", help="모든 활성 날짜 렌더링 (--mode og 권장)")
    parser.add_argument("--format", choices=("jpg", "webp"), default="jpg", help="og 모드 출력 포맷 (기본 jpg)")
    parser.add_argument("--max-cards", type=int, default=4, help="sns 모드 일별 최대 사건 수 (기본 4)")
    parser.add_argument("--out-dir", type=Path, default=None, help="출력 루트 디렉토리 재정의")
    args = parser.parse_args()

    if not args.date and not args.all:
        print("❌ --date MM-DD 또는 --all 중 하나를 지정하세요.")
        return 1

    tokens = json.loads(TOKENS_PATH.read_text(encoding="utf-8"))
    day_files = (
        [DAYS_DIR / f"{args.date}.json"]
        if args.date
        else sorted(DAYS_DIR.glob("*.json"))
    )

    jobs: list[dict] = []
    captions: list[tuple[Path, str]] = []

    for df in day_files:
        if not df.is_file():
            print(f"⚠ 날짜 파일이 없습니다: {df}")
            continue
        mmdd = df.stem
        events = json.loads(df.read_text(encoding="utf-8"))

        if args.mode == "og":
            out_base = (args.out_dir or PUBLIC_CARDS_DIR) / mmdd
            out_base.mkdir(parents=True, exist_ok=True)
            for ev in events:
                out_file = out_base / f"{ev['slug']}-og.jpg"
                jobs.append({
                    "width": 1200,
                    "height": 630,
                    "type": "jpeg",
                    "quality": 82,
                    "outPath": str(out_file),
                    "html": render_slide1_html(ev, tokens, 1200, 630, compact_og=True),
                })
        else:
            # SNS mode: exclude sensitive events, cap at max_cards
            eligible = [e for e in events if not e.get("sensitive", False)][: args.max_cards]
            if not eligible:
                continue
            out_base = (args.out_dir or OUT_SNS_DIR) / mmdd
            out_base.mkdir(parents=True, exist_ok=True)
            for ev in eligible:
                jobs.append({
                    "width": 1080,
                    "height": 1350,
                    "type": "png",
                    "outPath": str(out_base / f"{ev['slug']}-slide1.png"),
                    "html": render_slide1_html(ev, tokens, 1080, 1350, compact_og=False),
                })
                jobs.append({
                    "width": 1080,
                    "height": 1350,
                    "type": "png",
                    "outPath": str(out_base / f"{ev['slug']}-slide2.png"),
                    "html": render_slide2_html(ev, tokens, 1080, 1350),
                })
            captions.append((out_base / "caption.txt", build_caption(mmdd, eligible)))

    print(f"🎨 Chromium 렌더링 시작 ({args.mode} 모드, 총 {len(jobs)}장)...")
    run_chromium_batch(jobs)
    if args.mode == "og" and args.format == "webp":
        convert_jpeg_to_webp_if_needed(jobs, want_webp=True)
    for cap_path, cap_text in captions:
        cap_path.write_text(cap_text, encoding="utf-8")

    total_kb = sum(Path(j["outPath"]).stat().st_size for j in jobs if Path(j["outPath"]).is_file()) / 1024
    print(f"✅ 렌더링 완료 — {len(jobs)}장 (총 {total_kb:.1f} KB, 장당 평균 {total_kb / max(1, len(jobs)):.1f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
