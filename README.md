# 🌍 그날의 하늘 (History Weather Atlas)

> 날짜 하나(`MM-DD`)를 고르면, 세계 지도 위에 그날 일어난 역사적 사건이 **정확한 좌표**로 켜지고 —
> 그 자리의 **그날 날씨**가 실제 데이터로 붙습니다. 삼국시대 사료부터 어제의 ERA5 재분석까지, 2,000년을 한 지도에서.

**현재 상태: 366일 아카이브 운영 단계.** `data/curated/MM-DD.json`이 366일 전체 사건(**1,223건**)의 단일 원천이고, `public/data/ko/days/*.json` 스냅샷과 Astro 웹 앱(`src/`)이 이 데이터로 빌드됩니다. 공유 미리보기 이미지(`og:image`)는 `public/og-default.png` 단일 폴백을 씁니다.

시각 디자인 시스템은 [docs/DESIGN.md](./docs/DESIGN.md)에 고정되어 있습니다.
사건 선정 기준(큐레이션 루브릭)은 [docs/CURATION.md](./docs/CURATION.md)에 정리되어 있습니다.

---

## 1. 한눈에 보기

- **날짜 → 세계 지도.** 어두운 에디토리얼 세계지도에서 `MM-DD`를 고르면(오늘 날짜 바로가기 포함) 그 날짜의 사건 핀들이 좌표에 뜹니다. 핀은 시대·지역 색과 날씨 아이콘, **신뢰도 배지(S/A/B/C)** 를 달고 있습니다.
- **핀을 누르면 카드.** 사건 요약(한국어 1~2문장) · 장소 · 날씨 상세(기온·강수·풍속 또는 사료 원문) · 출처 링크 · 공간 정밀도 안내가 한 장에 펼쳐집니다.
- **숫자를 지어내지 않습니다.** 계측·재분석 데이터가 없는 시대에는 °C를 채우지 않습니다. 승정원일기가 "雨如翻盆(비가 동이를 붓듯)"이라고 적었으면, 카드에도 그 문장만 있습니다.
- **다층 날씨 라우팅.** 사건의 `(연도, 위도, 경도)`를 보고 그 시대·지역을 실제로 덮는 데이터셋(승정원일기 · ASOS · HadCET · ERA5 · 20CRv3 · 실록 · 기상기록집)으로 자동 라우팅합니다.
- **매일 카드뉴스 자동화.** 그날 핀 중 3~4개를 골라 `1080×1350` PNG 카드로 렌더링해 X·인스타그램에 매일 발행하고, 같은 데이터가 웹 아카이브 페이지가 됩니다.
- **서버 0원.** 정적 호스팅(Cloudflare Pages / GitHub Pages) + `MM-DD` 별 사전 계산 JSON 스냅샷. 로그인·DB·API 키 없이 돌아갑니다.

## 2. 왜 다른가 — 있는 것과 없는 것

