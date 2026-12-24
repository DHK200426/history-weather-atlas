#!/usr/bin/env python3
"""그날의 하늘 — 2단계 통합 실행기 (Event-First → Weather-Second).

1단계: `scripts/collect_important_events.py` (날짜별 중요 역사 사건 먼저 선정)
2단계: `scripts/attach_weather.py`           (선정된 사건의 실제 역사 기상 매칭)

사용법:
  python3 scripts/collect_events.py --days 01-01,03-01,05-08,06-06,07-04,07-14,08-15,10-09,11-09,12-24
  python3 scripts/collect_events.py --range 01-01:01-31
  python3 scripts/collect_events.py --all --target-per-day 4
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    parser = argparse.ArgumentParser(
        description="그날의 하늘 2단계 파이프라인 (1단계 중요 사건 선정 → 2단계 실제 기상 매칭)"
    )
    parser.add_argument("--days", type=str, default=None, help="쉼표 구분 MM-DD")
    parser.add_argument("--range", type=str, default=None, help="MM-DD:MM-DD 범위")
    parser.add_argument("--all", action="store_true", help="366일 전체 수집")
    parser.add_argument("--target-per-day", type=int, default=4, help="날짜당 기상 매칭 목표 건수")
    parser.add_argument("--delay", type=float, default=0.12, help="API 딜레이(초)")
    parser.add_argument("--fresh", action="store_true", help="1단계 기존 목록 무시하고 새로 수집")
    args = parser.parse_args()

    step1 = [sys.executable, str(ROOT / "scripts" / "collect_important_events.py"), "--delay", str(args.delay)]
    if args.all:
        step1.append("--all")
    elif args.range:
        step1.extend(["--range", args.range])
    elif args.days:
        step1.extend(["--days", args.days])
    if args.fresh:
        step1.append("--fresh")

    step2 = [
        sys.executable,
        str(ROOT / "scripts" / "attach_weather.py"),
        "--target-per-day", str(args.target_per_day),
        "--delay", str(args.delay),
    ]

    r1 = subprocess.run(step1, check=False)
    if r1.returncode != 0:
        return r1.returncode
    r2 = subprocess.run(step2, check=False)
    return r2.returncode


if __name__ == "__main__":
    sys.exit(main())
