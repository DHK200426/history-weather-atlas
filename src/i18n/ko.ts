import type { EraCode, WeatherGrade } from '@/types/event';

export interface Messages {
  site: {
    name: string;
    englishName: string;
    tagline: string;
    description: string;
  };
  nav: {
    selectDate: string;
    randomDate: string;
    today: string;
    prevDay: string;
    nextDay: string;
    about: string;
    close: string;
    backToMap: string;
  };
  filters: {
    all: string;
    kr: string;
    world: string;
    gradePrefix: string;
  };
  map: {
    loading: string;
    eventsOnDay: string;
    emptyTitle: string;
    emptyDescription: string;
    tryAvailableDate: string;
    swipeHint: string;
    openDetail: string;
    clusterCount: string;
  };
  weather: {
    noNumericTemp: string;
    documentaryNotice: string;
    tempMinMax: string;
    precip: string;
    windMax: string;
    stationDistance: string;
    rawTextHeading: string;
    calendarNoteHeading: string;
    uncertaintyHeading: string;
    sourceHeading: string;
    verifiedDate: string;
    gridAverageWarning: string;
    grades: Record<
      WeatherGrade,
      {
        badge: string;
        name: string;
        shortDesc: string;
        detailDesc: string;
      }
    >;
  };
  detail: {
    scrollForStory: string;
    summaryHeading: string;
    weatherContextHeading: string;
    significanceHeading: string;
    sourcesHeading: string;
    trustDrawerTitle: string;
    openTrustDrawer: string;
    share: string;
    downloadCard: string;
    copiedLink: string;
    cardComingSoon: string;
  };
  eras: Record<EraCode, string>;
  about: {
    title: string;
    intro: string;
    principlesTitle: string;
    principles: string[];
    stackTitle: string;
    supportTitle: string;
    supportDescription: string;
    supportLabel: string;
    noAdsNote: string;
  };
  notFound: {
    code: string;
    title: string;
    description: string;
    backHome: string;
    availableDatesHeading: string;
  };
  onboarding: {
    title: string;
    subtitle: string;
    steps: [string, string, string];
    start: string;
    reopenLabel: string;
  };
  customDay: {
    title: string;
    sameDayHistoryHeading: string;
    sameDayEmptyLink: string;
    timeSlots: {
      dawn: string;
      day: string;
      dusk: string;
      night: string;
    };
    basisDailyMean: string;
    saveStoryCard: string;
    copyShareLink: string;
    registerAnother: string;
    privacyCaution: string;
    generatingPostcard: string;
    savedPostcard: string;
    sharedPostcard: string;
    postcardError: string;
    copiedLink: string;
    pinBadge: string;
    pinOnMap: string;
    showOnMap: string;
    unpinPin: string;
    pinnedNote: string;
    saveSharedPin: string;
    savedSharedPin: string;
    sharedPinTag: string;
    removedPin: string;
    dismissedSharedPin: string;
    invalidMyDayLink: string;
    deletePinLabel: string;
    dismissSharedPinLabel: string;
    loadingSharedLink: string;
    sharedPinLoadError: string;
  };
}

