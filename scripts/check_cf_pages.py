#!/usr/bin/env python3
"""Cloudflare Pages 정적 배포 산출물(dist/) 검증기 — 표준 라이브러리 전용.

점검 항목:
  1. dist/_headers, dist/404.html, dist/og-default.png 존재 여부
  2. Cloudflare Pages 단일 파일 크기 상한(25 MiB = 26,214,400 bytes) 초과 파일 0건
  3. 빌드된 모든 HTML 페이지의 og:image, og:url 이 절대 https:// URL 인지 검증
     - 공유 미리보기(og:image)는 /og-default.png 단일 폴백인지 확인
     - 존재하지 않는 /cards/... 링크가 HTML에 0건인지 확인
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
MAX_FILE_BYTES = 25 * 1024 * 1024  # Cloudflare Pages 25 MiB hard limit
WARN_FILE_BYTES = 5 * 1024 * 1024  # 5 MiB soft budget warning

OG_IMAGE_RE = re.compile(r'<meta\s+property="og:image"\s+content="([^"]+)"', re.I)
OG_URL_RE = re.compile(r'<meta\s+property="og:url"\s+content="([^"]+)"', re.I)


def main() -> int:
    if not DIST_DIR.exists():
        print("❌ dist/ 디렉토리가 없습니다. 먼저 npm run build 를 실행하세요.")
        return 1

    errors: list[str] = []
    warnings: list[str] = []

    for required in ("_headers", "404.html", "og-default.png", "data/ko/index.json"):
        if not (DIST_DIR / required).is_file():
            errors.append(f"필수 배포 파일 누락: dist/{required}")

    largest_file: tuple[int, Path] = (0, DIST_DIR)
    total_files = 0
    total_bytes = 0
    html_checked = 0
    card_files = 0
    card_bytes = 0

    for file_path in sorted(DIST_DIR.rglob("*")):
        if not file_path.is_file():
            continue
        total_files += 1
        size = file_path.stat().st_size
        total_bytes += size
        if size > largest_file[0]:
            largest_file = (size, file_path)

        rel = file_path.relative_to(DIST_DIR)
        if str(rel).startswith("cards/"):
            card_files += 1
            card_bytes += size
        if size > MAX_FILE_BYTES:
            errors.append(f"Cloudflare Pages 25MiB 제한 초과: dist/{rel} ({size / (1024*1024):.2f} MiB)")
        elif size > WARN_FILE_BYTES:
            warnings.append(f"대용량 정적 자산 주의 (>5MiB): dist/{rel} ({size / (1024*1024):.2f} MiB)")

        if file_path.suffix == ".html":
            html_checked += 1
            html = file_path.read_text(encoding="utf-8")
            m_img = OG_IMAGE_RE.search(html)
            m_url = OG_URL_RE.search(html)
            if not m_img or not m_img.group(1).startswith("https://"):
                errors.append(f"dist/{rel}: og:image 가 절대 https:// URL 이 아닙니다 ({m_img.group(1) if m_img else 'missing'})")
            elif not m_img.group(1).endswith("/og-default.png"):
                errors.append(f"dist/{rel}: og:image 가 /og-default.png 단일 폴백이 아닙니다 ({m_img.group(1)})")
            if "/cards/" in html:
                errors.append(f"dist/{rel}: 존재하지 않는 /cards/ 링크가 남아 있습니다")
            if not m_url or not m_url.group(1).startswith("https://"):
                errors.append(f"dist/{rel}: og:url 이 절대 https:// URL 이 아닙니다 ({m_url.group(1) if m_url else 'missing'})")

    if errors:
        print(f"❌ Cloudflare Pages 배포 검증 실패 ({len(errors)}건)")
        for e in errors:
            print(f"   - {e}")
        return 1

    largest_rel = largest_file[1].relative_to(DIST_DIR)
    print(f"✅ Cloudflare Pages 배포 검증 통과 (dist/)")
    print(f"   총 파일: {total_files}개 / 합계 {total_bytes / 1024:.1f} KB")
    print(f"   최대 단일 파일: dist/{largest_rel} ({largest_file[0] / 1024:.1f} KB / 한도 25,600 KB)")
    if card_files > 0:
        print(f"   OG 카드 이미지: {card_files}장 / {card_bytes / 1024:.1f} KB (평균 {card_bytes / card_files / 1024:.1f} KB/장)")
    print(f"   절대 URL OG 메타 검증: HTML {html_checked}개 페이지 모두 통과")
    for w in warnings:
        print(f"   ⚠ {w}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
