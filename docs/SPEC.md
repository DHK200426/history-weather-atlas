# docs/SPEC.md — 제품 방향 & 아키텍처 블루프린트

> 상태: **블루프린트(설계 확정본 v0.1, 2026-12-24)**
> 이 문서는 "무엇을 왜 이렇게 만드는가"를 정리한 결정 기록입니다. 데이터 정직성 규칙은 [AGENTS.md](../AGENTS.md), 사건 추출 설계는 [EVENT_EXTRACTION.md](./EVENT_EXTRACTION.md), 데이터 출처 상세는 [DATA_SOURCES.md](./DATA_SOURCES.md), 마일스톤은 [ROADMAP.md](./ROADMAP.md)를 봅니다.

---

## 1. 제품 개요와 타깃

- **한 줄 정의**: 날짜(`MM-DD`) 하나를 고르면, 세계 지도 위에 그날 일어난 역사적 사건이 정확한 좌표로 뜨고 — 그 자리의 그날 날씨가 실제 데이터(관측·재분석·사료)로 붙는 **역사 날씨 아틀라스**.
- **콘텐츠 단위**: `(사건 · 날짜 · 장소 좌표 · 그날 그곳의 날씨 · 신뢰도 등급 · 출처)` 묶음 1개 = 지도 핀 1개 = 카드 1장.
- **타깃 사용자**: 한국어 사용자. 역사 덕후, 교사·학생, "그날의 날씨"를 궁금해하는 사람, 생일·기념일을 검색하는 사람.
- **핵심 가치**: ① 지도 위에서 한눈에 보는 세계사·한국사 ② **지어내지 않은** 날씨(숫자가 없으면 없다고 말함) ③ 2,000년 다층 데이터 ④ 매일 공유되는 카드뉴스.
- **비목표(당장은)**: 로그인·커뮤니티·DB·서버 API·실시간 예보. 모두 서버 0원 정적으로 돈다.

---

## 2. 핵심 UX 루프 — 날짜 선택 → 지도 핀 → 카드

1. **진입**: 첫 화면은 어두운 에디토리얼 세계지도 + 달력/날짜 선택기. 기본값은 **오늘(KST)의 `MM-DD`**.
2. **날짜 선택**: `MM-DD` 선택(월·일). 보조 동작: `◀ ▶` 하루 전/후, "오늘" 버튼, 연도가 아니라 **월·일**만 고른다는 점을 명확히 안내. 2월 29일도 유효한 날짜다(사건이 있는 날만 핀 표시).
3. **핀 표시**: 그 날짜의 사건 핀이 좌표에 뜬다. 핀은 ① 시대/지역 색(한국사 vs 세계사) ② 날씨 아이콘(`conditionCode`) ③ **신뢰도 배지**(`S/A/B/C`)를 단다. 핀이 밀집하면 클러스터로 묶고, 클릭 시 목록이 펼쳐진다.
4. **필터**: 시대(한국사/세계사, 세부 시대), 등급(S~C) 토글. 필터 상태는 URL 쿼리에 반영한다(`?d=12-24&era=joseon`).
5. **핀 클릭 → 카드 패널**: 오른쪽(모바일은 바텀시트)에 카드가 열린다.
   - 제목(`titleKo`), 요약(`summaryKo`), 장소(`placeName`), 날짜(`dateDisplay`)
   - **날씨 블록**: 등급 배지 + 조건 라벨 + (있으면) 최저/최고/강수/최대 풍속 + 격자·관측소 거리 문구. 사료 등급이면 **원문(`rawText`)** 과 "기온 수치 없음(사료의 정성 기록)" 표기.
   - 출처 링크(`eventSourceUrl`, `weather.sourceUrl`)와 확인일(`verifiedDate`)
   - 태그
6. **공유·이동**: 카드 공유 링크(정적 URL), "이 날짜 카드뉴스로 보기", 전/후 날짜 이동.
7. **빈 날짜**: 핀이 없으면 빈 화면 대신 "이 날짜에는 아직 검증된 사건이 없습니다"와 가까운 날짜 링크를 보여 준다 (거짓 데이터로 채우지 않는다).

