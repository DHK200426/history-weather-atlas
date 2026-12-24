# docs/DESIGN.md — 그날의 하늘 시각 디자인 시스템 (확정 고정본)

> **상태: 확정(고정).** 카드 렌더러(`render.py`)와 `assets/sky/`에 실제로 구현되어 승인된
> 최종 2장 캐러셀 카드뉴스(1080×1350, 사진 실사 하늘)의 **정확한 토큰**을 옮긴 기준서다.
> 이 저장소의 **M4 카드 템플릿**과 **M3 웹 UI**는 모두 이 토큰을 따른다.
> 값을 바꾸려면 렌더러 구현 → 이 문서 → 웹 순서로 함께 고치고, 아래 "고정 규칙"은 깨지 않는다.
> 제품 요구·신뢰도 등급 규칙은 [SPEC.md](./SPEC.md), 마일스톤은 [ROADMAP.md](./ROADMAP.md)를 본다.

---

## 1. 고정 규칙 (Non-negotiables)

| # | 규칙 | 내용 |
|---|---|---|
| 1 | **하늘은 고정 실사 플레이트** | `assets/sky/{condition}.png` 5장을 `ImageOps.fit`으로 4:5 캔버스에 맞춰 불러오기만 한다. **절차적 구름·비·눈·해·물방울 합성(코드 생성) 금지.** 렌더를 다시 돌려도 **이미지 생성 호출·토큰 0**. 플레이트는 한 번 만들어 영구 재사용하며 다시 생성하지 않는다. |
| 2 | **2장 캐러셀 한 쌍** | `{id}-01-weather.png`(날씨 커버) + `{id}-02-story.png`(사건 해설). 두 장은 **같은 하늘 플레이트 하나**로 이어진다(해설은 같은 플레이트를 블러·어둡게·쿨톤으로 깐 것). |
| 3 | **사진은 살리고 글자만 눌러 읽게** | 글자 영역은 테마의 `scrim`(어두운 대기 그라데이션·밴드)과 비네트로만 눌러, 사진은 그대로 살리고 **읽는 글자의 배경 대비는 ≥ 4.5:1 (WCAG AA)** 을 유지한다. 균일한 어둡게 덮기 금지. 스크림 최대 불투명도 `0.94`. |
| 4 | **지어낸 수치 금지** | `kind: "qualitative"`(사료) 카드에는 °C·mm·km/h를 넣지 않는다. 원문(`雨如翻盆`)과 정성 라벨만, 지표 3칸은 기록 유형·원문 표기·출처 서책. 계측·재분석 카드에는 출처(`Open-Meteo · Copernicus ERA5`)를 푸터에 그대로 박는다. |
| 5 | **폰트는 저장소 동봉 OFL 2종** | Noto Sans KR(본문·수치) · Noto Serif KR(사료·한자·섹션 제목). 외부 웹폰트·CDN 요청 0. |
| 6 | **결정적 출력** | 2배(2160×2700)로 그려 LANCZOS로 줄이고, 필름 그레인 시드는 카드 `id`의 CRC32로 고정. **같은 JSON → 항상 같은 PNG.** |
| 7 | **개인정보·실명·계정 없음** | 카드·문서·커밋에 개인 정보를 넣지 않는다. 커밋 작성자는 중립 이름 `Builder`(저장소 규약). |

---

## 2. 캔버스 · 그리드

| 토큰 | 값 | 비고 |
|---|---|---|
| 캔버스 | **1080 × 1350** (4:5) | Instagram 캐러셀 / X 세로 |
| 슈퍼샘플링 | `S = 2` → **2160 × 2700**에 그린 뒤 LANCZOS 다운샘플 | 모든 좌표는 논리 px(1080 기준), 그릴 때 `× 2` |
| 좌우 여백 | `MARGIN = 72` | 콘텐츠 폭 `CONTENT_W = 936` |
| 세로 리듬 | 상단바 중심 `y=84` · 푸터 구분선 `y=1224` | 그 아래 푸터 · 세이프 에어리어 |
| 출력 | PNG · RGB · `compress_level=4` | 파일명 `{id}-01-weather.png` / `{id}-02-story.png` |

### 2.1 렌더 파이프라인 (한 장)

1. 플레이트 로드(`assets/sky/{condition}.png`, 없으면 `clear_cold` 대체 + 경고) → 2x로 `ImageOps.fit`.
2. 배경 합성 (아래 3장·4장).
3. 벡터 레이어 그리기: 탑바 → 히어로/제목 → 지표·리본 → 본문 → 푸터 → 스와이프 큐 → 낙관.
4. 1080×1350 LANCZOS 다운샘플 → **필름 그레인**: 모노 `σ = theme.grain × scale`, 컬러 `σ × 0.45` (날씨 커버 `scale 1.0`, 해설 `0.85`), 시드 = `crc32(card.id)`.

