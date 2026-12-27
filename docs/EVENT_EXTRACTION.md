# docs/EVENT_EXTRACTION.md — 사건 추출 설계

> "날짜를 고르면 지도에 뜨는 사건들"을 **어디서, 어떤 순서로, 어떤 기준으로** 뽑고 검증할 것인가.
> 원칙은 하나다: **재현율(많이 뽑기)보다 정밀도(모든 핀이 출처로 증명되기).**
> 관련 문서: [SPEC.md](./SPEC.md) · [DATA_SOURCES.md](./DATA_SOURCES.md) · [AGENTS.md](../AGENTS.md)

---

## 1. 원칙

1. **후보는 기계가 모으고, 사실은 출처로 확정한다.** LLM 은 요약·번역·분류에만 쓰고, 날짜·좌표·수치는 원본 소스에서 가져온 것만 쓴다.
2. **모든 핀은 `eventSourceUrl` 을 열어 확인할 수 있어야 한다.** 확인하지 못한 후보는 버리거나 `data/candidates/` 에 남겨 두고 출시하지 않는다.
3. **날짜 키는 항상 그레고리력 `MM-DD`.** 원기록이 음력(조선)이나 율리우스력(근대 이전 유럽)이면 환산해서 `monthDay` 를 정하고, 원기록 날짜를 `dateDisplay` 에 함께 적는다.
4. **좌표는 사건이 일어난 장소.** 나라 이름만 있는 사건("유럽에서 조약 체결")은 핀을 찍지 않는다.
5. **날씨는 사건 장소·날짜와 맞는 데이터셋으로만.** 공백을 숫자로 메우지 않는다.
6. **연 1회 이상 재검증.** 출처가 바뀌거나 링크가 죽으면 `verifiedDate` 를 갱신하고, 확인 불가면 내린다.

---

## 2. 사건 소스 인벤토리

### 2.1 Wikimedia "On This Day" API (세계사 후보 풀)

- 엔드포인트: `https://api.wikimedia.org/feed/v1/wikipedia/{lang}/onthisday/all/{MM}/{DD}`
  - 섹션별: `.../onthisday/selected/{MM}/{DD}`, `.../onthisday/events/{MM}/{DD}`, `births`, `deaths`, `holidays`
- 응답 구조 (2026-12-24 실측, `en`, 12/24):

| 키 | 개수(12/24) | 항목 구조 |
|---|---|---|
| `selected` | 19 | `{ "text", "year", "pages": [ { "title", "normalizedtitle", "wikibase_item", "description", "extract", "thumbnail", "originalimage", "content_urls", "lang", "pageid", ... } ] }` |
| `events` | 55 | 같은 구조 |
| `births` | 208 | 같은 구조 |
| `deaths` | 134 | 같은 구조 |
| `holidays` | 16 | 같은 구조 |

- **장점**: 구조화된 `year` + 짧은 `text` + 연결된 위키백과 문서(`wikibase_item` = Wikidata QID). `selected` 는 편집자들이 고른 "중요 사건"이라 1차 후보로 좋다.
- **한계 (실측)**:
  - `en` 12/24 피드에는 우리 샘플 4건 중 **흥남철수작전(1950)·바스토뉴(1944)가 나오지 않는다.** 반면 `en` 11/09 피드에는 베를린 장벽 붕괴(1989)가 `selected`·`events` 모두에 있다. → 피드는 **후보 풀의 한 입구일 뿐 전부가 아니다.**
  - **`ko` 피드는 비어 있다**: `.../wikipedia/ko/onthisday/all/12/24`, `11/09`, `01/01` 모두 `selected: {}`, `events: {}` (2026-12-24 실측). 한국어 후보는 아래 2.3·2.4 로 모은다.
- **라이선스**: Wikimedia 내용은 **CC BY-SA 4.0**. `text` 를 그대로 쓰지 않고 한국어로 새로 쓴 요약 + 출처 링크를 단다. 원문 인용이 필요하면 짧게 인용하고 출처를 표시한다.
- **호출 예절**: 설명이 담긴 `User-Agent` 를 보내고, 날짜별 하루 1회 캐시(`data/cache/onthisday/{lang}/{MM-DD}.json`)한다.