### 2.1 URL 설계 (SEO 포함)

- 지도: `/day/12-24/` (정적 HTML, JS 가 지도와 핀을 렌더링) — 없으면 `/?d=12-24` 로 리다이렉트.
- 개별 사건(선택): `/event/{id}/`.
- 모든 날짜 페이지는 같은 템플릿을 쓰고, 크롤러에게는 요약 텍스트(핀 목록의 `titleKo`·`summaryKo` 요약)를 정적으로 넣어 준다.

---

## 3. 화면 구성

| 영역 | 내용 |
|---|---|
| 상단 바 | 로고(`그날의 하늘`), 날짜 선택기(`MM-DD`), ◀ ▶ / 오늘 버튼, 한국사·세계사 토글 |
| 지도 | 등장방형 투영(equirectangular) 세계지도, 어두운 팔레트, 육지/바다 대비, 한국·동아시아도 같은 축척(별도 확대 인셋 선택) |
| 핀 | 조건 아이콘 + 등급 문자 배지 + (선택) 기온 숫자. 사료 등급은 숫자 대신 문양/글자 표시 |
| 카드 패널 | §2-5 참고. 데스크톱은 우측 420px, 모바일은 하단 시트 |
| 하단 | 출처 표기(데이터별 라이선스), "오늘의 카드뉴스" 링크, 소개 |

**날씨 아이콘 코드**(`conditionCode`): `clear`, `partly-cloudy`, `overcast`, `fog`, `drizzle`, `rain`, `heavy-rain`, `shower`, `snow`, `sleet`, `wind`, `thunderstorm`, `hot`, `cold`, `unknown`.

**시대 코드와 배지 문구 매핑**

| `era` | 배지 문구 | `solarYear` 범위 |
|---|---|---|
| `three-kingdoms` | 한국사 · 삼국~남북국 | ≤ 918 |
| `goryeo` | 한국사 · 고려 | 918 ~ 1392 |
| `joseon` | 한국사 · 조선 | 1392 ~ 1897 |
| `korean-modern` | 한국사 · 근현대 | ≥ 1897 |
| `world-ancient` | 세계사 · 고대 | ≤ 500 |
| `world-medieval` | 세계사 · 중세 | 500 ~ 1500 |
| `world-modern` | 세계사 · 근현대 | ≥ 1500 |

(`region` 은 `korea` / `world` 두 값. `era` 와 어긋날 수 없고, 검증기가 확인한다.)

---

## 4. 멀티 시대 날씨 라우팅

사건의 `(solarYear, lat, lon)` 을 보고 **그 시대·지역을 실제로 덮는 데이터셋**을 찾는 결정적 함수다. 위에서부터 먼저 맞는 규칙을 쓴다.

| 순위 | 조건 | 데이터셋 | 등급 | 산출 |
|---|---|---|---|---|
| 1 | `1904 ≤ solarYear`, 한국, 가장 가까운 KMA ASOS 지점 ≤ 50km | 기상청 ASOS 일자료 (`apihub.kma.go.kr`) | **S** (instrumental) | 일 최저/최고기온, 강수량, (있으면) 최대 풍속·평균 풍속 |
| 2 | `1772 ≤ solarYear`, 영국 중부(HadCET) 반경 ≤ 50km | Met Office HadCET 일평균 | **S** (instrumental) | 일 평균 기온만(최저/최고 없음 → null) |
| 3 | `1623 ≤ solarYear ≤ 1910`, 한양(서울 역사 도심 37.566, 126.978) 반경 ≤ 30km | 승정원일기 288년 데이터셋 + `sjw.history.go.kr` 원문 | **S** (documentary) | 정성 분류(Sunny/Cloudy/Rainy/Snow/Wind) + 원문, 수치 null |
| 4 | `1940 ≤ solarYear`, 전 세계 | Open-Meteo Historical API (ERA5 재분석) | **A** | 일 WMO 코드, 최저/최고, 강수, (눈), 최대 풍속 |
| 5 | `1806 ≤ solarYear ≤ 1939`, 전 세계 | NOAA 20CRv3 재분석 | **B** | 일 최저/최고(가능하면 강수·풍속), 거친 격자 안내 |
| 6 | `1392 ≤ solarYear ≤ 1494`, 한국 | 기상청 조선왕조실록 기상기록 XLS · 각사등록 XLS · K-water 측우기 강우량 | **C** (documentary) | 정성 기록, 측우기 강수(있으면 별도 표기), 수치 null |
| 7 | `BC 57 ≤ solarYear ≤ 1392`, 한국 | 기상청 기상기록집 PDF (삼국사기·삼국유사·고려사) | **C** (documentary) | 정성 기록만 |
| 8 | 어디에도 안 맞음 | — | — | **날씨 핀으로 싣지 않는다** ("기록 없음"). 수치·문구를 지어내지 않는다 |