### 2.2 폰트 · 굵기

| 패밀리 | 파일 | 가변 굵기 사용 | 용도 |
|---|---|---|---|
| **Noto Sans KR** | `fonts/NotoSansKR-VF.ttf` | Regular 400 · Medium 500 · SemiBold 600 · Bold 700 · ExtraBold 800 | 기본 본문, 계측 수치·제목, 라벨 |
| **Noto Serif KR** | `fonts/NotoSerifKR-VF.ttf` | ExtraLight(Thin→ExtraLight 대체) · Bold 700 · Black 900 | 사료(qualitative) 히어로 `雨如翻盆`·제목·섹션 제목, 낙관 글자 |

- 두 폰트는 SIL Open Font License 1.1. 저장소에 동봉해 오프라인에서도 한글·한자가 깨지지 않게 한다.
- 요청 굵기 `Thin`은 Noto Serif KR에서 `ExtraLight`로 자동 대체.
- 자동 맞춤: `fit_font(패밀리, 굵기, 텍스트, 최대폭, 시작크기, 최소크기)`는 **2px씩** 줄여 최대폭에 넣는다.

---

## 3. 배경: 하늘 플레이트 · 스크림 · 비네트

### 3.1 고정 하늘 플레이트 (5장, `assets/sky/`)

| 파일 | 장면 | 대응 condition |
|---|---|---|
| `clear_cold.png` | 구름 없는 세룰리안 겨울 하늘, 우상단 해와 렌즈플레어 | `clear_cold` |
| `partly_cloudy_freezing.png` | 얼어붙은 바다 위 적운·층적운 사이로 햇살, 왼쪽·아래 푸른 여백 | `partly_cloudy_freezing` |
| `drizzle_night.png` | 젖은 유리창 너머 자정 도시 보케, 빗줄기·물방울 | `drizzle_night` |
| `heavy_rain_joseon.png` | 먹빛 천둥구름·쏟아지는 비·겹겹 한국 산등성이 | `heavy_rain_joseon` |
| `snow_heavy.png` | 보너스: 청회색 겨울 황혼 하늘 + 다초점 눈송이 | `snow_heavy` |

- 권장 원본: 1080×1350 이상 세로 PNG, 글자·로고·워터마크 없음. 같은 파일명으로 덮어쓰면 하늘이 바뀐다.
- 새 하늘은 **플레이트 1장 추가 + `THEMES` 1항목 추가**로 끝난다(코드 합성 없음).

### 3.2 날씨 커버 배경 = 플레이트 + 스크림 + 비네트

- 플레이트를 1080 기준으로 리샘플 → `scrim` 적용 → `vignette` 적용 → 2x 업스케일.
- 스크림 수식(정규화 좌표 `xn, yn`):
  - blob: `a · exp(−1.6 · (((xn−cx)/rx)² + ((yn−cy)/ry)²))`
  - band(전폭 가로 띠): `a · exp(−1.6 · ((yn−cy)/ry)²)`
  - bottom/top: `smoothstep` 세로 램프 `(y0, y1, alpha)`
  - 세 값을 최댓값으로 합치고 **`0.94`로 클립**, 혼합색 기본 `(0.015, 0.04, 0.085)`:
    `pixel = pixel · (1 − m) + color · m`
- 비네트: `d = ((xn−0.5)/0.66)² + ((yn−0.5)/0.78)²`, `vig = 1 − strength · clip(d, 0, 1.6)^1.35`

**테마별 스크림 토큰 (그대로 구현됨)**

| condition | blobs `(cx, cy, rx, ry, a)` | bands `(cy, ry, a)` | bottom `(y0, y1, a)` | color |
|---|---|---|---|---|
| `clear_cold` | (0.20,0.20,0.62,0.24,0.36) (0.42,0.30,0.55,0.17,0.30) | (0.56,0.145,0.48) | (0.40,0.80,0.68) | (0.02,0.05,0.11) |
| `partly_cloudy_freezing` | (0.20,0.20,0.62,0.24,0.34) (0.34,0.58,0.66,0.26,0.42) (0.42,0.27,0.55,0.16,0.38) | (0.57,0.15,0.56) | (0.40,0.80,0.66) | (0.02,0.05,0.10) |
| `drizzle_night` | (0.20,0.20,0.62,0.25,0.30) (0.34,0.575,0.64,0.23,0.36) | (0.72,0.085,0.55) (0.62,0.11,0.36) | (0.66,0.96,0.48) | (0.015,0.02,0.06) |
| `heavy_rain_joseon` | (0.20,0.20,0.62,0.25,0.34) (0.34,0.585,0.64,0.23,0.40) | (0.25,0.095,0.50) (0.455,0.06,0.42) | (0.70,1.0,0.46) | (0.012,0.022,0.035) |
| `snow_heavy` | (0.20,0.20,0.62,0.24,0.34) (0.34,0.58,0.66,0.26,0.42) | (0.57,0.15,0.54) | (0.40,0.80,0.66) | (0.02,0.04,0.09) |

