import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  buildCustomRecordId,
  DEFAULT_CUSTOM_TITLE,
  deleteCustomDay,
  fetchArchiveDayWeather,
  formatKoreanIsoDate,
  getYesterdayKstIso,
  loadCustomDays,
  MIN_ARCHIVE_DATE,
  saveCustomDay,
  searchCities,
  validateCustomDate,
  type CitySearchResult,
  type CustomDayRecord,
} from '@/lib/custom-day';
import { getWeatherEmoji } from '@/lib/theme';
import { isFiniteNumber } from '@/lib/safe-url';
import { useAnimatedPresence } from '@/lib/use-animated-presence';
import { useFocusTrap } from '@/lib/use-focus-trap';

export interface CustomDayModalProps {
  open: boolean;
  onSelectRecord: (record: CustomDayRecord) => void;
  onClose: () => void;
}

export function CustomDayModal({ open, onSelectRecord, onClose }: CustomDayModalProps) {
  const yesterdayIso = useMemo(() => getYesterdayKstIso(), []);

  const [title, setTitle] = useState('');
  const [dateIso, setDateIso] = useState('');
  const [cityQuery, setCityQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState<CitySearchResult | null>(null);
  const [cityResults, setCityResults] = useState<CitySearchResult[]>([]);
  const [searchingCity, setSearchingCity] = useState(false);
  const [citySearchError, setCitySearchError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedDays, setSavedDays] = useState<CustomDayRecord[]>([]);

  const searchAbortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { mounted, phase } = useAnimatedPresence(open, 160);

  useFocusTrap(open, panelRef);

  useEffect(() => {
    if (!open) return;
    setSavedDays(loadCustomDays());
    setFormError(null);
    setCitySearchError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Debounced Open-Meteo Geocoding search
  useEffect(() => {
    if (!open) return;
    const q = cityQuery.trim();
    if (!q || (selectedCity && q === selectedCity.name)) {
      setCityResults([]);
      setSearchingCity(false);
      setCitySearchError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      setSearchingCity(true);
      setCitySearchError(null);

      searchCities(q, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) {
            setCityResults(results);
            if (results.length === 0) {
              setCitySearchError('검색 결과가 없습니다. 도시 이름을 다시 입력해 주세요.');
            }
          }
        })
        .catch((err) => {
          if (!controller.signal.aborted) {
            setCitySearchError(err instanceof Error ? err.message : '도시 검색에 실패했습니다.');
            setCityResults([]);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingCity(false);
        });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      searchAbortRef.current?.abort();
    };
  }, [cityQuery, selectedCity, open]);

  if (!mounted) return null;

  const dateValidation = dateIso ? validateCustomDate(dateIso) : null;

  const handleDateChange = (val: string) => {
    setDateIso(val);
    setFormError(null);
  };

  const handlePickCity = (city: CitySearchResult) => {
    setSelectedCity(city);
    setCityQuery(city.name);
    setCityResults([]);
    setCitySearchError(null);
    setFormError(null);
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setFormError(null);

    const check = validateCustomDate(dateIso);
    if (!check.ok) {
      setFormError(check.message);
      return;
    }

    let city = selectedCity;
    if (!city && cityQuery.trim()) {
      try {
        setSubmitting(true);
        const matches = await searchCities(cityQuery.trim());
        if (matches.length > 0) {
          city = matches[0];
          setSelectedCity(city);
        }
      } catch {
        // Fall through to error message
      }
    }

    if (!city) {
      setSubmitting(false);
      setFormError('장소를 검색해서 선택해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      const weather = await fetchArchiveDayWeather(city.latitude, city.longitude, dateIso);
      const effectiveDate = weather.resolvedDate ?? dateIso;
      const record: CustomDayRecord = {
        id: buildCustomRecordId(effectiveDate, city.latitude, city.longitude),
        title: title.trim() || DEFAULT_CUSTOM_TITLE,
        date: effectiveDate,
        city: city.name,
        country: city.country,
        lat: city.latitude,
        lon: city.longitude,
        weather,
        createdAt: new Date().toISOString(),
      };
      const updated = saveCustomDay(record);
      setSavedDays(updated);
      onSelectRecord(record);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '과거 날씨를 조회하지 못했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSaved = (e: MouseEvent, id: string) => {
    e.stopPropagation();
    setSavedDays(deleteCustomDay(id));
  };

  return (
    <div
      class={`fixed inset-0 z-[60] flex items-end justify-center bg-[var(--hwa-scrim)] backdrop-blur-sm sm:items-center sm:p-4 ${
        phase === 'enter' ? 'hwa-scrim-in' : 'hwa-scrim-out'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-day-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        class={`hwa-liquid-popover max-h-[90dvh] w-full max-w-[440px] overflow-y-auto rounded-t-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[var(--hwa-text)] sm:rounded-3xl sm:p-6 ${
          phase === 'enter' ? 'hwa-sheet-in' : 'hwa-sheet-out'
        }`}
      >
        <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--hwa-border-strong)] sm:hidden" />

        {/* Header */}
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="text-base leading-none" aria-hidden="true">🎂</span>
            <h2 id="custom-day-title" class="text-base font-bold tracking-[-0.02em] text-[var(--hwa-text)]">
              내 날의 하늘
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            class="relative flex h-9 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3.5 text-xs font-medium text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
          >
            닫기
          </button>
        </div>

        <form onSubmit={handleSubmit} class="mt-4 space-y-4">
          {/* Title (optional) */}
          <div class="space-y-1.5">
            <label for="hwa-custom-title" class="block text-xs font-semibold text-[var(--hwa-text-secondary)]">
              제목 <span class="font-normal text-[var(--hwa-text-muted)]">(선택)</span>
            </label>
            <input
              id="hwa-custom-title"
              type="text"
              maxLength={40}
              value={title}
              onInput={(e) => setTitle((e.currentTarget as HTMLInputElement).value)}
              placeholder={DEFAULT_CUSTOM_TITLE}
              class="h-10 w-full rounded-xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 text-sm font-medium text-[var(--hwa-text)] placeholder:text-[var(--hwa-text-muted)] focus:border-[var(--hwa-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)]"
            />
          </div>

          {/* Date (1940-01-01 ~ yesterday) */}
          <div class="space-y-1.5">
            <label for="hwa-custom-date" class="block text-xs font-semibold text-[var(--hwa-text-secondary)]">
              날짜 <span class="font-normal text-[var(--hwa-text-muted)]">(1940년 ~ 어제)</span>
            </label>
            <input
              id="hwa-custom-date"
              type="date"
              min={MIN_ARCHIVE_DATE}
              max={yesterdayIso}
              value={dateIso}
              onInput={(e) => handleDateChange((e.currentTarget as HTMLInputElement).value)}
              class="h-10 w-full rounded-xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 text-sm font-medium tabular-nums text-[var(--hwa-text)] focus:border-[var(--hwa-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)]"
              required
            />
            {dateValidation && !dateValidation.ok && (
              <p class="text-[11px] font-medium text-rose-500 dark:text-rose-300" role="alert">
                {dateValidation.message}
              </p>
            )}
          </div>

          {/* City Search (Open-Meteo Geocoding) */}
          <div class="relative space-y-1.5">
            <label for="hwa-custom-city" class="block text-xs font-semibold text-[var(--hwa-text-secondary)]">
              장소
            </label>
            <div class="relative">
              <input
                id="hwa-custom-city"
                type="text"
                value={cityQuery}
                onInput={(e) => {
                  const val = (e.currentTarget as HTMLInputElement).value;
                  setCityQuery(val);
                  if (selectedCity && val !== selectedCity.name) {
                    setSelectedCity(null);
                  }
                  setFormError(null);
                }}
                placeholder="도시 이름 검색 (예: 서울, 부산, 도쿄)"
                autocomplete="off"
                class="h-10 w-full rounded-xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 pr-9 text-sm font-medium text-[var(--hwa-text)] placeholder:text-[var(--hwa-text-muted)] focus:border-[var(--hwa-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)]"
                required
              />
              {searchingCity && (
                <span class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-[var(--hwa-text-muted)]">
                  …
                </span>
              )}
            </div>

            {selectedCity && (
              <p class="text-[11px] font-medium tabular-nums text-[var(--hwa-accent-text)]">
                선택됨: {selectedCity.name}
                {selectedCity.admin1 ? `, ${selectedCity.admin1}` : ''}
                {selectedCity.country ? ` · ${selectedCity.country}` : ''} ({selectedCity.latitude.toFixed(2)}°, {selectedCity.longitude.toFixed(2)}°)
              </p>
            )}

            {cityResults.length > 0 && (
              <ul
                role="listbox"
                aria-label="도시 검색 결과"
                class="mt-1 divide-y divide-[var(--hwa-border-subtle)] overflow-hidden rounded-xl border border-[var(--hwa-border)] bg-[var(--hwa-surface)] shadow-[var(--hwa-shadow-soft)]"
              >
                {cityResults.map((city) => (
                  <li key={city.id}>
                    <button
                      type="button"
                      role="option"
                      onClick={() => handlePickCity(city)}
                      class="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition hover:bg-[var(--hwa-surface-subtle)]"
                    >
                      <span class="min-w-0 truncate font-semibold text-[var(--hwa-text)]">
                        {city.name}
                        {city.admin1 ? ` · ${city.admin1}` : ''}
                      </span>
                      <span class="shrink-0 text-[11px] text-[var(--hwa-text-muted)]">
                        {city.country}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {citySearchError && (
              <p class="text-[11px] font-medium text-[var(--hwa-text-muted)]" role="alert">
                {citySearchError}
              </p>
            )}
          </div>

          {formError && (
            <p class="text-xs font-semibold text-rose-500 dark:text-rose-300" role="alert">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || Boolean(dateValidation && !dateValidation.ok)}
            class="flex h-11 w-full items-center justify-center rounded-full bg-[var(--hwa-chip-active-bg)] text-sm font-bold text-[var(--hwa-chip-active-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? '그날의 날씨를 조회하는 중…' : '그날의 하늘 보기'}
          </button>
        </form>

        {/* Browser-local Saved Custom Days */}
        {savedDays.length > 0 && (
          <section class="mt-5 border-t border-[var(--hwa-border-subtle)] pt-4">
            <p class="text-xs font-bold text-[var(--hwa-text-muted)]">
              이 브라우저에 저장된 날 ({savedDays.length})
            </p>
            <ul class="mt-2 divide-y divide-[var(--hwa-border-subtle)]">
              {savedDays.map((item) => (
                <li key={item.id} class="flex items-center justify-between gap-2 py-2">
                  <button
                    type="button"
                    onClick={() => onSelectRecord(item)}
                    class="flex min-w-0 flex-1 items-center gap-2.5 text-left transition hover:opacity-80"
                  >
                    <span class="shrink-0 text-base leading-none" aria-hidden="true">
                      {getWeatherEmoji(item.weather.conditionCode)}
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-xs font-bold text-[var(--hwa-text)]">
                        {item.title}
                      </span>
                      <span class="block truncate text-[11px] tabular-nums text-[var(--hwa-text-muted)]">
                        {formatKoreanIsoDate(item.date)} · {item.city}
                        {isFiniteNumber(item.weather.tempMeanC)
                          ? ` · ${item.weather.tempMeanC.toFixed(1)}°C`
                          : ''}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteSaved(e, item.id)}
                    class="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs text-[var(--hwa-text-muted)] transition after:absolute after:-inset-1.5 hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)]"
                    aria-label={`${item.title} 삭제`}
                    title="삭제"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p class="mt-4 border-t border-[var(--hwa-border-subtle)] pt-3 text-[11px] leading-relaxed text-[var(--hwa-text-muted)]">
          입력한 기록은 서버로 전송되지 않고 이 브라우저에만 저장됩니다.
        </p>
      </div>
    </div>
  );
}