### 4.1 알려진 빈 구간

- **1495 ~ 1622 (조선 중기)**: 현재 확보한 소스(실록 기상기록 1392~1494, 승정원일기 데이터셋 1623~1910) 사이에 128년 공백이 있다. M1에서 실록 기상기록의 실제 연도 범위와 `각사등록` 연도 범위를 확인해 메운다. 메우기 전까지는 이 구간 사건에 날씨를 붙이지 않는다.
- **1904년 이전 한국 지방**: ASOS 이전, 한양 밖 지방은 사료(각사등록 등)가 있을 때만 **C**. 없으면 날씨 없음.
- **1911 ~ 1939 한국(서울 밖)**: ASOS 지점이 50km 안에 있으면 S, 아니면 20CRv3 B(격자 거리 표시).

### 4.2 라우팅 절차 (의사코드)

```
route(event):
  y, lat, lon = event.solarYear, event.lat, event.lon

  if y >= 1904 and in_korea(lat, lon):
      st = nearest_asos_station(lat, lon)
      if st and haversine(lat, lon, st) <= 50: return ASOS(st)

  if y >= 1772 and in_hadcet_region(lat, lon):
      site = nearest_hadcet_site(lat, lon)
      if haversine(lat, lon, site) <= 50: return HADCET(site)

  if 1623 <= y <= 1910 and haversine(lat, lon, HANYANG) <= 30:
      rec = sjw_dataset.lookup(solar_date(y, event.monthDay), place="Seoul")
      if rec: return SJW(rec, raw_text=lookup_original(event))

  if y >= 1940: return ERA5(lat, lon, event.solar_date)
  if 1806 <= y <= 1939: return 20CRv3(lat, lon, event.solar_date)
  if 1392 <= y <= 1494 and in_korea(lat, lon):
      rec = joseon_sources.lookup(event)
      if rec: return JOSEON_DOC(rec)
  if -57 <= y <= 1392 and in_korea(lat, lon):
      rec = kma_record_book.lookup(event)
      if rec: return GASANG_RECORD(rec)

  return NO_DATA
```

- `haversine` 은 지구 반지름 6371.0088km 의 구면 거리. 결과는 소수 1자리로 반올림해 `stationDistanceKm` 에 저장한다.
- 날짜 기준은 **사건이 일어난 장소의 현지 날짜**다. ERA5 호출 시 `timezone=` 에 그 장소의 IANA 시간대를 넣어 일별 집계가 현지 자정 기준이 되게 한다.
- 재분석·관측 API 가 돌려준 **격자 중심 좌표**가 요청 좌표와 다르면, 격자 중심과의 거리를 `stationDistanceKm` 으로 쓴다.

---

## 5. 공간 신뢰도 & 거리 규칙

사용자가 짚은 가장 중요한 문제: **사건 장소와 관측/격자 지점이 다르면 그 숫자는 그 장소의 날씨가 아니다.** 그래서 모든 핀·카드에 등급 배지를 붙이고, 거리를 검증한다.