### 3.3 사건 해설 배경 = **같은 플레이트**를 블러·어둡게·쿨톤

`small = plate(1080) → GaussianBlur(22px @1080) → ×0.40 → ×[0.94, 0.97, 1.06] → +[0.010, 0.016, 0.030] → vignette 0.42 → 2x`

- 두 장이 같은 하늘에서 이어지게 하는 유일한 연결 장치. 해설 슬라이드에서 별도 사진·합성은 쓰지 않는다.

---

## 4. 테마 (condition → 팔레트 · 유리 · 그레인)

| 토큰 | `clear_cold` | `partly_cloudy_freezing` | `drizzle_night` | `heavy_rain_joseon` | `snow_heavy` |
|---|---|---|---|---|---|
| 분위기 | 맑고 얼어붙은 겨울 낮 | 한겨울 바다 바람의 푸른 강철 하늘 | 밤 이슬비 도시 | 조선 먹빛 폭우 | 보너스: 겨울 황설 |
| `text` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#F7EFE2` (한지빛) | `#FFFFFF` |
| `accent` | `#FFD9A0` | `#FFC28A` | `#CDBFFF` | `#F0B58D` | `#DCEBFF` |
| `icon` | — | — | — | **`seal` (雨 낙관)** | — |
| `icon_color` | `#FFE4B5` | `#FFD69A` | `#D7DFF7` | `#C53A2A` | `#FFFFFF` |
| `panel_tint` (RGB) | 204,229,255 | 206,228,242 | 222,218,255 | 246,235,214 | 214,230,250 |
| `panel_dark_a` | 80 | 68 | 34 | 30 | 66 |
| `vignette` | 0.22 | 0.20 | 0.30 | 0.32 | 0.20 |
| `grain` (σ) | 1.9 | 2.0 | 2.2 | 2.4 | 2.0 |

- 모르는 `condition` → `clear_cold`로 대체 + 경고.
- 텍스트 투명도는 `text` 색의 알파 배수 `tx(a)`, 강조는 `accent`의 `ac(a)`로 일관되게 쓴다.
- `heavy_rain_joseon`만 벡터 낙관을 쓴다 — **날씨 아이콘은 그리지 않는다**(하늘 사진이 곧 날씨). 낙관은 유산 표식이지 날씨 아이콘이 아니다.

---

## 5. 프로스트 글라스 패널 (유리 컴포넌트)

`frosted_panel(box, radius, blur, tint, tint_a, border_a, shadow_a, border_w, dark_a)`

| 단계 | 구현 |
|---|---|
| 드롭 섀도 | 박스보다 위로 `blur·3` 여백을 둔 라운드 사각형, `offset_y = 10`, `GaussianBlur(16)`, 검정 `alpha = shadow_a` |
| 진짜 배경 블러 | 박스를 `blur`만큼 확장해 잘라 `GaussianBlur(blur × 0.55)` → 박스 크기로 크롭 (실효 σ ≈ `blur × 0.55`px) |
| 스모크(어둡게) | `dark_a > 0`이면 `(4, 10, 20, dark_a)`를 유리 안에 합성 (Apple Weather 위젯 느낌) |
| 틴트 | `panel_tint` 색 `alpha = tint_a` 합성 |
| 마스크 | 라운드 사각형 `radius` |
| 테두리 | `tint` 색 `alpha = border_a`, 두께 `border_w`px |
| 상단 셰인 | 좌우 모서리 안쪽 `y = y0 + 2`에 흰 선 `alpha = border_a + 26` (최대 255), 0.8px |

**두 가지 인스턴스(고정)**