| | [Dayfall](https://dayfall.app/) | [Ephemeris](https://davidolmos.com/ephemeris/) | [그날의 한국](https://geunal.gwirae.com/) | **그날의 하늘** |
|---|---|---|---|---|
| 핵심 | 날짜·장소의 날씨를 '기억' 산문으로 | 위키백과 '오늘의 사건'을 신문처럼 | 서울의 날씨·음력·달·국회 기록 | **날짜 → 세계지도 위 사건 핀 + 그 자리 그날 날씨** |
| 공간 | 입력한 한 지점 | 사건 목록(지도 없음) | 서울 한 곳 | **전 세계, 사건 좌표에 핀** |
| 시대 | 1940~ (ERA5) | 고대~현대 (위키백과) | 1960~ | **BC 57~현재: 사료 + 관측 + 재분석 다층** |
| 날씨 | ERA5 + NOAA 관측소 대조 | 없음 | 기상청 ASOS 서울 | **승정원일기·실록·HadCET·20CRv3·ASOS·ERA5** |
| 검증 | ERA5/관측소 교차 확인 | 위키백과 링크 | 공식 자료 (빈 칸은 비움) | **등급 배지 + 거리 검증 + 지어낸 수치 금지(검증기 내장)** |
| 한국사 | 없음 | 없음 | 서울 근현대 | **조선·고려·삼국 사료 원문까지** |

기존 서비스들은 "한 지점의 날씨"이거나 "위키백과 사건 목록"입니다. **사건의 좌표와 그날의 검증된 날씨를 지도 위에서 2,000년 시간축으로 잇는 곳은 아직 없습니다.**

## 3. 저장소 구조

```
history-weather-atlas/
├── README.md                    # 이 문서 — 프로젝트 개요
├── AGENTS.md                    # AI 에이전트 협업 규칙 · 데이터 정직성 규칙 · 스키마 계약 · 빌드 태스크
├── CLAUDE.md                    # AGENTS.md 를 가리키는 짧은 포인터
├── CONTRIBUTING.md              # 사람 기여자 안내
├── .gitignore
├── data/
│   ├── events.schema.json       # 사건 1개(배열) JSON Schema Draft 2020-12 — 지도 핀·날씨·신뢰도·출처
│   └── curated/MM-DD.json       # 366일 전체 사건 단일 원천 (1,223건, Unified Schema v2)
├── public/
│   ├── og-default.png           # 공유 미리보기(og:image) 단일 폴백
│   └── data/ko/{index.json,days/MM-DD.json}  # 빌드된 366일 공개 스냅샷
├── src/                         # Astro(SSG) + Preact + MapLibre 웹 앱
├── shared/                      # 테마 토큰 SSOT (theme-tokens.json)
├── docs/
│   ├── SPEC.md                  # 제품 아키텍처: 지도+날짜 UX, 날씨 라우팅, 공간 신뢰도, 정적 호스팅, 카드뉴스, 수익화
│   ├── EVENT_EXTRACTION.md      # 사건 추출 파이프라인 5단계 · 소스 · 랭킹 · 실패 모드
│   ├── DATA_SOURCES.md          # 2,000년 데이터 스택 상세 레지스트리 (URL·접근·라이선스·주의)
│   ├── DESIGN.md                # 확정 시각 디자인 시스템 — 카드 1080×1350 토큰 · 웹 환산 · S/A/B/C 배지
│   └── ROADMAP.md               # M0~M5 마일스톤 체크리스트
└── scripts/
    ├── validate.py              # 데이터 검증기 (표준 라이브러리만, 의존성 0)
    ├── build_snapshots.py       # data/curated → public/data/ko 스냅샷 빌더
    ├── attach_weather.py        # 레거시 기상 라우터 (ERA5 / 20CRv3 / HadCET / GHCN)
    ├── fetch_photos.py          # Wikimedia Commons 기록 사진 수집·검증
    ├── render.py                # SNS 카드 렌더러 (로컬 out/cards)
    └── check_cf_pages.py        # Cloudflare Pages 배포 산출물 검증
```

## 4. 2,000년 날씨 데이터 스택

| 시기 | 범위 | 데이터 | 형태 | 등급* | 비고 |
|---|---|---|---|---|---|
| **1940 ~ 현재** | 전 세계 | Open-Meteo Historical API (Copernicus ERA5 재분석) | ~25km 격자, 일별 | **A** | 무료·API 키 없음·CC BY 4.0 |
| **1904 ~ 현재** | 한국 | 기상청 ASOS 지상관측 (`apihub.kma.go.kr`) | 지점 일별 관측 | **S** | 관측소 ≤ 50km |
| **1806/1836 ~ 1939** | 전 세계 | NOAA 20th Century Reanalysis V3 (20CRv3) | ~75km 격자, 3시간 | **B** | 1800년대 초반 오차 큼 |
| **1772 ~ 현재** | 영국 중부 | Met Office HadCET | 일평균 기온 1계열 | **S** | 세계 최장 기온 관측(1659~ 월평균) |
| **1623 ~ 1910** | 한양(서울) | 승정원일기 288년 날씨 데이터셋 `SJWilgi_Seoul_Weather_YR1623_1910` (100,620일, DOI `10.5281/zenodo.8382243`) | 일 단위 정성 분류 + 원문 | **S** | 양력 변환 완료. 원문은 `sjw.history.go.kr` |
| **1392 ~ 1494** | 한국(전국) | 기상청 조선왕조실록 기상기록 XLS(`15050689`, 12,184행) · 각사등록 XLS(`15050690`, 3,340행) · K-water 조선 측우기 강우량 API(`15133195`) | 사료 정성 기록 + 일부 측우기 강수량 | **C** | 1495~1622는 현재 **빈 구간**(M1 조사 대상) |
| **BC 57 ~ 1392** | 한국 | 기상청 기상기록집 PDF(`15075957`) — 삼국사기·삼국유사 | 사료 정성 기록 | **C** | 고려시대는 후속 보강 필요 |

\* 등급은 [docs/SPEC.md §5](./docs/SPEC.md#5-공간-신뢰도--거리-규칙) 참고. 각 데이터의 정확한 URL·접근 방법·라이선스·주의점은 [docs/DATA_SOURCES.md](./docs/DATA_SOURCES.md).

**등급 요약**

| 등급 | 뜻 | 숫자(°C·mm·km/h) |
|---|---|---|
| **S** | 관측소 실측 또는 한양 승정원일기 직접 기록 | 관측소 실측이면 있음 / 사료면 없음 |
| **A** | ERA5 재분석 (~25km 격자) | 있음 + 격자 거리 표시 |
| **B** | 20CRv3 재분석 (~75km 격자) | 있음 + 거친 격자·오차 안내 |
| **C** | 사료의 정성 기록만 (실록·기상기록집) | **반드시 null** — 지어낸 °C 금지 |

사건 좌표에서 관측소/격자 중심까지 거리가 50km를 넘으면(20CRv3는 100km) 등급을 낮추거나 수치를 비웁니다. 검증기가 이 규칙을 자동으로 확인합니다.

## 5. 빠르게 시작하기

```bash
# 사건 데이터 검증 (기본값: data/curated/*.json 전체)
python3 scripts/validate.py

# 사건 목록 요약표까지 함께 보기
python3 scripts/validate.py --dir data/curated --list

# 다른 사건 파일/스냅샷 검증
python3 scripts/validate.py --data data/curated/12-24.json
python3 scripts/validate.py --dir public/data/ko/days

# 366일 공개 스냅샷 재빌드
python3 scripts/build_snapshots.py
```

검증 통과 출력 예시:

```
✅ data/curated/12-24.json 검증 통과 — 사건 6개 (스키마: data/events.schema.json v2)
   ...
총 366개 파일 / 1223건 검증 완료
```

## 6. 현재 데이터 현황 (366일 / 1,223건)

| 구분 | 값 |
|---|---|
| 날짜 | 366일 전부 (2건 이상) |
| 등급 | S 9 · A 746 · B 330 · C 138 |
| 지역 | 한국사 211 · 세계사 1,012 |
| 단일 원천 | `data/curated/MM-DD.json` → `python3 scripts/build_snapshots.py` 로 `public/data/ko/` 재빌드 |

- **A등급(1940~)**: Open-Meteo Copernicus ERA5 재분석 실측값(최저/최고/평균 기온·강수·최대 풍속).
- **B등급(1836~1939)**: NOAA 20CRv3 재분석(강수량 결측 시 `null`).
- **C등급·S(사료)**: 1차 사료·공신력 기록이 확인된 날씨만 `documentary`로 기재하고 수치 필드는 모두 `null`. 확인되지 않은 1836년 이전 사건은 `skipped_c_no_source.tsv` 로 투명하게 제외합니다.
- **사진**: `archivalPhoto` 는 기존 검증 확보분만 유지하고, 신규 추가분은 `null` 로 두었습니다(추후 보강).
- 공유 미리보기(`og:image`)는 `public/og-default.png` 단일 폴백이며 `public/cards/` 는 두지 않습니다.

## 7. AI 에이전트와 협업하기

이 저장소는 Codex·Claude Code·Cursor 같은 코딩 에이전트가 바로 이어받을 수 있도록 설계했습니다.

1. 작업 전 **`AGENTS.md` → `docs/SPEC.md` → `docs/EVENT_EXTRACTION.md` → `docs/ROADMAP.md`** 순서로 읽습니다. (`CLAUDE.md`는 `AGENTS.md` 포인터입니다.)
2. 절대 규칙 요약:
   - **지어낸 수치 금지** — 사료(등급 C·documentary)에는 °C·mm·km/h 를 넣지 않습니다. 숫자는 실제 API 응답/레코드에서만.
   - **지어낸 사건·날짜 금지** — 모든 사건은 `eventSourceUrl` 을 직접 열어 확인하고 `verifiedDate` 를 갱신합니다.
   - **출처 URL + 신뢰도 등급 + 거리** — `tier`, `sourceUrl`, `stationDistanceKm` 은 필수 계약입니다.
   - **달력 정직성** — 인덱스는 그레고리력 `monthDay`, 원기록이 음력·율리우스력이면 `calendarType` 과 `dateDisplay` 에 함께 적습니다.
   - **개인정보 금지** — 실명·개인 이메일·계정 핸들·소속 등 어떤 개인 정보도 코드·문서·커밋에 넣지 않습니다. 커밋 작성자는 `Builder <noreply@example.com>`.
   - **의존성 0** — `scripts/validate.py`·`scripts/build_snapshots.py` 는 표준 라이브러리만. 웹 앱은 Astro(SSG) + Preact + MapLibre GL JS(`src/`).
   - **검증 통과 후 커밋** — 커밋 전 `python3 scripts/validate.py` 통과.
3. 다음 작업은 [docs/ROADMAP.md](./docs/ROADMAP.md) 의 남은 항목(자동 발행, 생일·기념일 카드, SEO·영어판, 1495~1622 공백 보강)을 참고합니다.

## 8. 로드맵 요약

| 단계 | 내용 |
|---|---|
| **M0** ✅ | 블루프린트: 스펙·사건 추출 설계·데이터 레지스트리·스키마·검증기·협업 문서 |
| **M1** ✅ | 사건 수집·선정 — `data/curated/MM-DD.json` 366일 1,223건 |
| **M2** ✅ | `MM-DD` 정적 스냅샷 빌더(`scripts/build_snapshots.py`) + 날씨 매칭(ERA5·20CRv3·사료) |
| **M3** ✅ | 인터랙티브 세계지도 + 날짜 선택기 웹 UI (`src/`, Astro+Preact+MapLibre) |
| **M4** 🔄 | `1080×1350` 카드뉴스 렌더러(`scripts/render.py`) 있음 — 매일 자동 발행은 미연결 |
| **M5** 🔄 | 생일·기념일 카드, SEO 아카이브, 영어판 |

자세한 항목과 완료 기준은 [docs/ROADMAP.md](./docs/ROADMAP.md) 를 참고하세요.

## 9. 라이선스

미정입니다. 라이선스를 정하기 전까지는 모든 권리가 저작자에게 있습니다. 외부 데이터(Open-Meteo·Wikimedia·기상청·국사편찬위원회·NOAA·Met Office 등)는 각 출처의 라이선스와 표기 조건을 따릅니다 — [docs/DATA_SOURCES.md](./docs/DATA_SOURCES.md) 참고.
