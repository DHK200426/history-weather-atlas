# 데이터 배치 구축 & 카드 렌더 파이프라인 가이드 (Event-First → Weather-Second)

> **순서 원칙:** 날씨를 먼저 보지 않고 **① 그날그날의 중요한 역사 사건을 먼저 찾고(`important_events.json`)**, **② 선정된 사건의 날짜·장소에 맞는 실제 역사 기상을 나중에 찾아 결합(`raw_events.json`)**합니다.

---

## 1. 일회성 배치 파이프라인 (4단계)

### ① 1단계 — 날짜별 중요 역사 사건 먼저 수집 (`scripts/collect_important_events.py`)
- **기상 API 호출 0회** — 오직 역사적 중요도로만 날짜별 대표 사건을 뽑아 `data/important_events.json`에 저장합니다.
- **세계사:** Wikimedia On This Day (`selected` 큐레이션 우선 + `events`)에서 국가·전쟁 전체 문서가 아닌 **사건 고유 문서**를 식별하고, **Wikidata `sitelinks`(다국어 등재 수)** + 한국어 위키백과 문서 존재 여부로 순위를 매깁니다.
- **한국사:** 한국어 위키백과 `M월 D일` 사건 항목에서 핵심 사건 문서를 추출해 **Wikidata `sitelinks` + 한국어 위키백과 본문 분량 + 역사 핵심 키워드**로 순위를 매깁니다.
- **엄격한 제외 규칙:** 항공기 추락, 일반 범죄·살인, 기업 창립·상장, 예능·음반·단순 스포츠 경기 등은 1단계에서 원천 차단합니다.

```bash
# 대표 역사일 테스트 수집 (13일)
python3 scripts/collect_important_events.py

# 특정 날짜 / 범위 / 366일 전체
python3 scripts/collect_important_events.py --days 01-01,03-01,05-08,06-06,07-04,07-14,08-15,10-09,11-09,12-24
python3 scripts/collect_important_events.py --range 01-01:03-31
python3 scripts/collect_important_events.py --all
```

### ② 2단계 — 선정된 사건에 실제 역사 기상 매칭 (`scripts/attach_weather.py`)
- 1단계가 만든 `data/important_events.json`을 중요도 순으로 읽어 해당 `(solar_year, mmdd, lat, lng)`의 실제 역사 기상을 조회·결합해 `data/raw_events.json`을 생성합니다.
- **기상 라우팅 우선순위 (지어낸 수치 0건):**
  1. `S`등급 (`instrumental`): NOAA GHCN-Daily 관측소 (≤50km)
  2. `S`등급 (`instrumental`): Met Office HadCET (1772~, 영국 중부 ≤50km)
  3. `A`등급 (`reanalysis`): Open-Meteo Copernicus ERA5 (1940~현재, ≤50km)
  4. `B`등급 (`reanalysis`): NOAA 20CRv3 via UCAR RDA THREDDS NCSS (1836~1939, ≤100km)
- 자동 계측·재분석 범위 밖(1836년 이전 등)의 중요 사건은 수치를 지어내지 않고 `data/weather_unmatched_report.json`에 사료 검토 대상으로 기록합니다.

```bash
python3 scripts/attach_weather.py --target-per-day 4

# 1단계 + 2단계 한 번에 실행
python3 scripts/collect_events.py --days 03-01,05-08,07-04,07-14,10-09
```

### ③ 한국어 에디토리얼 배치 생성 (`scripts/generate_editorial.py`)
- `data/raw_events.json` → `data/events_enriched.json` (Unified Schema v2)
- 1단계에서 함께 가져온 한국어 위키백과 제목·요약과 2단계 실제 기상 수치만으로 자연스러운 한국어 해설을 생성합니다. (`OPENAI_API_KEY`가 있을 때 `--llm`으로 1회성 윤문 가능)

```bash
python3 scripts/generate_editorial.py
```

### ④ 스냅샷 분할 & 검증 (`scripts/build_snapshots.py`)
- 수동 검수 플래그십(`data/events.sample.json`) + `data/events/*.json` + 배치(`data/events_enriched.json`)를 병합·검증해 `public/data/ko/days/{MM-DD}.json`과 `index.json`으로 분할합니다.

```bash
npm run build:data
```

---

## 2. 배포 용량 최적화 카드 렌더러 (`scripts/render.py`)

```bash
# [웹 OG용 경량 이미지] 1200×630 JPEG/WebP → public/cards/{MM-DD}/{slug}-og.jpg
python3 scripts/render.py --mode og --all --format jpg

# [SNS 3장 캐러셀 고화질 PNG + caption.txt] 1080×1350 → out/cards/{MM-DD}/{slug}/
# - archivalPhoto.verified === true 실제 PD/CC 사진이 있으면 3장(01-weather / 02-photo / 03-story)
# - 검증된 사진이 없으면 자동으로 2장 세트(01-weather / 02-story)로 폴백
# - 같은 폴더에 X용 짧은 훅 + 인스타용 3~4줄 설명 + 출처 + 해시태그를 담은 caption.txt 함께 생성
# - public/data/ko/days/{MM-DD}.json 또는 data/curated/{MM-DD}.json 직접 지원 (--source auto|public|curated, --input)
python3 scripts/render.py --mode sns --date 12-24
python3 scripts/render.py --mode sns --date 12-24 --source curated
python3 scripts/render.py --mode sns --date 01-02 --source curated

# 일일 자동 회전 시 민감 사건(sensitive: true)을 제외하려면 --exclude-sensitive 사용
# (미지정 시 자극적 문구 없이 차분한 추모·기록 톤으로 렌더링)
python3 scripts/render.py --mode sns --date 12-24 --source curated --exclude-sensitive
```

---

## 3. 정적 빌드 및 Cloudflare Pages 검증

```bash
npm run build:pages
```