| 등급 | 이름 | 의미 | 숫자 표시 | 배지 예시 |
|---|---|---|---|---|
| **S** | `observed_station` | 관측소 실측 또는 한양 승정원일기 직접 기록 | 실측이면 표시, 사료면 없음 | `S · 서울 ASOS 12km` / `S · 승정원일기(한양)` |
| **A** | `reanalysis_era5` | ERA5 재분석(~25km 격자) | 표시 + 격자 거리 | `A · ERA5 격자 5.1km` |
| **B** | `reanalysis_20cr` | 20CRv3 재분석(~75km 격자) | 표시 + 거친 격자·오차 안내 | `B · 20CRv3 격자 41km (오차 큼)` |
| **C** | `historical_record_only` | 사료의 정성 기록만 | **숫자 없음(null)** | `C · 조선왕조실록 기상기록` |

### 5.1 거리 상한과 강등 규칙

| measurement / tier | `stationDistanceKm` | 상한 | 초과 시 |
|---|---|---|---|
| instrumental · S | 필수 | ≤ 50km | 계측 수치를 싣지 않는다 → 사료가 있으면 C, 없으면 핀 제외 |
| reanalysis · A | 필수 (격자 중심) | ≤ 50km | 등급을 B 처리하거나 수치 비움(카드에 "격자 거리 큼") |
| reanalysis · B | 필수 (격자 중심) | ≤ 100km | 수치 비움 → 사료 있으면 C, 없으면 핀 제외 |
| documentary · S/C | null 허용 | — | — |

추가 규칙:

1. **국지 현상 주의**: 소나기·안개·뇌우·돌풍 같은 국지 현상은 25km 격자(ERA5)·75km 격자(20CRv3)가 평균해 버린다. 등급 A/B 카드에서 `heavy-rain`·`fog`·`thunderstorm` 이면 "격자 평균값 — 국지 차이 가능" 문구를 반드시 붙인다. 사료(원문)가 있으면 사료를 우선한다.
2. **해상 사건**: ERA5 는 해상 격자도 제공한다. 해상 사건은 A 로 싣되 카드에 "해상 격자" 표기를 붙인다. 1940년 이전 해상 사건은 사료가 없으면 싣지 않는다.
3. **50km 를 넘는 관측소 값 재사용 금지**: 예를 들어 부산 사건에 서울 ASOS 값을 붙이지 않는다.
4. **반올림**: `stationDistanceKm` 은 소수 1자리. 카드 표기에도 "약" 또는 거리 숫자를 그대로 노출한다.

### 5.2 샘플 4건에 적용한 결과

| 사건 | 요청 좌표 | 데이터 | 격자 중심 | 거리 | 등급 |
|---|---|---|---|---|---|
| 1950-12-24 흥남 | 39.83, 127.62 | ERA5 | 39.8243, 127.6045 | 1.5km | A |
| 1944-12-24 바스토뉴 | 50.00, 5.72 | ERA5 | 50.0176, 5.6545 | 5.1km | A |
| 1989-11-09 베를린 | 52.52, 13.41 | ERA5 | 52.5483, 13.4078 | 3.2km | A |
| 1724 음력 12-16 한양 | 37.5712, 127.0095 | 승정원일기 원문 | — | — | S (documentary) |

---

## 6. 데이터 모델과 저장소 진화

- **계약**: [data/events.schema.json](../data/events.schema.json) — 최상위는 사건 배열. 필드 설명은 스키마의 `description` 과 [AGENTS.md §2](../AGENTS.md) 표.
- **현재**: `data/events.sample.json` (4건).
- **M1/M2 에서 도입할 레이아웃**:

```
data/
├── events.schema.json          # 계약 (현재)
├── events.sample.json          # 샘플 (현재)
├── events/<MM-DD>.json          # 검증된 사건 원천 (날짜별 배열, 스키마 동일)  ← M1
├── candidates/<MM-DD>.json      # 수집기 1단계 후보 풀 (검수 전)              ← M1
└── cache/weather/<source>/...   # API 응답 원본 캐시 (재현·감사용)            ← M2
public/data/
├── <MM-DD>.json                 # 공개 스냅샷 (사건 + 날씨, 랭킹 순)          ← M2
├── index.json                   # 366일 요약 (핀 수, 대표 제목)               ← M2
└── on-this-day.json             # '오늘' 기본 로딩용 (index + 오늘 스냅샷)
```

