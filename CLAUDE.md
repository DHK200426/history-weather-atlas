# CLAUDE.md

이 저장소의 작업 규칙은 **[AGENTS.md](./AGENTS.md)** 한 곳에 모여 있습니다. 작업을 시작하기 전에 꼭 읽어 주세요.

- 협업 규칙 · 데이터 정직성 규칙 · 스키마 계약 · 등급/거리 규칙 · 빌드 태스크: [AGENTS.md](./AGENTS.md)
- 제품 방향 · UX · 날씨 라우팅 · 공간 신뢰도 · 정적 아키텍처 · 카드뉴스 · 수익화: [docs/SPEC.md](./docs/SPEC.md)
- 사건 추출 파이프라인 5단계 · 소스 · 랭킹 · 실패 모드: [docs/EVENT_EXTRACTION.md](./docs/EVENT_EXTRACTION.md)
- 데이터 소스 레지스트리: [docs/DATA_SOURCES.md](./docs/DATA_SOURCES.md)
- 마일스톤 체크리스트: [docs/ROADMAP.md](./docs/ROADMAP.md)

필수 확인: 커밋 전 `python3 scripts/validate.py` 통과 · 지어낸 수치·날짜 금지 · 등급(S/A/B/C)과 거리 계약 · `id` 불변 · 의존성 0 · 개인정보 금지.

현재 상태: **366일 아카이브 운영 단계** — `data/curated/MM-DD.json` 366일(1,223건)이 단일 원천이고, `python3 scripts/build_snapshots.py` 로 `public/data/ko/` 스냅샷을 재빌드하며 Astro 웹 앱(`src/`)이 이를 사용합니다. 검증은 `python3 scripts/validate.py`(기본값: `data/curated`). 공유 미리보기는 `public/og-default.png` 단일 폴백입니다.