### 2.2 Wikidata SPARQL (구조화 보강 + 중요도 프록시)

- 엔드포인트: `https://query.wikidata.org/sparql` (JSON: `?format=json`, 헤더 `Accept: application/sparql-results+json`)
- 쓰는 속성:
  - `P585` point in time — 사건 날짜
  - `P625` coordinate location — 좌표
  - `P276` location / `P131` located in administrative territorial entity — 장소
  - `P31` instance of `Q1656682` (event) — 사건 분류
  - `wikibase:sitelinks` — 전 언어 위키백과 문서 수 → **객관적 중요도 프록시**
  - `SERVICE wikibase:label { bd:serviceParam wikibase:language "ko,en". }` — 한국어 라벨
- **실측으로 확인한 함정**:
  - `wikibase:timeMonth` / `wikibase:timeDay` 로 거르면 **0건**이 나왔다(엔드포인트 미지원). `MONTH(?date)` / `DAY(?date)` 함수로 걸러야 한다.
  - 날짜(`P585`)나 좌표(`P625`)가 없는 사건이 많다: 바스토뉴 포위전(Q708181)은 좌표만 있고 P585 없음, 흥남 철수 작전(Q12626180)은 둘 다 없음. → 위키백과 문서·날짜 문서로 보완.
- **동작하는 예시 쿼리 (2026-12-24 실측, 11월 9일 · 1900년 이후)**:

```sparql
SELECT ?item ?itemLabel ?date ?coord ?sitelinks WHERE {
  ?item p:P585 ?st . ?st psv:P585 ?v .
  ?v wikibase:timeValue ?date .
  FILTER(MONTH(?date) = 11 && DAY(?date) = 9 && YEAR(?date) > 1900)
  ?item wdt:P625 ?coord .
  ?item wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks > 15)
  SERVICE wikibase:label { bd:serviceParam wikibase:language "ko,en". }
}
ORDER BY DESC(?sitelinks)
LIMIT 10
```

  실측 결과(일부): `뮌헨 폭동` 1923-11-09 (64 sitelinks, Point(11.592 48.1304)) · `베를린 장벽 붕괴` 1989-11-09 (39, Point(13.40444444 52.51861111)) · `2020년 나고르노카라바흐 휴전 협정` 2020-11-09 (37) · `2014 Brazilian Grand Prix` (31) · `2005 Amman bombings` (18).
  → 스포츠·시상식 같은 항목이 섞이므로 `P31` 로 종류를 거르거나 랭킹에서 감점한다.
- **User-Agent**: Wikidata Query Service 는 연락처가 담긴 `User-Agent` 를 요구한다(빈 기본 UA 는 403). 리포지토리 공개 후에는 **프로젝트의 공개 연락처(이슈 트래커 URL 등)** 를 UA 에 넣는다. 한 요청은 순차적으로, 결과는 날짜별 캐시.

### 2.3 위키백과 문서·날짜 문서 (한국사 후보 + 좌표·날짜 보완)

- **한국어 위키백과 날짜 문서**: `https://ko.wikipedia.org/wiki/12월_24일` (API: `action=query&prop=extracts&explaintext=1&titles=12월 24일`)
  - 실측: `1950년 - 흥남 철수 작전이 끝났다`, `1794년 - 청나라의 주문모 신부가 조선 최초 사제로 입국함`, `1895년 - ... 유인석 ... 의병 운동` 등 연도별 사건 목록이 들어 있다. `ko` On This Day 피드가 비어 있으므로 **한국어 후보의 기본 입구**로 쓴다.
- **영어/한국어 개별 문서**: 요약·좌표(`coordinates` API 또는 infobox)·날짜 검증에 쓴다.
  - 예시: `https://ko.wikipedia.org/wiki/흥남_철수_작전` — 1950-12-15~24, "크리스마스의 기적", 24일 항구 폭파·마지막 선박 출항 서술 확인.
  - `https://en.wikipedia.org/wiki/Siege_of_Bastogne` — 1944-12-20~26, "Until 23 December, the weather prevented Allied aircraft..." 확인.
  - `https://en.wikipedia.org/wiki/Fall_of_the_Berlin_Wall` — 1989-11-09 서술 확인.