| 인스턴스 | box | radius | blur(파라미터 / 실효 σ) | tint_a | border_a | shadow_a | border_w | dark_a |
|---|---|---|---|---|---|---|---|---|
| 날씨 커버 **지표 카드** ×3 | `m_top 1016`, `h 168`, `gap 16`, `w (936−32)/3 = 301.3` | **24** | 22 / ≈12px | 14 | 48 | 60 | 1.3 | `panel_dark_a` |
| 해설 슬라이드 **편집 패널** | `x 72..1008`, `y panel_top..1200` | **30** | 26 / ≈14px | 16 | 54 | 76 | 1.4 | `panel_dark_a + 26` |
| (내부) **날씨 리본** 인셋 | 패널 안쪽 `ix0 114..ix1 966`, `rib_h` 가변 | 20 | 없음(반투명) | 흰색 `a=12` | `tx(0.22)` 1.2px | — | — | — |

- 모서리·패딩 표준: 카드 radius 24, 패널 radius 30, 리본 radius 20, pill은 항상 `h/2`(캡슐).
- 패널 안쪽 패딩 `pad = 42` → 콘텐츠 `x 114..966` (`iw = 852`).
- 어두운 하늘(`drizzle_night`, `heavy_rain_joseon`)은 `panel_dark_a`가 낮고(34·30) 밝은 하늘(`clear_cold` 80)은 높다 — 하늘 밝기에 맞춰 "유리 뒤가 얼마나 어두워야 글자가 읽히는가"를 정한 값이므로 바꾸지 않는다.

---

## 6. 타이포그래피 · 컴포넌트 토큰

### 6.1 상단 바 (두 슬라이드 공통)

| 요소 | 토큰 |
|---|---|
| 날짜 pill | 중심 `y=84`, 높이 **52**(캡슐 r=26), `x=MARGIN`, pad-x 22 · fill `tx(0.10)` · outline `tx(0.30)` 1.4px |
| 날짜 텍스트 | Sans **26 SemiBold**, tracking **1.0**, `tx(0.97)`, baseline `cy+1` (예: `1950.12.24`) |
| 날짜 주석(`date_pill_note`) | Sans **19 Medium**, `ac(0.95)`, tracking 0.4, 날짜와 간격 10 (예: `음력 · 양력 1725.01.29`) |
| 시대 배지 | 날짜 pill 오른쪽 **+12px**, 높이 **44**(캡슐 r=22), pad-x 20 · Sans **22 Medium**, tracking **0.5**, `tx(0.86)` · fill `tx(0.045)` · outline `tx(0.22)` 1.2px |
| 슬라이드 카운터 | 우측 `x=1008` · 번호 Sans **29 ExtraBold** `tx(0.96)` (`01`) + ` / 02` Sans **22 Medium** `tx(0.55)` · 기준선 `cy+1` |

- 해설 슬라이드 날짜 pill은 `YYYY.MM.DD · 장소`가 들어가면(`MARGIN + pill폭 + 12 + 시대배지폭 + 120 ≤ 1008`, pill폭은 주석 포함) 그 형태로, 안 들어가면 날짜만 쓰고 **제목 아래 장소 줄**로 내린다.
- **시대 배지 문구**는 SPEC §3 표를 따른다(웹·카드 공통): `한국사 · 삼국~남북국` / `한국사 · 고려` / `한국사 · 조선` / `한국사 · 근현대` / `세계사 · 고대` / `세계사 · 중세` / `세계사 · 근현대`. 카드 샘플 문구(`한국사 · 현대`, `조선 · 승정원일기`)는 축약형으로, 정식 표기는 SPEC 표를 우선한다.

### 6.2 슬라이드 1 — 날씨 커버 (위 → 아래)