- 각 `public/data/<MM-DD>.json` 은 그 날짜의 배열(랭킹 점수 내림차순). 정적 호스팅에서 날짜 하나당 요청 1번.
- **검증은 모든 사건 파일에 대해 `python3 scripts/validate.py --data <path>` 로 통과해야 한다.** 날씨 캐시가 있으면 `sourceUrl` 로 언제든 재현할 수 있어야 한다.

---

## 7. 정적 아키텍처 — 서버 0원 (v2 확정)

| 층 | 선택 | 이유 |
|---|---|---|
| 호스팅 | Cloudflare Pages | 무료, 전 세계 CDN, 정적 에셋 + 사전 생성 PNG 포함 |
| 프론트엔드 | **Astro (SSG) + Preact + TypeScript + Tailwind CSS** | 날짜별(`/{mmdd}`)·사건별(`/{mmdd}/{slug}`) 정적 HTML 및 동적 `og:image` 사전 생성 |
| 지도 | **MapLibre GL JS + OpenFreeMap 무료 벡터 타일** (추후 Protomaps PMTiles 교체 가능 구조) | 다크 에디토리얼 커스텀 스타일(도로·POI 제거), 네이티브 클러스터링(`cluster: true`), `flyTo` 동기화 |
| 디자인 토큰 | `shared/theme-tokens.json` (SSOT) | 웹 UI 와 `scripts/render.py` 가 동일한 하늘 그라데이션·파티클·등급·낙관 토큰 공유 |
| 데이터 | 2단 분할 정적 JSON (`public/data/{lang}/index.json`, `public/data/{lang}/days/{MM-DD}.json`) | DB 없이 날짜당 1 fetch, 비대칭 다국어(`scope: global \| kr_only`) 격리 |
| 수집·빌드 | Python 3 (`scripts/validate.py` 표준 라이브러리 0-의존성) + `scripts/render.py` | 1080×1350 2장 캐러셀 PNG 사전 생성 |
| 수익/운영 | 광고 없음 · 절제된 후원 링크(About 모달 및 2장 하단) | 에디토리얼 몰입감 유지, 서버비 0원 |

- **성능 예산**: 초기 JS ≤ 40KB(gzip), 지도 GeoJSON ≤ 150KB(gzip), 날짜 스냅샷 ≤ 30KB(gzip). 외부 폰트·CDN 요청 0.
- **접근성**: 날짜 선택기·핀·카드는 키보드로 이동 가능, 등급은 색만으로 구분하지 않고 문자(S/A/B/C)를 함께 표시, `aria-live` 로 카드 변경 알림, `prefers-reduced-motion` 존중.
- **오프라인/저속**: 스냅샷은 `Cache-Control: public, max-age=3600` 수준으로 캐시. 날짜 전환 시 이전/다음 날짜를 미리 받아 둔다.

---

## 8. 데일리 카드뉴스 자동화 (1080×1350 → X · Instagram)

- **트리거**: 매일 KST 06:00 (GitHub Actions cron: UTC 21:00 `0 21 * * *`). 그날의 `MM-DD` 스냅샷에서 카드 3~4장을 고른다.
- **선정 규칙**: 랭킹 점수 상위(§EVENT_EXTRACTION §4) + ① 한국사 최소 1장(있으면) ② 지리적 다양성(500km 이내 중복 회피) ③ 시대 균형 ④ 민감·비극 사건은 카드뉴스에서 제외하거나 별도 톤.
- **렌더링**: `templates/card.html` + `render.py`(M4). 1080×1350px 세로. ① 상단: 날짜 pill, 시대 배지, `01 / 04` ② 가운데: 날씨 아이콘과 큰 숫자(계측·재분석) 또는 한자 원문 인장 `雨` + 조건 라벨(사료) ③ 사건 제목·장소·1~2문장 ④ 하단: 지표 3칸(최저/최고, 강수, 최대 풍속 — 사료면 기록 유형·원문·출처 서책) ⑤ 푸터: `그날의 하늘` + 출처 + 등급 배지.
- **팔레트**: `cardTone` 키 → 배경 그라데이션·전경색.
  `clear-cold`(맑은 겨울), `clear-mild`, `cloud-cold`, `cloud-mild`, `rain`, `downpour`, `drizzle-night`, `snow`, `wind`, `joseon-ink`(한지·먹빛).