export const ko: Messages = {
  site: {
    name: '그날의 하늘',
    englishName: 'History Weather Atlas',
    tagline: '날짜를 고르면, 세계 지도 위 그날의 역사와 실제 날씨가 켜집니다.',
    description:
      '삼국·조선 사료부터 관측소 실측과 ERA5 재분석까지 — 날짜(MM-DD)별로 한국사·세계사 사건의 좌표와 실제 역사 기상 기록을 탐색하는 정적 웹 아카이브.',
  },
  nav: {
    selectDate: '날짜 선택',
    randomDate: '랜덤 날짜',
    today: '오늘',
    prevDay: '이전 날',
    nextDay: '다음 날',
    about: '소개',
    close: '닫기',
    backToMap: '지도',
  },
  filters: {
    all: '전체',
    kr: '한국사',
    world: '세계사',
    gradePrefix: '등급',
  },
  map: {
    loading: '세계지도를 불러오는 중…',
    eventsOnDay: '건',
    emptyTitle: '이 날짜에는 기록이 없습니다',
    emptyDescription: '검증된 다른 날짜를 선택해 보세요.',
    tryAvailableDate: '기록 있는 날짜 보기',
    swipeHint: '',
    openDetail: '상세',
    clusterCount: '건',
  },
  weather: {
    noNumericTemp: '기온 미측정',
    documentaryNotice: '사료 원문의 정성 기록만 존재하며 기온 수치를 추정하지 않습니다.',
    tempMinMax: '최저 / 최고',
    precip: '강수량',
    windMax: '최대 풍속',
    stationDistance: '관측·격자 거리',
    rawTextHeading: '사료 원문 인용',
    calendarNoteHeading: '역법 변환 안내',
    uncertaintyHeading: '공간 해상도 · 오차 안내',
    sourceHeading: '기상 데이터 출처',
    verifiedDate: '최종 출처 확인일',
    gridAverageWarning: '격자 평균값 — 국지 기상과 차이가 있을 수 있습니다.',
    grades: {
      S: {
        badge: 'S · 실측/직접기록',
        name: 'S등급 — 관측소 실측 · 한양 승정원일기',
        shortDesc: '지상관측소 실측(≤50km) 또는 한양 승정원일기 당일 직접 기록',
        detailDesc:
          '기상청 ASOS·Met Office HadCET 등 지점 실측 관측 기록이거나, 한양 도심의 당일 하늘을 직접 적은 승정원일기 원문 기록입니다.',
      },
      A: {
        badge: 'A · ERA5 재분석',
        name: 'A등급 — ERA5 재분석 (~25km 격자)',
        shortDesc: '1940년 이후 Copernicus ERA5 ~25km 격자 재분석 추정값',
        detailDesc:
          '전 지구 관측 자료와 기상 모델을 결합한 Copernicus ERA5(~25km 격자) 일별 재분석 값입니다. 사건 좌표에서 가장 가까운 격자 중심까지의 거리를 함께 표기합니다.',
      },
      B: {
        badge: 'B · 20CRv3 광역',
        name: 'B등급 — 20CRv3 광역 재분석 (~75km 격자)',
        shortDesc: '1806~1939년 NOAA 20CRv3 광역 격자 추정값 (오차 범위 큼)',
        detailDesc:
          '근대 이전 지표 기압 관측을 바탕으로 재구성한 광역 재분석(~75km 격자) 값입니다. 현대 관측 대비 불확실성이 크므로 오차 안내를 반드시 함께 표시합니다.',
      },
      C: {
        badge: 'C · 사료 원문',
        name: 'C등급 — 역사 사료 정성 기록',
        shortDesc: '기온 수치 없이 사료 원문과 한자 낙관으로만 표기',
        detailDesc:
          '기상 계측 이전 시대의 조선왕조실록·각사등록·삼국사기·고려사 등 사료 기록입니다. 존재하지 않는 °C 숫자를 추정하거나 날조하지 않습니다.',
      },
    },
  },
  detail: {
    scrollForStory: '해설 읽기',
    summaryHeading: '그날의 사건',
    weatherContextHeading: '당일의 하늘',
    significanceHeading: '역사적 맥락',
    sourcesHeading: '참고 출처',
    trustDrawerTitle: '데이터 신뢰도 · 출처',
    openTrustDrawer: '출처 보기',
    share: '공유',
    downloadCard: '카드 저장',
    copiedLink: '링크를 복사했습니다',
    cardComingSoon: '카드 PNG 생성 준비 중',
  },
  eras: {
    'three-kingdoms': '한국사 · 삼국~남북국',
    goryeo: '한국사 · 고려',
    joseon: '한국사 · 조선',
    'korean-modern': '한국사 · 근현대',
    'world-ancient': '세계사 · 고대',
    'world-medieval': '세계사 · 중세',
    'world-modern': '세계사 · 근현대',
  },
  about: {
    title: '그날의 하늘 (History Weather Atlas)',
    intro:
      '특정 날짜(MM-DD)를 선택하면 다크 에디토리얼 세계지도 위에 한국사·세계사 사건이 좌표로 켜지고, 그날 그곳의 실제 역사 기상 데이터를 함께 읽을 수 있는 정적 아카이브입니다.',
    principlesTitle: '데이터 정직성 원칙',
    principles: [
      '사료 등급(C 및 사료 기반 S)에는 기온(°C)·강수량 수치를 절대 추정하거나 날조하지 않습니다.',
      '모든 사건과 기상 수치는 직접 확인한 1차 사료·공공 기상 기록·재분석 API 요청 URL을 그대로 남깁니다.',
      '사건에 날씨가 영향을 미쳤다는 역사적 근거가 없으면 인과관계를 억지로 엮지 않고 계절감과 대기 분위기만 서술합니다.',
      '1582년 이전 율리우스력 및 조선 음력·윤달 환산 사건은 양력 날짜 키와 원기록 역법 메모를 함께 제공합니다.',
    ],
    stackTitle: '2,000년 다층 기상 스택',
    supportTitle: '후원',
    supportDescription:
      '프로젝트 유지와 역사 기상 아카이브 확장을 응원해 주실 분은 아래 링크로 후원하실 수 있습니다.',
    supportLabel: '웹호스팅비 지원하기',
    noAdsNote: '',
  },
  notFound: {
    code: '404 · 기록 없음',
    title: '찾으시는 그날의 하늘을 발견하지 못했습니다',
    description:
      '요청하신 날짜나 사건 주소가 아직 아카이브에 없거나 잘못된 경로입니다. 검증된 기록이 남아 있는 날짜로 이동해 보세요.',
    backHome: '첫 화면으로 돌아가기',
    availableDatesHeading: '검증된 기록이 있는 날짜',
  },
  onboarding: {
    title: '그날의 하늘',
    subtitle: '역사적 사건이 일어난 그날, 그곳의 실제 하늘을 기록합니다.',
    steps: [
      '날짜와 지도에서 사건 선택',
      '좌우 스와이프로 같은 날 사건 이동',
      '내 날로 생일과 기념일 하늘 저장',
    ],
    start: '시작하기',
    reopenLabel: '사용법',
  },
  customDay: {
    title: '내 날의 하늘',
    sameDayHistoryHeading: '같은 날 다른 해에는 이런 하늘이었어요',
    sameDayEmptyLink: '다른 날짜 지도에서 보기',
    timeSlots: {
      dawn: '새벽',
      day: '낮',
      dusk: '노을',
      night: '밤',
    },
    basisDailyMean: '일평균',
    saveStoryCard: '9:16 이미지 저장',
    copyShareLink: '공유 링크 복사',
    registerAnother: '다른 날 조회',
    privacyCaution:
      '공유 링크에는 제목·날짜·장소가 그대로 포함됩니다. 실명이나 민감한 정보는 입력하지 마세요.',
    generatingPostcard: '9:16 엽서 이미지를 만드는 중…',
    savedPostcard: '9:16 엽서 PNG를 저장했어요',
    sharedPostcard: '9:16 엽서 이미지를 공유했어요',
    postcardError: '엽서 이미지를 생성하지 못했습니다',
    copiedLink: '공유 링크를 복사했어요',
    pinBadge: '내 날',
    pinOnMap: '지도에 핀 표시',
    showOnMap: '지도에서 보기',
    unpinPin: '핀 해제',
    pinnedNote: '지도에 내 날 핀으로 표시됨',
    saveSharedPin: '내 목록에 저장',
    savedSharedPin: '내 날 목록에 저장했어요',
    sharedPinTag: '공유받은 핀',
    removedPin: '내 날 핀을 삭제했어요',
    dismissedSharedPin: '공유받은 핀을 닫았어요',
    invalidMyDayLink: '유효하지 않은 공유 링크입니다 (1940년~어제 날짜만 지원).',
    deletePinLabel: '내 날 핀 삭제',
    dismissSharedPinLabel: '공유받은 핀 닫기',
    loadingSharedLink: '공유된 날의 하늘을 불러오는 중…',
    sharedPinLoadError: '공유된 날의 기상 정보를 불러오지 못했습니다.',
  },
};