| 구역 | y (논리 px) | 타이포 · 스타일 |
|---|---|---|
| **히어로 키커** | 점 12px, 기준선 `196` | 점: `ac(0.95)` 원 · 텍스트: Sans **24 SemiBold** `ac(0.96)` **tracking 2.4**, x = MARGIN+22 · 기본값 `당일 최저 기온`(계측) / `승정원일기 원문`(사료), `hero_kicker`로 변경 |
| **히어로 값** | 잉크 상단 **236** · 최대폭 **648** | **계측**: Sans **ExtraBold 188→96px**(2px 스텝) · `fmt_temp` = U+2212 마이너스(`−`), 소수 1자리, `°C` (예: `−12.3°C`) · **사료**: Serif **Black 146→96px** · `original_text` (예: `雨如翻盆`) · 그림자 검정 α140, +9px, blur 12 · `tx(1.0)` |
| **조건 pill** | `min(히어로 하단+46, 478)` · 높이 54(r=27) | fill `(10,16,26,70)` · outline `ac(0.55)` 1.4px · 점 12px `ac(1.0)` · 라벨 Sans **29 Bold** `tx(0.98)` · 주석 Sans **21 Medium** `tx(0.72)`·간격 12 (`WMO {code}` / 사료는 `record_type`) · 우측 pad 26 |
| **조선 낙관** | 중심 (880, 320) · 한 변 **246** | §7 참고. `theme.icon == "seal"`일 때만 |
| **구분선** | **552** | 전폭 `tx(0.20)` 1px + 좌측 `MARGIN..MARGIN+62` 강조 `ac(0.95)` 1.8px |
| **장소 줄** | 기준선 **616** · 핀 20px | 핀: 원(20px)+꼬리 삼각형 `ac(0.95)` + 내부 점 `#101820` α0.85 · 장소 Sans **29 Bold** `ac(0.98)`, x=MARGIN+34, 그림자 α130 blur 9 +4 |
| **사건 키커 pill** | 우측 정렬 · `y = place_y − 40`, 높이 44 | fill `(10,16,26,176)` · outline `ac(0.60)` 1.2px · Sans **23 SemiBold** tracking 0.8 `ac(0.97)` · pad-x 20 |
| **사건 제목** | 잉크 상단 **662** · 최대 2줄 · 밸런스 줄바꿈 | **계측** Sans **ExtraBold 60→40** / **사료** Serif **Bold 58→40** · 줄높이 **1.28×** · `tx(1.0)`, 그림자 α130 blur 9 +5 |
| **한 줄 요약** (`event_line`) | 제목 하단 **+26** · 최대 3줄 · 하단 **≤ 944** | Sans **Regular 33→23** (33,31,29,27,25,23) · 줄높이 **1.56×** · `tx(0.93)`, 그림자 α125 blur 7 +4 |
| **스와이프 큐** | `cue_y = min(982, max(956, 요약 하단+40))` | 점 12px `ac(0.96)` + 점 10px `tx(0.36)` · 우측 `→  스와이프해서 사건 보기` Sans **22 SemiBold** tracking 0.6 `tx(0.96)`, 그림자 α130 blur 5 |
| **지표 3칸** | `m_top 1016`, 높이 **168**, 간격 **16** | 유리 카드(§5) · 라벨 Sans **19 SemiBold** `tx(0.68)` tracking 1.2 `(x+24, top+42)` · 번호 `01` Sans **15 ExtraBold** `tx(0.36)` 우측 `(x1−22)` · 값 **Bold 46→30** `tx(0.99)` `value_family`로 sans/serif 선택(`serif`는 원문 표기용) `(x+24, top+114)` · 부제 Sans **21 Regular** `tx(0.66)` `(x+24, top+148)` |
| **푸터** | 구분선 **1224** | §8 |

- 지표 3칸 기본값(계측 자동 생성): `최저 기온`(최고 …) / `강수량`(당일 누적) / `최대 풍속`(약 …m/s). 사료 카드는 `metrics`를 직접 준다(기록 유형 / 원문 표기 / 출처 서책).
- 줄바꿈: 본문은 `wrap_text`(단어 단위, 긴 토큰은 글자 분할), 제목은 `wrap_balanced`(2줄일 때 단어 경계에서 두 줄 길이를 비슷하게, `, ) 다. 요.`로 끝나는 줄에 −40 보정).

### 6.3 슬라이드 2 — 사건 해설 (위 → 아래)