- **라이선스**: 위와 같이 CC BY-SA 4.0. 사실은 문서의 표현을 베끼지 않고 새로 쓴다.

### 2.4 한국사 1차 사료·기상 데이터

| 소스 | 확인한 URL | 내용 |
|---|---|---|
| 승정원일기 (국사편찬위원회) | `https://sjw.history.go.kr/id/SJW-F00120160-02500` (영조 0년 12월 16일) | 원문: "至興仁門 … 門底水深，已尺許 … 雨如翻盆，百官雨立，進香僅如儀". 일별 기사 ID 로 원문을 직접 가리킬 수 있다. 표기: 공공누리 제1유형(출처표시) |
| 승정원일기 288년 날씨 데이터셋 | DOI `10.5281/zenodo.8382243` · 논문 `https://arxiv.org/abs/2310.03284` | `SJWilgi_Seoul_Weather_YR1623_1910.csv/.json`, 1623~1910, 100,620일. 양력 변환 + `Sunny/Cloudy/Rainy/Snow/Wind` 분류 + 원문. **Zenodo 직접 다운로드는 이 환경에서 HTTP 403** — 브라우저로 한 번 받아 리포지토리에 두거나 미러를 확보한다(라이선스·인용 조건은 레코드에서 확인) |
| 조선왕조실록 | `https://sillok.history.go.kr/id/kua_10012016_001` (영조실록 즉위년 12월 16일) | 같은 사건의 국역·원문. 승정원일기와 교차 확인용. 공공누리 제1유형 |
| 기상청 조선왕조실록 기상기록 | `https://www.data.go.kr/data/15050689/fileData.do` | XLS, 12,184행, 1392~1494 |
| 기상청 각사등록(조선시대) | `https://www.data.go.kr/data/15050690/fileData.do` | XLS, 3,340행, 지방 관아 기록 |
| K-water 조선 측우기 강우량 | `https://www.data.go.kr/data/15133195/openapi.do` | 측우기 강우량 API |
| 기상청 기상기록집 | `https://www.data.go.kr/data/15075957/fileData.do` | PDF, 삼국사기·삼국유사 기상·천문·지진 기록 |
| 조선왕조실록 기상기록 목록 (기상청) | `https://data.kma.go.kr/data/history/selectJoseonDynastyHistoryList.do` | 서기력 날짜 + 분류(비/눈/천둥/천문) + 해설 |

- **한국사 이벤트 후보**는 ① 위키백과 날짜 문서 ② 실록·승정원일기 기사 제목(일별 목록) ③ 이미 확보한 기상 데이터셋의 `원문/사건` 필드에서 모은다.
- **음력 날짜 변환**: `korean_lunar_calendar` (Python, 0.4.0 설치 확인)로 변환. 예: 1724년 음력 12월 16일 → **1725-01-29** (1724년 윤달은 윤4월). 변환 결과는 반드시 원문 날짜와 함께 `dateDisplay` 에 남긴다.

### 2.5 라이선스·표기 요약

| 소스 | 라이선스/조건 | 우리가 지킬 것 |
|---|---|---|
| Wikimedia (On This Day, Wikipedia) | CC BY-SA 4.0 | 출처 링크 + "(CC BY-SA 4.0)" 표기, 문장 복사 대신 새로 쓰기 |
| Wikidata | CC0 | 자유 사용 |
| Open-Meteo / ERA5 | CC BY 4.0 | "Open-Meteo · Copernicus ERA5" 표기 + 요청 URL |
| 국사편찬위원회 승정원일기·실록 | 공공누리 제1유형(출처표시) | "국사편찬위원회 승정원일기" 표기 + 링크 |
| 기상청·K-water (data.go.kr) | 공공데이터 1유형(출처표시) | 출처 표기 |
| NOAA 20CRv3 / Met Office HadCET | 각 기관 공개 데이터 | 사이트의 최신 이용 조건 확인 후 표기 |

---

## 3. 추출 파이프라인 — 5단계

```
[1] Ingest          → data/candidates/<MM-DD>.json      (후보 풀 + 원시 메타)
[2] Geocode & Anchor→ 후보별 lat/lon, 정밀도, 기각 사유
[3] Weather Routing → 후보별 tier/dataset/거리/날씨 블록
[4] Dedup & Ranking → 중복 병합 + 점수 + 하루 상한
[5] Editorial Polish→ 한국어 요약·검수·검증 → data/events/<MM-DD>.json
```

