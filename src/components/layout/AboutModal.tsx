import { useEffect } from 'preact/hooks';
import type { Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import { getGradeToken } from '@/lib/theme';
import { SUPPORT_LINKS } from '@/lib/support';

export interface AboutModalProps {
  open: boolean;
  locale?: Locale;
  onClose: () => void;
}

const WEATHER_STACK = [
  { era: '1940 ~ 현재 (글로벌)', source: 'Open-Meteo · Copernicus ERA5 (~25km)', grade: 'A' as const },
  { era: '1904 ~ 현재 (한국)', source: '기상청 ASOS · NOAA GHCN-Daily 지점 실측', grade: 'S' as const },
  { era: '1806 ~ 1939 (글로벌)', source: 'NOAA-CIRES-DOE 20CRv3 (~75km)', grade: 'B' as const },
  { era: '1772 ~ 현재 (영국)', source: 'Met Office HadCET 일평균 관측 계열', grade: 'S' as const },
  { era: '1623 ~ 1910 (한양)', source: '국사편찬위원회 승정원일기 당일 기록', grade: 'S' as const },
  { era: 'BC 57 ~ 1494 (한국)', source: '조선왕조실록 · 각사등록 · 삼국사기 사료', grade: 'C' as const },
];

export function AboutModal({ open, locale = 'ko', onClose }: AboutModalProps) {
  const t = getMessages(locale);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-700/80 bg-[#0d131f] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-slate-100 shadow-2xl sm:rounded-3xl sm:p-7">
        <div class="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-700 sm:hidden" />

        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-[11px] font-medium tracking-[0.2em] text-amber-300/80 uppercase">
              {t.site.englishName}
            </p>
            <h2 id="about-modal-title" class="font-editorial mt-1 text-xl font-semibold text-white">
              {t.about.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            class="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            {t.nav.close}
          </button>
        </div>

        <p class="mt-4 text-sm leading-relaxed text-slate-300">{t.about.intro}</p>

        <section class="mt-6 space-y-2.5">
          <h3 class="text-xs font-semibold tracking-[0.16em] text-slate-400 uppercase">
            {t.about.principlesTitle}
          </h3>
          <ul class="space-y-2 text-xs leading-relaxed text-slate-300">
            {t.about.principles.map((rule) => (
              <li key={rule} class="flex gap-2">
                <span class="text-amber-300/80" aria-hidden="true">•</span>
                <span>{rule}</span>
              </li>
            ))}
          </ul>
        </section>

        <section class="mt-6 space-y-2.5">
          <h3 class="text-xs font-semibold tracking-[0.16em] text-slate-400 uppercase">
            {t.about.stackTitle}
          </h3>
          <div class="divide-y divide-slate-800/80 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/60">
            {WEATHER_STACK.map((row) => {
              const gt = getGradeToken(row.grade);
              return (
                <div key={row.era} class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div>
                    <p class="font-medium text-slate-200">{row.era}</p>
                    <p class="text-[11px] text-slate-400">{row.source}</p>
                  </div>
                  <span
                    class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                    style={{ color: gt.color, background: gt.bg, border: `1px solid ${gt.border}` }}
                  >
                    {row.grade}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Support Area */}
        <footer class="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-5">
          <p class="max-w-xs break-keep text-xs leading-relaxed text-slate-400">{t.about.supportDescription}</p>
          <div class="flex flex-wrap items-center gap-2">
            <a
              href={SUPPORT_LINKS.kofiUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3.5 text-xs font-medium text-slate-200 transition hover:border-amber-300/50 hover:bg-amber-400/10 hover:text-amber-100"
            >
              <span aria-hidden="true">☕</span>
              <span>{t.about.supportGlobalLabel}</span>
            </a>
            {SUPPORT_LINKS.domesticUrl && (
              <a
                href={SUPPORT_LINKS.domesticUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center rounded-full border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs text-slate-300 hover:border-slate-500"
              >
                {t.about.supportDomesticLabel}
              </a>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
