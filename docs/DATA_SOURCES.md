# docs/DATA_SOURCES.md — 데이터 스택 레지스트리

> 2,000년 날씨 스택과 사건 소스의 **정확한 주소·커버리지·접근법·라이선스·주의점**을 한곳에 모은 문서.
> 마지막 확인일: **2026-12-24** (HTTP 상태는 그날 이 환경에서 확인한 값).

---

## 1. 날씨 데이터

| ID | 데이터 | 커버리지 | 공간·시간 | 접근 | 라이선스/표기 | 확인 |
|---|---|---|---|---|---|---|
| `era5` | Open-Meteo Historical API (Copernicus ERA5 재분석) | **1940 ~ 현재** (며칠 지연) 전 세계 | ~25km 격자 · 일/시간 | `https://archive-api.open-meteo.com/v1/archive` · 문서 `https://open-meteo.com/en/docs/historical-weather-api` · API 키 없음 | CC BY 4.0 — "Open-Meteo · Copernicus ERA5" | 200 |
| `asos` | 기상청 ASOS 지상관측 | **1904.04 ~ 현재** 한국 주요 지점 | 지점 관측 · 일 | `https://apihub.kma.go.kr/` | 공공데이터 (출처 표시) | 200 |
| `20crv3` | NOAA 20th Century Reanalysis V3 (20CRv3) | **1836 ~ 2015** (확장판 1806 ~) 전 세계 | ~75km 격자 · 3시간 | 안내 `https://psl.noaa.gov/news/2021/010721.html` | NOAA 공개 데이터 (사이트 조건 확인) | 200 |
| `hadcet` | Met Office HadCET | **1772 ~ 현재** 일평균 (1659 ~ 월평균) 영국 중부 | 지역 대표 계열 · 일 | `https://www.metoffice.gov.uk/hadobs/hadcet/` | Met Office 공개 데이터 (사이트 조건 확인) | 200 |
| `ghcn` | NOAA GHCN-Daily | 관측소별 상이 (전 세계) | 지점 일별 | README `https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt` | 미국 정부 공개 데이터 | 200 |
| `sjw_dataset` | 승정원일기 288년 날씨 데이터셋 (`SJWilgi_Seoul_Weather_YR1623_1910.csv/.json`) | **1623 ~ 1910** 한양(서울) · 100,620일 | 서울 1지점 · 일 · 정성 분류(`Sunny/Cloudy/Rainy/Snow/Wind`) | DOI `10.5281/zenodo.8382243` · 논문 `https://arxiv.org/abs/2310.03284` | 논문·데이터셋 인용 및 출처 표기 조건 (레코드에서 최신 확인) | arXiv 200 · **Zenodo 직접 요청 403** |
| `sjw_online` | 승정원일기 원문 (국사편찬위원회) | **1623 ~ 1910** | 일별 기사 단위 | `https://sjw.history.go.kr/id/{기사ID}` (예: `SJW-F00120160-02500`) | 공공누리 제1유형(출처표시) — 국사편찬위원회 | 200 |
| `kma_joseon_annals` | 기상청 조선왕조실록 기상기록 | **1392 ~ 1494** (12,184행) | 한국 · 사료 기록 | `https://www.data.go.kr/data/15050689/fileData.do` (XLS) | 공공데이터 1유형(출처표시) | 200 |
| `kma_gaksadeungrok` | 기상청 각사등록(조선시대) | 3,340행 · 지방 관아 기록 (연도 범위는 파일 확인 필요) | 한국 지방 · 사료 기록 | `https://www.data.go.kr/data/15050690/fileData.do` (XLS) | 공공데이터 1유형 | 200 |
| `kwater_cheugugi` | K-water 조선 측우기 강우량 | 조선 측우기 관측 시기 | 관측소 · 강우량 | `https://www.data.go.kr/data/15133195/openapi.do` (API) | 공공데이터 1유형 | 200 |
| `kma_record_book` | 기상청 기상기록집 (삼국사기·삼국유사) | **BC 57 ~ 1392** (삼국~고려) | 한국 · 사료 기록 (PDF) | `https://www.data.go.kr/data/15075957/fileData.do` | 공공데이터 1유형 | 200 |
| `kma_joseon_list` | 기상청 조선왕조실록 기상기록 목록 | 조선 | 서기력 날짜 + 분류(비/눈/천둥/천문) + 해설 | `https://data.kma.go.kr/data/history/selectJoseonDynastyHistoryList.do` | 공공데이터 1유형 | 200 |