| 구역 | y (논리 px) | 타이포 · 스타일 |
|---|---|---|
| 상단 바 | 84 | §6.1 (`02 / 02`) |
| **제목** | 잉크 상단 **166** · 최대 2줄 | 계측 Sans **ExtraBold 62→40** / 사료 Serif **Bold** · 줄높이 **1.24×** · `tx(1.0)`, 그림자 α150 blur 10 +5 |
| (장소가 pill에 안 들어갈 때) 장소 줄 | 제목 하단 +42 | 핀 18px · Sans **28 Bold** `ac(0.98)` x=MARGIN+32 · 다음 `panel_top = sub_y + 40` (들어가면 `panel_top = 제목 하단 + 44`) |
| **편집 유리 패널** | `y panel_top..1200`, x 72..1008 | §5 · 안쪽 pad 42 · 시작 `y = panel_top + 34` |
| **날씨 리본** 인셋 | 패널 최상단 | r=20 · fill 흰 α12 · outline `tx(0.22)` 1.2 · 좌측 강조 막대 4px `ac(0.95)` (`x+16`, `y+20..y+rib_h−20`) · 라벨 `당일 날씨 ·  DAY'S WEATHER` Sans **18 SemiBold** `ac(0.92)` tracking 1.0 `(ix0+34, y+34)` · 값 Sans **Bold 25→18**(25,23,21,19,18) 최대 2줄 줄높이 **1.36×** `tx(0.97)` `(ix0+34, y+62)` · 높이 `62 + round(size×1.36)×줄수 + 16` |
| **신뢰 배지** (리본 우측) | `bx1 = ix1−18`, 높이 **42** | 캡슐 r=21 · 폭 = 텍스트폭+44 · fill `ac(0.16)` · outline `ac(0.60)` 1.2 · ✓ 체크 2.2px `ac(1.0)` (`bx0+20`) · 텍스트 Sans **20 Bold** tracking 0.4 `ac(0.98)` (`bx0+32`) · 2줄 리본이면 `by0 = y+58`, 아니면 세로 중앙 · §9 참고 |
| **섹션** ×3 (기본: 무슨 일이 있었나 / 그날의 날씨와 현장 / 역사적 의미) | 리본 아래 **+26** 부터 | **제목**: 좌측 강조 틱 5×20px r=2 `ac(0.96)` + 라벨 Sans(사료는 Serif) **Bold 23** `ac(0.98)` tracking 0.4 `(ix0+16, y+24)` + 우측 `01/02/03` Sans **16 ExtraBold** `tx(0.34)` · **본문**: 시작 `y+44`, Sans **Regular 29→19**(1px 스텝, 패널 높이에 맞춰 최대) 줄높이 **1.54×** `tx(0.93)` · 섹션 사이 1px `tx(0.13)` 구분선, 섹션 간격 24 |
| **푸터** | 1224 | §8 · 1행 `사건 출처 · {story.source}` / 2행 `날씨 · {weather_source 또는 card.source}` |

- 섹션 제목 폰트: **계측 카드 Sans Bold / 사료 카드 Serif Bold** (히어로·제목과 같은 전환 규칙).
- 본문은 `29→19px` 중 패널 가용 높이에 **가장 큰** 크기가 자동 선택된다(반드시 패널 안에 들어감).

---

## 7. 조선 낙관 (Joseon seal — 유일한 벡터 표식)

| 토큰 | 값 |
|---|---|
| 위치·크기 | 중심 (880, 320) · 한 변 **246**, 바깥 여백 64 캔버스에 그림 |
| 몸통 | 라운드 사각형 r **32**, fill **`#C53A2A`** (주칠) |
| 내부 테두리 | inset **15**, r **20**, outline **`#FAECDA`** α0.82, 두께 **4px** |
| 글자 | 글리프(`seal_glyph`, 예 `雨`) · Serif **158 Black**, 색 **`#FBF0E2`**, 정중앙(`mm`) |
| 스탬프 질감 | 점 160개, 반지름 0.5–2.0px, `(255,240,225)` α 8–22 (난수 시드 = `"{card.id}:{condition}"`) |
| 회전·그림자·광 | 회전 **−2.4°** · 그림자 +12px blur 15 α120 · 글로우 blur 22 |
| 사용 | `theme.icon == "seal"` (`heavy_rain_joseon`)일 때만. 사료 카드의 상징 |

---

## 8. 푸터 · 브랜드 마크

| 요소 | 토큰 |
|---|---|
| 구분선 | `y=1224`, `MARGIN..1008`, `tx(0.16)`, 1px |
| 브랜드 마크 | 지평선 위 해: 반원(`pieslice` 180–360) 28px, `(MARGIN+4, ft_y+24)` · 지평선 36px `ft_y+42` 2.4px `ac(0.96)` · 아래 선 20px `ft_y+50` 1.8px `ac(0.55)` |
| 브랜드명 | `그날의 하늘`, Sans **25 ExtraBold** `tx(0.97)`, x=MARGIN+48, 기준선 `ft_y+46` |
| 우측 1행 | 출처(`source`) 또는 `사건 출처 · …` · Sans **SemiBold 20→13** 자동 맞춤 `tx(0.90)` 우측 `ft_y+36` |
| 우측 2행 | `footer_note` 또는 `날씨 · …` · Sans **Regular 17→11** `tx(0.68)` 우측 `ft_y+62` |
| 2행이 없을 때 | 브랜드 옆 `series.subtitle` Sans **18 Regular** `tx(0.64)` · 우측 1행 출처 Sans **21 SemiBold** `tx(0.82)` |

---

## 9. 신뢰도 배지 (Confidence badge, S/A/B/C)