- **정직성 규칙**: 등급 C/S(사료) 카드에는 °C 숫자를 절대 넣지 않는다. 재분석 카드에는 "ERA5 재분석" 문구를 푸터에 박는다.
- **발행**: X API v2(미디어 업로드 + 게시), Instagram Graph API(단일 이미지/캐러셀). 자격 증명은 GitHub Secrets 에만 둔다(저장소·문서에 절대 쓰지 않는다). 초기에는 **사람 검수 후 발행**을 기본으로 한다.
- **산출물 보관**: `out/cards/YYYY-MM-DD/*.png`, `out/cards/YYYY-MM-DD/caption.txt` (캡션 + 출처 링크). 같은 날짜의 카드는 웹 아카이브에서도 보여 줄 수 있다.
- **웹 유입**: 카드 캡션 끝에 그날 페이지 링크(`/day/12-24/`)를 붙여 카드뉴스 → 지도 유입 루프를 만든다.

---

## 9. 수익화 · 지속가능성

1. **무료 핵심 루프**: 지도 + 날짜 페이지 + 아카이브. 광고·로그인 없이 완전하게 동작.
2. **생일·기념일 카드**: `MM-DD` 를 넣으면 "그날의 하늘" 카드(그 날짜의 사건 1개 + 내 생일 날짜의 날씨(가능한 시대))를 이미지로 저장. 개인 정보를 저장하지 않고 URL 에만 담는다(정적·무상태).
3. **SEO 아카이브**: 366개 날짜 페이지 + 사건 페이지. 검색 키워드 예: "12월 24일 역사", "1950년 12월 24일 날씨", "조선시대 12월 24일 날씨". JSON-LD(`Article`/`Dataset`), `sitemap.xml`, `robots.txt`.
4. **광고·후원**: 지도·카드 흐름 밖에 광고 슬롯(레이아웃 시프트 없이 높이 예약). 역사·출판·박물관·지역 서점 등 스폰서 후보. 뉴스레터 스폰서.
5. **프리미엄(나중에)**: 고해상도 포스터·포토카드 묶음, 교사용 수업 자료 팩, 데이터 CSV 라이선스.
6. **영어판**: 같은 데이터로 영어 제목·요약을 붙여 `/en/` — 검색 유입과 광고 단가를 올린다.

---

## 10. 미결정 사항 (Open decisions)

- [ ] 서비스 이름·도메인 확정 (임시 이름: **그날의 하늘 / History Weather Atlas**, 저장소 `history-weather-atlas`)
- [ ] 지도 렌더러: 번들 SVG(권장, M3 MVP) vs MapLibre GL + 무료 타일
- [ ] 하루에 지도에 띄우는 핀 상한 (권장 5~20개 + "더 보기")
- [ ] 출생·사망 인물을 MVP 에 포함할지 (권장: 사건만. 인물은 M5 이후 별도 레이어)
- [ ] 민감한 비극·학살 사건의 카드뉴스 제외 기준 문서화
- [ ] 1495~1622 공백 메우기: 실록 기상기록·각사등록의 실제 연도 범위 조사
- [ ] 20CRv3 접근 경로: NOAA PSL OPeNDAP 직접 호출 vs 사전 다운로드 부분집합
- [ ] X·Instagram API 요금제와 발행 주기, 초기 검수 운영 방식
- [ ] 광고 네트워크·슬롯 확정(콘텐츠 50개 이상 시점)
- [ ] 저장소 라이선스(코드·데이터)와 외부 데이터 라이선스 표기 형식 확정
- [ ] 영어판 범위와 시점 (스키마에 `titleEn`·`summaryEn` 추가 여부)