### 3.1 Stage 1 — Ingest (후보 수집)

- 입력: `MM-DD` (366개).
- 소스별 수집:
  1. 위키미디어 `en` On This Day `selected` + `events` (2.1)
  2. Wikidata SPARQL: `MONTH()/DAY()` 로 그 날짜의 `P585` 항목 + `sitelinks` (2.2)
  3. 위키백과 날짜 문서 `ko`/`en` (2.3) — 한국사 후보 필수
  4. 한국사: 날짜 문서의 한국사 항목 + 실록·승정원일기 일별 목록(가능한 날짜) + 보유 기상 데이터셋의 메타데이터
- 각 후보 레코드(내부용, 공개 스키마 아님):

```json
{
  "candidateId": "wd-Q69163529",
  "monthDay": "11-09",
  "year": 1989,
  "textEn": "East German official Günter Schabowski mistakenly announced ...",
  "textKo": null,
  "wikidataId": "Q69163529",
  "sitelinks": 39,
  "sources": ["wikimedia-en-selected", "wikidata-sparql"],
  "sourceUrls": ["https://en.wikipedia.org/wiki/Fall_of_the_Berlin_Wall"],
  "coordHint": [52.51861111, 13.40444444],
  "category": "event",
  "raw": { }
}
```

- 캐시: `data/cache/onthisday/en/<MM-DD>.json`, `data/cache/wikidata/<MM-DD>.json`. 같은 날 재실행하면 캐시를 쓴다.

### 3.2 Stage 2 — Geocode & Spatial Anchoring (좌표 고정)

**좌표를 찾는 우선순위**

1. Wikidata `P625` (해당 QID 또는 연결된 `wikibase_item`).
2. 위키백과 문서 좌표(문서 상단 좌표 / `geohack` 링크 / API `coordinates`).
3. Wikidata `P276`(location)·`P131` 의 좌표(예: 도시 QID).
4. 역사 지명 사전(수동 큐레이션): 한양→서울(37.566, 126.978), 흥남→함흥시 흥남구역(39.83, 127.62), 京城/경성→서울, 江華→인천 강화(37.71, 126.49) 등. 표에 없으면 사람이 메모를 남긴다.

**기각·보류 규칙**

- "유럽에서 체결", "신대륙에서", "바다 위에서"처럼 **장소를 특정할 수 없으면 핀을 찍지 않는다**(기각 사유 `vague_location`).
- 좌표가 나라·대륙 중심점(대표 좌표)뿐이면 기각하거나 `placeName` 에 "정확한 장소 미상"을 적고 **후보 보류**.
- 바다·해협 사건: 좌표는 허용하되 해상 격자 표기(SPEC §5.2).
- 영토·지명 변천: 현재 좌표 + 괄호로 당시 지명을 병기(예: "한양(서울)"). 옛 지명이 현재의 다른 곳을 가리키면(예: 東京=동경/도쿄, 南京=난징/남경) 반드시 원문 맥락으로 확인.
- 좌표 정밀도: 소수 4자리(≈11m) 이하로 반올림해 저장. `lat` ∈ [-90, 90], `lon` ∈ [-180, 180].

**날짜 고정**

- 사건 연도는 `year`, 그레고리력 날짜 키는 `monthDay`, 양력 연도는 `solarYear`.
- 원기록이 음력이면 `korean_lunar_calendar` 로 변환하고 **윤달 여부**를 확인(예: 1724년은 윤4월). 음력 12월처럼 해를 넘기면 `solarYear = year + 1`.
- 원기록이 율리우스력이면 그레고리력으로 환산해 `monthDay` 를 정하고 `calendarType: "julian"`, `dateDisplay` 에 "율리우스력 … · 양력 …"을 적는다. 이때도 해를 넘길 수 있어 `solarYear - year ∈ {0, 1}`.
- 연도 표기: 기원전은 음수 `year`(예: BC 57 → `-57`).

### 3.3 Stage 3 — Weather Eligibility & Dataset Routing (날씨 자격 판정)

SPEC §4 의 라우팅 함수를 실행한다. 산출물:

- `weather.tier` / `measurement` / `source` / `sourceUrl`
- `conditionCode` / `conditionLabel` (+ `wmoCode` if ERA5)
- 수치 4종(또는 null)
- `stationDistanceKm`
- `rawText`(사료만)

**자격 판정 규칙 (검증기가 그대로 확인)**

1. `documentary`(사료 정성 기록)면 수치 4종은 **모두 null**, `rawText` 필수, `wmoCode` null.
2. `reanalysis`면 `tempMinC`·`tempMaxC` 필수, `stationDistanceKm` 필수.
3. `instrumental`이면 수치 중 최소 하나, `stationDistanceKm` 필수.
4. 거리 상한: S/A ≤ 50km, B ≤ 100km. 넘으면 수치를 비우거나 등급을 낮춘다.
5. 임의의 `tempMinC > tempMaxC` 금지, 음수 강수·풍속 금지.
6. 데이터가 없으면 사건을 날씨 핀으로 싣지 않는다 — `tier` 를 만들어 채우지 않는다.

### 3.4 Stage 4 — Deduplication & Ranking (병합·점수)

**중복 병합**

- 같은 사건이 위키미디어 `selected`·`events`, Wikidata SPARQL, 날짜 문서에 겹친다. 1차 키는 **Wikidata QID**(`wikibase_item`). QID 가 없으면 `(연도, 정규화 제목 유사도, 좌표 50km 이내)` 로 묶는다.
- 병합 우선순위: 한국사 1차 사료(실록·승정원일기) > 한국어 위키백과 > Wikidata > 영어 위키백과 > 위키미디어 피드.
- 병합 후보의 `sitelinks` 는 모든 연결 항목의 최댓값, `sourceUrls` 는 합집합.

**랭킹 점수 (0~100)**

```
score = 35 * notability
      + 20 * weather_interest
      + 15 * geographic_novelty
      + 10 * era_balance
      + 10 * source_quality
      + 10 * korean_history_bonus
```

| 항목 | 계산 |
|---|---|
| `notability` (0~1) | `min(1, ln(1 + sitelinks) / ln(1 + 100))` · `selected` 포함 시 +0.2 (상한 1) |
| `weather_interest` (0~1) | 계측·재분석: |최저기온 − 0°C|/25, 강수/50mm, 최대풍속/80km/h, WMO 악천후 가중치의 최대값. 사료: `폭우·폭설·이상한서` 강도 |
| `geographic_novelty` (0~1) | 이미 뽑힌 핀과 500km 이내면 0, 1500km 이상이면 1 (하루 최대 5개) |
| `era_balance` (0~1) | 그날 뽑힌 핀에 없는 시대·지역이면 1, 이미 2개 이상이면 0.3 |
| `source_quality` (0~1) | 1차 사료/S = 1.0, 위키백과 + Wikidata = 0.7, 피드 단독 = 0.4 |
| `korean_history_bonus` (0~1) | 한국사 사건이면 1 (한국어 사용자 대상 서비스의 균형) |

- 하루 노출 상한: 지도 5~20핀(설정값), 카드뉴스 3~4장.
- **지리적 다양성**이 중요하다: 파리·런던·서울에 핀이 몰리지 않도록 `geographic_novelty` 가 순차 감점 역할을 한다.

### 3.5 Stage 5 — Editorial Polish & Verification (한국어 요약·검수)

1. **초안**: LLM 이 후보의 출처 텍스트만 보고 한국어 `titleKo`(≤ 60자)·`summaryKo`(1~2문장, ≤ 220자)를 쓴다.
   - 말투: 담백한 에디토리얼. 클릭베이트·과장·감탄 금지. 사건의 의미는 사실만.
   - 숫자는 `weather` 블록 또는 출처에 적힌 것만. **재분석 수치를 인용할 때는 "ERA5 재분석"임을 문장에 드러낸다.**
2. **팩트체크**: 사람(또는 별도 검증 에이전트)이 `eventSourceUrl` 을 열어 ① 날짜 ② 장소 ③ 요약의 모든 사실 ④ 좌표를 확인한다.
   - 확인 안 되면 문장을 고치거나 후보를 버린다.
