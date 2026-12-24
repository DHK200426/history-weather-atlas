# docs/ROADMAP.md — 마일스톤 체크리스트

> 각 마일스톤은 **완료 기준(acceptance criteria)** 을 통과해야 닫는다. 위에서부터 처리한다.
> 규칙은 [AGENTS.md](../AGENTS.md), 설계는 [SPEC.md](./SPEC.md) · [EVENT_EXTRACTION.md](./EVENT_EXTRACTION.md) 를 따른다.

---

## M0 — 블루프린트 ✅ (완료, 2026-12-24)

- [x] 제품 방향·UX·날씨 라우팅·신뢰도 규칙·정적 아키텍처·카드뉴스·수익화 설계 (`docs/SPEC.md`)
- [x] 사건 추출 파이프라인 5단계·소스·랭킹·경계 사례 (`docs/EVENT_EXTRACTION.md`)
- [x] 데이터 스택 레지스트리 (`docs/DATA_SOURCES.md`)
- [x] JSON Schema Draft 2020-12 (`data/events.schema.json`)
- [x] 검증된 실제 샘플 4건 (`data/events.sample.json`)
- [x] 표준 라이브러리 검증기 (`scripts/validate.py`) — 스키마 + 달력·등급·거리·출처 무결성
- [x] AI 협업 문서 (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`), `.gitignore`
- [x] `python3 scripts/validate.py` 통과, git `main` 초기 커밋

---

## M1 — 데이터 수집기 & 지오코딩

**목표**: 366일 각각의 후보 사건 풀을 만들고, 좌표·날짜를 고정한다.

- [ ] `scripts/fetch_onthisday.py` — 위키미디어 On This Day (`en`, `selected` + `events`) 366일 캐시 → `data/cache/onthisday/en/<MM-DD>.json`
- [ ] `scripts/fetch_wikidata.py` — SPARQL (`MONTH()/DAY()` 필터) 366일 캐시 → `data/cache/wikidata/<MM-DD>.json` (연락처 포함 User-Agent)
- [ ] `scripts/fetch_ko_wikipedia_day.py` — 한국어 위키백과 날짜 문서 366일 → 한국사 후보
- [ ] `scripts/fetch_korean_sources.py` — 승정원일기 일별 목록·실록 기사 링크 빌더, KMA XLS(15050689·15050690) 파싱, 기상기록집 PDF 색인
- [ ] 승정원일기 데이터셋(Zenodo 8382243) 수동 다운로드 파일을 `data/raw/` 에 두고 파싱 (`SJWilgi_Seoul_Weather_YR1623_1910.csv`), 라이선스 메모 기록
- [ ] `data/gazetteer.json` — 역사 지명 → 좌표 사전 (한양, 흥남, 京城, 지방 관아 등) + 수동 메모
- [ ] `scripts/geocode.py` — 좌표 우선순위(§EVENT_EXTRACTION 3.2) 적용, 기각 사유 기록
- [ ] `scripts/build_candidates.py` — 후보 레코드 병합(중복 제거) → `data/candidates/<MM-DD>.json`

**완료 기준**
- [ ] 12-24 · 11-09 두 날짜의 후보 파일이 각각 10건 이상, 한국사 후보 최소 1건 포함
- [ ] 모든 후보의 `lat`/`lon` 이 범위 안이고, 좌표 없는 후보는 `rejected`/`pending` 사유가 있음
- [ ] 366일 캐시 수집이 중단 후 재개 가능(캐시 재사용)
- [ ] 이메일·개인정보 없음, 비밀키 없음

## M2 — `MM-DD` 정적 스냅샷 빌더 + 날씨 보강

**목표**: 후보 → 검증된 사건 → 날씨 라우팅 → 공개 스냅샷 JSON.

- [ ] `scripts/weather/route.py` — SPEC §4 라우팅 표 구현 (ASOS → HadCET → SJW → ERA5 → 20CRv3 → 조선 사료 → 기상기록집)
- [ ] `scripts/weather/open_meteo.py` — Archive API 클라이언트, `timezone=` 적용, 원본 응답 캐시 `data/cache/weather/era5/`, 격자 중심 거리 계산
- [ ] `scripts/weather/haversine.py` — R=6371.0088, 소수 1자리
- [ ] ASOS(1904~) · HadCET(1772~) · 20CRv3(1806/1836~1939) 수집 경로 확보 (접근 방법은 M1 조사 후 확정)
- [ ] `scripts/build_snapshots.py` — `data/events/<MM-DD>.json` → `public/data/<MM-DD>.json` + `public/data/index.json`
- [ ] `scripts/validate.py --data public/data/<MM-DD>.json` 가 366일 모두 통과
- [ ] 랭킹 점수(§EVENT_EXTRACTION 3.4) 구현 + 하루 상한 적용

**완료 기준**
- [ ] `data/events.sample.json` 4건이 빌더로 재생성한 값과 일치 (출처 URL 로 재현 가능)
- [ ] 스냅샷 1개당 gzip 30KB 이하
- [ ] documentary 등급 사건에 수치가 들어간 경우 0건 (검증기 통과)
- [ ] 1495~1622 구간은 "날씨 없음"으로 정직하게 비어 있음

## M3 — 인터랙티브 세계지도 + 날짜 선택기 웹 UI

**목표**: 정적 사이트에서 날짜를 고르면 지도 핀과 카드가 뜬다.

- [ ] `web/index.html`, `web/styles.css`, `web/app.js`, `web/map.js` — 바닐라, 외부 CDN·폰트 0
- [ ] `web/data/world-110m.json` — Natural Earth 1:110m 육지 GeoJSON (퍼블릭 도메인) 단순화
- [ ] 날짜 선택기 (`MM-DD`, ◀ ▶, 오늘, 2월 29일), URL `/day/12-24/` 딥링크
- [ ] 지도: 등장방형 투영(equirectangular) SVG, 핀(조건 아이콘 + 등급 배지), 클러스터, 필터(시대/지역/등급)
- [ ] 카드 패널: 요약·장소·날씨 상세·거리 문구·사료 원문·출처 링크·검증일
- [ ] 빈 날짜 상태, 로딩 실패 상태("로컬 서버로 열어 주세요" 등), `aria-live`, 키보드 조작
- [ ] 366일 정적 페이지 생성기(`scripts/generate_day_pages.py`) + `sitemap.xml`·`robots.txt`
- [ ] Cloudflare Pages(또는 GitHub Pages) 배포 설정 문서

**완료 기준**
- [ ] `python3 -m http.server` 로 열어 JS 오류 0, 네트워크 요청은 정적 파일만
- [ ] 초기 JS ≤ 40KB(gzip), 지도 JSON ≤ 150KB(gzip)
- [ ] 키보드만으로 날짜 선택 → 핀 → 카드 열기 가능
- [ ] 모바일 폭(360px)에서 가로 스크롤 없음

## M4 — 매일 `1080×1350` 카드뉴스 자동 생성 → X · 인스타그램

**목표**: 매일 KST 06:00, 그날의 카드 3~4장이 자동 생성·발행된다.

- [ ] `templates/card.html` + `scripts/render_cards.py` (헤드리스 Chromium, 1080×1350 캡처)
- [ ] 한글 폰트 저장소 동봉 (Noto Sans KR / Noto Serif KR, OFL) — 깨진 글자 0
- [ ] `cardTone` → 팔레트 10종, `conditionCode` → 아이콘, 사료 등급은 한자 인장(`雨`) 표시
- [ ] `scripts/select_cards.py` — 랭킹 상위 3~4개 + 한국사 최소 1 + 지리 다양성 + 민감 사건 제외
- [ ] 캡션 생성 (`caption.txt`) — 출처 링크 + 그날 페이지 링크 + 등급 표기
- [ ] GitHub Actions: 매일 UTC 21:00 (`0 21 * * *`) 실행, 산출물 아티팩트/커밋
- [ ] X API v2 · Instagram Graph API 발행 스크립트 (토큰은 GitHub Secrets 만) — 초기에는 사람 검수 후 발행
- [ ] 샘플 4건으로 카드 4장 렌더링 + 시각 검수 (오버플로·글자 깨짐 0)

**완료 기준**
- [ ] `data/events.sample.json` → PNG 4장이 렌더링되고, 등급 C 카드에 °C 숫자가 없음
- [ ] 모든 카드에 출처·등급 배지·`그날의 하늘` 마크가 들어감
- [ ] 발행 실패 시 알림(또는 이슈 생성)하고 다음 날 실행을 막지 않음

## M5 — 생일·기념일 생성기, SEO 아카이브, 영어판

- [ ] `MM-DD` 생일·기념일 카드 생성기 (무상태 URL, 개인정보 미저장)
- [ ] `/event/{id}/` 개별 사건 페이지 + JSON-LD (`Article`, `Dataset`), 날짜 페이지 내부 링크
- [ ] 검색 유입 분석·개선 (Search Console)
- [ ] 영어판: 스키마에 `titleEn`·`summaryEn`(또는 별도 en 파일), `/en/` 라우트, `hreflang`
- [ ] 광고·스폰서 슬롯(흐름 밖), 개인정보처리방침·쿠키 동의 문구
- [ ] 콘텐츠 50건 이상에서 광고 신청 검토

**완료 기준**
- [ ] 생일 카드가 URL 만으로 재현되고 서버에 아무것도 저장하지 않음
- [ ] `sitemap.xml` 에 모든 날짜·사건 페이지가 들어감
- [ ] 영어판 페이지에서 한국어 데이터와 같은 수치·등급이 유지됨

---

## 다음 AI 에이전트를 위한 시작점

1. `AGENTS.md` → `docs/SPEC.md` → `docs/EVENT_EXTRACTION.md` → 이 문서 순서로 읽는다.
2. **M1 첫 작업**: `scripts/fetch_wikidata.py` 와 `scripts/fetch_onthisday.py` 부터 만든다. 둘 다 캐시 파일을 남기고, `data/candidates/12-24.json` · `data/candidates/11-09.json` 을 산출해 보여 준다.
3. 막히면 [DATA_SOURCES.md](./DATA_SOURCES.md) 의 "확인" 열과 "실측 메모"를 먼저 본다(예: `ko` On This Day 피드 빈 응답, Zenodo 403, Wikidata UA 요구).
4. 변경 후에는 항상 `python3 scripts/validate.py` 를 돌리고 결과를 커밋 메시지·보고에 남긴다.