### 1.1 Open-Meteo 호출 방법 (샘플 재현)

```text
https://archive-api.open-meteo.com/v1/archive
  ?latitude=39.83&longitude=127.62
  &start_date=1950-12-24&end_date=1950-12-24
  &daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max
  &timezone=Asia/Seoul
```

응답 예 (1950-12-24 흥남):

```json
{"latitude":39.824253,"longitude":127.60446,
 "daily":{"time":["1950-12-24"],"weather_code":[2],"temperature_2m_max":[-2.3],
          "temperature_2m_min":[-12.3],"precipitation_sum":[0.0],"snowfall_sum":[0.0],
          "wind_speed_10m_max":[17.5]}}
```

- `latitude`/`longitude` 는 **요청 좌표가 아니라 격자 중심**이다. `stationDistanceKm` 은 이 값과 사건 좌표 사이의 구면 거리(haversine, R=6371.0088km)로 계산한다: 흥남 1.5km · 바스토뉴 5.1km · 베를린 3.2km.
- `weather_code` 는 WMO 코드(0 맑음, 1-2 구름, 45-48 안개, 51-57 이슬비, 61-67 비, 71-77 눈, 80-82 소나기, 95-99 뇌우).
- **`timezone=` 을 반드시 넣는다.** 넣지 않으면 UTC 기준 일별 집계가 되어 현지 날짜와 어긋날 수 있다.

### 1.2 승정원일기 원문 URL

- 패턴: `https://sjw.history.go.kr/id/{기사ID}` — 영조 0년(1724) 12월 16일 기사: `SJW-F00120160-02500`
- 원문에 확인한 구절: "至興仁門, 大轝橫杠, 礙不得出門 … 門底水深, 已尺許 … 留都百官進香時, 雨如翻盆, 百官雨立, 進香僅如儀"
- 같은 날 실록 기사: `https://sillok.history.go.kr/id/kua_10012016_001` (영조실록 2권, 영조 즉위년 12월 16일 을유)

### 1.3 음력 → 양력 변환

- Python `korean_lunar_calendar` (0.4.0)로 확인: **1724년 음력 12월 16일 → 1725-01-29**. 1724년 윤달은 **윤4월**(1724-05-23 시작).
- 변환 라이브러리의 데이터 범위·버전을 `scripts/requirements.txt`(M1)에 고정하고, 변환 결과는 반드시 두 날짜를 함께 기록한다.

---

## 2. 사건 데이터

| ID | 소스 | 쓰임 | 접근 | 라이선스 | 확인 |
|---|---|---|---|---|---|
| `wikimedia_onthisday` | Wikimedia On This Day API | 세계사 후보 풀 (`selected`/`events`) | `https://api.wikimedia.org/feed/v1/wikipedia/{lang}/onthisday/all/{MM}/{DD}` | CC BY-SA 4.0 | `en` 200 · **`ko` 피드는 빈 객체** |
| `wikidata` | Wikidata Query Service (SPARQL) | 날짜(`P585`)·좌표(`P625`)·장소(`P276`)·`sitelinks`·한국어 라벨 | `https://query.wikidata.org/sparql` | CC0 | 200 (연락처 포함 User-Agent 필요) |
| `ko_wikipedia_day` | 한국어 위키백과 날짜 문서 | 한국사 후보 입구 | `https://ko.wikipedia.org/wiki/12월_24일` | CC BY-SA 4.0 | 200 |
| `ko_wikipedia_event` | 한국어 위키백과 사건 문서 | 사실·날짜·좌표 보강 | 예: `https://ko.wikipedia.org/wiki/흥남_철수_작전` | CC BY-SA 4.0 | 200 |
| `en_wikipedia` | 영어 위키백과 | 사실·날짜·좌표 보강 | 예: `https://en.wikipedia.org/wiki/Siege_of_Bastogne` · `https://en.wikipedia.org/wiki/Fall_of_the_Berlin_Wall` | CC BY-SA 4.0 | 200 |
| `sillok` | 조선왕조실록 | 한국사 1차 사료 | `https://sillok.history.go.kr/id/{기사ID}` | 공공누리 제1유형 | 200 |
| `sjw_online` | 승정원일기 | 한국사 1차 사료 + 날씨 원문 | `https://sjw.history.go.kr/id/{기사ID}` | 공공누리 제1유형 | 200 |
| `natural_earth` | Natural Earth 1:110m 육지 GeoJSON (지도용) | 정적 SVG 세계지도 배경 | `https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/` · `https://github.com/nvkelso/natural-earth-vector` (`geojson/ne_110m_land.geojson`) | 퍼블릭 도메인 | 200 |