3. **기계 검증**: `python3 scripts/validate.py` 통과 (스키마·달력·등급·거리·중복·이메일 금지).
4. **기록**: `verifiedDate` = 오늘 날짜. 출처 URL 2개 이상이면 `eventSourceUrl` 에 대표 1개, 나머지는 후보 메모에 남긴다.
5. **민감 사건 검수**: §5.5 기준에 따라 카드뉴스 노출 여부를 결정한다.

---

## 4. 워크스루 — 1724년 경종 발인 폭우

| 단계 | 내용 |
|---|---|
| 후보 | 위키백과 `12월 24일` 아님(음력 12-16). 실록·승정원일기 일별 목록 + 승정원일기 데이터셋에서 `1724-12-16(음력)` 후보 발견 |
| 좌표 | 사건: 한양 흥인문(37.5712, 127.0095) ~ 의릉. 원문에 "興仁門", "普濟院", "山陵" 등장 → 핀은 흥인문 |
| 날짜 | `korean_lunar_calendar` 로 1724 음력 12-16 → 양력 **1725-01-29** (1724년 윤4월 확인). `year: 1724`, `solarYear: 1725`, `calendarType: "lunar"` |
| 날씨 | 1623~1910 한양 → SJW 데이터셋(S, documentary). 원문에서 "雨如翻盆" 확인 → `rawText`, 수치 null |
| 요약 | "비가 동이를 붓듯 쏟아져(雨如翻盆) 흥인문 아래 물이 한 자 넘게 찼고, 백관들은 빗속에 서서 진향했습니다." |
| 검증 | `https://sjw.history.go.kr/id/SJW-F00120160-02500` HTTP 200 · 원문 확인. 실록 `kua_10012016_001` 교차 확인 |
| 결과 | `data/curated/01-29.json` 의 `kr-gyeongjong-funeral-rain-1724` (2026-12-27 샘플 → curated 이관) |

## 4.1 워크스루 — 1950년 흥남철수작전 마지막 날

| 단계 | 내용 |
|---|---|
| 후보 | `ko.wikipedia.org/wiki/12월_24일`: "1950년 - 흥남 철수 작전이 끝났다". 개별 문서 `흥남 철수 작전`에서 12월 15일~24일, 24일 항구 폭파·마지막 선박 출항 확인 |
| 좌표 | 흥남항 (39.83, 127.62) |
| 날짜 | 1950-12-24 (그레고리력) |
| 날씨 | 1940년 이후 → ERA5(A). Open-Meteo 응답: WMO 2, 최저 -12.3°C, 최고 -2.3°C, 강수 0.0mm, 최대 풍속 17.5km/h. 격자 중심 (39.8243, 127.6045) → 거리 1.5km |
| 검증 | Open-Meteo 요청 URL HTTP 200 응답을 그대로 `weather.sourceUrl` 에 저장 |
| 결과 | `kr-hungnam-evacuation-1950` |

---

## 5. 실패 모드와 경계 사례

### 5.1 달력

- **율리우스력 vs 그레고리력 (1582년 이전 유럽)**: 원기록 날짜는 율리우스력일 수 있다. 그레고리력으로 환산해 `monthDay` 를 정하고 `calendarType: "julian"` + `dateDisplay` 에 "율리우스력 … · 양력 …"을 적는다. 율리우스력 12월 하순은 양력으로 다음 해 1월이 될 수 있다(`solarYear - year = 1` 허용).
- **조선 음력**: 음력 날짜를 그레고리력으로 바꿔야 지도 날짜가 맞는다. **윤달**(예: 1724년 윤4월)이 있으면 같은 달이 두 번 있으니 원문의 간지·절기·사건 맥락으로 윤달 여부를 확인한다. 음력 11~12월은 양력 다음 해 1~2월이 된다.
- **연도 경계**: `year`(원력)와 `solarYear`(양력)를 분리하는 이유. 검증기는 둘의 차이가 0 또는 1인지만 허용한다.
- **2월 29일**: 그레고리력은 4년 규칙(+100/-400), 율리우스력은 4년마다. 검증기가 윤년 여부를 확인한다.
- **날짜가 틀린 위키백과 항목**: 위키백과·피드의 연도가 1차 사료와 다르면 **1차 사료를 따른다** (예: 사건이 음력 날짜로 기록된 경우 그레고리력 환산이 다를 수 있음).