카드의 배지는 리본 우측의 **검증 체크 캡슐**(§6.3)로, 등급 문자와 함께 "어떤 데이터인지"를 한눈에 말한다. 등급 정의·거리 상한은 [SPEC.md §5](./SPEC.md#5-공간-신뢰도--거리-규칙)를 따른다.

| 등급 | 데이터 | 배지 문구(권장) | 예시 |
|---|---|---|---|
| **S** | 관측소 실측 / 승정원일기 직접 기록 (instrumental 또는 documentary) | `S · {관측소} {거리}km` 또는 `S · 승정원일기(한양)` | `✓ S · 서울 ASOS 12km` |
| **A** | ERA5 재분석 (~25km) | `A · ERA5 격자 {거리}km` / 카드 기본 `ERA5 재분석` | `✓ ERA5 재분석` |
| **B** | 20CRv3 재분석 (~75km) | `B · 20CRv3 격자 {거리}km (오차 큼)` | — |
| **C** | 사료 정성 기록만 | `C · {사료명}` / 카드 기본 `사료 기록` | `✓ 승정원일기 사료` |

- 스타일 고정: 높이 42 캡슐 · fill `ac(0.16)` · outline `ac(0.60)` 1.2px · ✓ 체크 `ac(1.0)` · Sans **20 Bold** `ac(0.98)` tracking 0.4.
- **정직성**: C·S(사료) 카드에는 °C·mm·km/h 수치를 넣지 않는다. 등급은 색만으로 구분하지 않고 **문자(S/A/B/C)를 항상 병기**한다. 재분석 카드 푸터에는 출처(`Open-Meteo · Copernicus ERA5`)를 박는다.
- 웹 카드 패널의 등급 배지도 같은 캡슐 토큰을 쓰고, 핀 배지는 같은 색 계열 + 문자만 축소한 형태로 둔다.

---

## 10. 스와이프 큐 · 캐러셀 구조

- **구조**: 카드 1장 = 슬라이드 2장. `01 / 02`(날씨 커버) → `02 / 02`(사건 해설). 같은 하늘 플레이트로 시각적 연속성을 유지한다.
- **스와이프 큐**(슬라이드 1 하단): 좌측 페이지 점 2개(활성 강조 12px `ac` + 비활성 10px `tx(0.36)`) · 우측 `→  스와이프해서 사건 보기` Sans 22 SemiBold. `cue_y`는 요약 하단을 따라 내려가되 `956..982` 사이로 고정(지표 카드 위를 침범하지 않음).
- **슬라이드 2**: 카운터 `02 / 02`, 같은 강조색·같은 브랜드 푸터. 별도 스와이프 큐 없음.

---

## 11. 접근성 · 금지 사항

- 읽는 텍스트 존은 스크림·비네트·유리 패널로 배경 대비 **≥ 4.5:1**을 유지한다. 사진을 균일하게 어둡게 덮거나, 글자에 두꺼운 외곽선을 두르지 않는다(그림자는 검정 α ≤ 150, blur로만).
- 등급·상태를 색만으로 전달하지 않는다(문자·체크·라벨 병기).
- 날씨 아이콘을 벡터로 그리지 않는다(하늘 사진이 날씨를 말한다). 유일한 벡터 표식은 조선 낙관.
- 절차적 하늘 합성·이미지 재생성 금지(고정 플레이트 + `ImageOps.fit`).
- 구현과 이 문서가 어긋나면 **구현(`render.py`)이 원본(source of truth)** 이다 — 문서를 고친다.

---

## 12. 이 저장소(history-weather-atlas)에서의 적용

### 12.1 M4 카드 템플릿
- `templates/card.html` + 헤드리스 Chromium 1080×1350 캡처는 **§2–§10 토큰 그대로** 만든다(폰트는 저장소에 동봉한 동일 OFL 가변 폰트).
- `weather.condition` → §4 테마 5종. 새 condition은 플레이트 1장 + 테마 1항목 추가로만 늘린다.
- 카드 데이터 매핑은 SPEC §8의 `cardTone`·`conditionCode`를 쓰되, 구현된 테마에 없는 톤은 아래 표대로 처리한다.

### 12.2 웹 UI 환산 (M3)

```css
:root {
  /* canvas / rhythm */
  --hwa-ratio: 4 / 5;            /* 카드 1080×1350 */
  --hwa-margin: 72px;            /* 1080 기준 → 웹은 clamp() 비례 환산 */
  --hwa-radius-pill: 999px;       /* 항상 h/2 */
  --hwa-radius-card: 24px;
  --hwa-radius-panel: 30px;
  --hwa-radius-inset: 20px;

  /* type */
  --hwa-font-sans: "Noto Sans KR", system-ui, sans-serif;
  --hwa-font-serif: "Noto Serif KR", Georgia, serif;
  --hwa-w-regular: 400; --hwa-w-medium: 500; --hwa-w-semibold: 600;
  --hwa-w-bold: 700; --hwa-w-extrabold: 800; --hwa-w-black: 900;

  /* glass (accent/panel_tint·panel_dark_a는 테마별 값) */
  --hwa-glass-blur: 12px;                        /* 카드 blur 22 */
  --hwa-glass-blur-story: 14px;                  /* 카드 blur 26 */
  --hwa-glass-tint-a: 0.063;                     /* tint_a 16 ≈ .063, 지표 카드 14 ≈ .055 */
  --hwa-glass-border-a: 0.21;                    /* border_a 54 ≈ .212, 48 ≈ .188 */
  --hwa-glass-border-w: 1.4px;
  --hwa-glass-smoke: 4, 10, 20;                  /* dark_a: 카드 테마값, 해설 패널 +26 */
  --hwa-shadow-y: 10px; --hwa-shadow-blur: 32px;
  --hwa-shadow-a: 0.30;                          /* shadow_a 76 ≈ .298, 60 ≈ .235 */

  /* scrim / vignette */
  --hwa-scrim-color: 4, 10, 23;                  /* (0.015, 0.04, 0.085) */
  --hwa-scrim-max: 0.94;
  --hwa-vignette-story: 0.42;
}
```

- 유리 패널 CSS 환산: `background: linear-gradient(rgba(var(--tint), var(--hwa-glass-tint-a)), rgba(var(--tint), var(--hwa-glass-tint-a))), rgba(4,10,20, var(--panel-dark-a)); border: 1.4px solid rgba(255,255,255,.21); backdrop-filter: blur(12px); box-shadow: 0 10px 32px rgba(0,0,0,.30);`
- **테마 팔레트**(`text`·`accent`·`panel_tint`·`panel_dark_a`·`vignette`)는 §4 표를 CSS 변수/JS 객체로 그대로 옮긴다.
- 타이포 크기는 1080 기준 px을 기준 비율(예: 컨테이너 폭 / 1080)로 환산하고, 줄높이 배율(1.28·1.24·1.54·1.56·1.36)은 그대로 쓴다.
- 해설 배경은 같은 하늘 플레이트 + `filter: blur(22px) brightness(.40)` + 쿨톤 곱/리프트(§3.3)를 CSS 필터로 재현한다.

### 12.3 `conditionCode` / `cardTone` ↔ 구현 테마 매핑

| SPEC `conditionCode` | SPEC `cardTone` | 구현 테마 | 상태 |
|---|---|---|---|
| `clear`, `cold` | `clear-cold` | `clear_cold` | ✅ 구현됨 |
| `partly-cloudy`, `overcast`, `wind` | `cloud-cold` | `partly_cloudy_freezing` | ✅ 구현됨(차선 매핑) |
| `drizzle` | `drizzle-night` | `drizzle_night` | ✅ 구현됨(밤 전용) |
| `heavy-rain` (조선 사료) | `joseon-ink`, `downpour` | `heavy_rain_joseon` (+ 雨 낙관) | ✅ 구현됨 — **조선 사료 전용**, 다른 시대 폭우에 쓰지 않는다 |
| `snow` | `snow` | `snow_heavy` | ✅ 구현됨(보너스) |
| `rain`, `shower`, `thunderstorm`, `fog`, `sleet`, `hot`, `unknown` | `clear-mild`, `cloud-mild`, `rain` | — | ⏳ 미구현 — M4 전 플레이트 + 테마 추가(임의로 다른 테마에 억지 매핑하지 않는다) |

---

## 13. 데이터 → 디자인 계약 (요약)

| 필드 | 디자인에 쓰이는 곳 |
|---|---|
| `weather.kind` | `instrument` = Sans 수치형 / `qualitative` = Serif 사료형(히어로·제목·섹션 제목·지표 값 전환) |
| `weather.condition` | 테마 선택(§4) — 플레이트·팔레트·스크림·그레인 |
| `hero_kicker` · `event_kicker` · `date_pill_note` | 선택 라벨 |
| `event_title` · `event_line` · `place` | 슬라이드 1 제목·요약·장소, 슬라이드 2 제목·(장소) |
| `metrics[]` | 사료 카드 지표 3칸 직접 지정(`value_family: "serif"` 가능) |
| `seal_glyph` · `original_text` | 낙관 글자 · 사료 히어로 원문 |
| `source` · `footer_note` | 커버 푸터 |
| `story.badge` · `story.ribbon` · `story.sections[]` · `story.source` · `story.weather_source` | 해설 리본·배지·섹션·푸터 |

---

*고정 이후 변경 절차: 렌더러 구현 수정 → 카드 재렌더 → 시각 검수 → 이 문서 갱신 → 카드 렌더러 DESIGN.md 동기화.*