### 2.1 실측으로 확인한 API 동작 메모 (2026-12-24)

- `en` On This Day `12/24`: `selected` 19 · `events` 55 · `births` 208 · `deaths` 134 · `holidays` 16. **흥남(1950)·바스토뉴(1944)는 여기에 없다.**
- `en` On This Day `11/09`: `selected` 16 · `events` 77, 베를린 장벽 붕괴(1989)가 둘 다에 포함.
- `ko` On This Day `12/24`, `11/09`, `01/01`: 모두 `selected: {}` 등 **빈 객체**. → 한국어 후보는 `ko` 위키백과 날짜 문서와 1차 사료에서 모은다.
- Wikidata SPARQL: `wikibase:timeMonth`/`timeDay` 필터는 0건 → `MONTH(?date)`/`DAY(?date)` 를 쓴다. `USER-AGENT` 에 연락처가 없으면 403.
- Zenodo(`zenodo.org/records/8382243`): 이 환경에서 **403**. 브라우저로 내려받아야 한다. 논문(arXiv 2310.03284)과 오픈 액세스 요약은 열린다.

---

## 3. 데이터 공백과 한계 (정직하게 남긴다)

- **1495 ~ 1622 (조선 중기)**: 현재 목록의 소스들 사이에 128년 공백. M1에서 실록 기상기록·각사등록의 실제 연도 범위를 조사해 보강.
- **1392 ~ 1391?**: 삼국·고려 기상기록집은 PDF 라 정량 분석이 어렵다 — 사료 원문 인용(C)만 가능.
- **1904년 이전 지방**: 한양 밖 지방은 각사등록 등 사료가 있을 때만.
- **20CRv3 1806~1835**: 관측 밀도가 낮아 오차가 크다 — 1836~1939 보다 낮은 신뢰 문구.
- **ERA5·20CRv3 격자 평균**: 소나기·안개 같은 국지 현상은 해상도 한계로 재현되지 않는다.
- **HadCET**: 일평균 기온 1계열만 있어 최저/최고/강수/풍속은 없다.

---

## 4. 출처 표기 문구 (카드·페이지 푸터용)

| 데이터 | 표기 예 |
|---|---|
| ERA5 | `자료: Open-Meteo · Copernicus ERA5 (ERA5 재분석, ~25km 격자)` |
| ASOS | `자료: 기상청 ASOS {지점명} ({거리}km)` |
| 20CRv3 | `자료: NOAA 20CRv3 (~75km 격자, 오차 범위 큼)` |
| HadCET | `자료: Met Office HadCET (영국 중부 일평균)` |
| 승정원일기 | `자료: 국사편찬위원회 승정원일기 (영조 0년 12월 16일)` |
| 실록 기상기록 | `자료: 기상청 조선왕조실록 기상기록` |
| 기상기록집 | `자료: 기상청 기상기록집 (삼국사기·삼국유사)` |
| Wikimedia | `요약 출처: 한국어 위키백과 · CC BY-SA 4.0` |
| Wikidata | `구조화 데이터: Wikidata · CC0` |