### 5.2 여러 날에 걸친 사건

- 전투·재난·축제처럼 여러 날 이어지면 **하나의 대표 날짜**를 고른다: 시작일·종료일·전환점 중 **1차 사료가 명시한 날** (예: 바스토뉴 포위전은 12월 20~26일이고 24일은 포위 기간 중 하루 — 요약에 기간을 드러내고, 그날의 날씨는 그날의 값). `summaryKo` 에 기간을 적어 하루짜리 사건으로 오해하지 않게 한다.
- 같은 사건을 여러 날짜에 중복 등록하지 않는다(원칙적으로 1사건 1날짜).

### 5.3 시간대 · 날짜 변경선

- 사건 날짜는 **현지 날짜** 기준(예: 1989-11-09 베를린 밤 → 1989-11-09). 기사가 UTC 로 적힌 경우(우주·해상·국제선) 현지 날짜와 다를 수 있으니, 널리 쓰이는 날짜를 쓰고 필요하면 요약에 시각을 병기한다.
- 예: 아폴로 8호 지구돋이 사진은 1968-12-24 UTC 촬영, 휴스턴 현지 시각도 12월 24일 오전. 달 착륙은 1969-07-20 UTC 20:17 = 미국 동부 7월 20일 오후.
- 날짜 변경선을 넘는 사건은 현지 날짜를 우선하고, ERA5 호출 `timezone=` 도 그 현지 시간대로 맞춘다.

### 5.4 지명·좌표

- 옛 지명과 현재 지명이 다르면 현재 좌표 + 괄호 병기. 같은 이름의 다른 도시(예: 미국 Springfield, 한국 신도시)는 문서 맥락으로 구분한다.
- "어느 도시인지 알 수 없는" 사건은 핀을 찍지 않는다.
- 좌표가 사건 장소가 아니라 관련 인물의 출생지인 경우(가끔 위키데이터에 그렇게 붙는다) 확인 후 기각한다.

### 5.5 민감한 비극·갈등 사건

- 전쟁·학살·테러·재난은 사실과 존중을 우선한다. 감탄·유머·과장된 카드 톤을 쓰지 않는다.
- 카드뉴스 일일 회전에서는 **학살·대규모 민간인 희생 사건을 제외**하고(웹 아카이브에는 사실대로 남김), 필요한 경우 별도 톤(`joseon-ink` 같은 차분한 팔레트)으로만 표현한다.
- 출처는 가능한 한 공신력 있는 기관·학술 자료를 우선한다.

### 5.6 소스가 깨졌을 때

- 출처 URL 이 404/403 이 되면 `verifiedDate` 를 갱신하지 말고, 대체 URL(예: 웨이백 머신, 기관 원문)을 찾는다. 없으면 해당 사건을 내린다.
- API 스키마 변화(위키미디어 응답 구조, Open-Meteo 파라미터)에 대비해 원본 응답을 `data/cache/` 에 저장한다.

### 5.7 LLM 요약의 환각

- LLM 은 출처에 없는 형용사·숫자·인과를 만들기 쉽다. **요약 초안에 등장하는 모든 숫자·고유명사를 출처 텍스트와 대조**하고, 없으면 지운다.
- "그날 그곳에서"처럼 장소를 단정하는 표현은 사건 좌표와 날씨 데이터의 공간 범위가 일치할 때만 쓴다.

---

## 6. 품질 게이트 체크리스트

커밋 전, 그리고 새 사건을 넣을 때:

- [ ] `python3 scripts/validate.py` 통과
- [ ] `eventSourceUrl` 을 직접 열어 날짜·장소·요약 확인
- [ ] `weather.sourceUrl` 을 직접 열어(또는 캐시 파일로) 수치 일치 확인
- [ ] 사료 등급이면 수치 4종이 모두 null 이고 `rawText` 가 있음
- [ ] `stationDistanceKm` 이 상한 이내이고 `sourceUrl` 응답의 격자 좌표와 일치
- [ ] 음력·율리우스력이면 변환 근거와 `dateDisplay` 표기 확인
- [ ] `verifiedDate` = 오늘
- [ ] 민감 사건이면 카드뉴스 제외 여부 표시
