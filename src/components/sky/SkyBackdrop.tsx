import { useEffect, useState } from 'preact/hooks';
import type { CardTone, ConditionCode, EraCode } from '@/types/event';
import { buildSkyGradientCss } from '@/lib/theme';

export type SkyPlateId =
  | 'clear_cold'
  | 'partly_cloudy_freezing'
  | 'drizzle_night'
  | 'heavy_rain_joseon'
  | 'snow_heavy';

export interface SkyPlateTheme {
  id: SkyPlateId;
  imagePath: string;
  text: string;
  accent: string;
  panelTintRgb: string;
  panelDarkAlpha: number;
  storyDarkAlpha: number;
  vignette: number;
  scrimRgb: string;
}

/**
 * Exact visual design tokens locked in docs/DESIGN.md (§3, §4, §12.2).
 */
export const SKY_PLATE_THEMES: Record<SkyPlateId, SkyPlateTheme> = {
  clear_cold: {
    id: 'clear_cold',
    imagePath: '/sky/clear_cold.png',
    text: '#FFFFFF',
    accent: '#FFD9A0',
    panelTintRgb: '204, 229, 255',
    panelDarkAlpha: 80 / 255,
    storyDarkAlpha: 106 / 255,
    vignette: 0.22,
    scrimRgb: '5, 13, 28',
  },
  partly_cloudy_freezing: {
    id: 'partly_cloudy_freezing',
    imagePath: '/sky/partly_cloudy_freezing.png',
    text: '#FFFFFF',
    accent: '#FFC28A',
    panelTintRgb: '206, 228, 242',
    panelDarkAlpha: 68 / 255,
    storyDarkAlpha: 94 / 255,
    vignette: 0.20,
    scrimRgb: '5, 13, 26',
  },
  drizzle_night: {
    id: 'drizzle_night',
    imagePath: '/sky/drizzle_night.png',
    text: '#FFFFFF',
    accent: '#CDBFFF',
    panelTintRgb: '222, 218, 255',
    panelDarkAlpha: 34 / 255,
    storyDarkAlpha: 60 / 255,
    vignette: 0.30,
    scrimRgb: '4, 5, 15',
  },
  heavy_rain_joseon: {
    id: 'heavy_rain_joseon',
    imagePath: '/sky/heavy_rain_joseon.png',
    text: '#F7EFE2',
    accent: '#F0B58D',
    panelTintRgb: '246, 235, 214',
    panelDarkAlpha: 30 / 255,
    storyDarkAlpha: 56 / 255,
    vignette: 0.32,
    scrimRgb: '3, 6, 9',
  },
  snow_heavy: {
    id: 'snow_heavy',
    imagePath: '/sky/snow_heavy.png',
    text: '#FFFFFF',
    accent: '#DCEBFF',
    panelTintRgb: '214, 230, 250',
    panelDarkAlpha: 66 / 255,
    storyDarkAlpha: 92 / 255,
    vignette: 0.20,
    scrimRgb: '5, 10, 23',
  },
};

/**
 * Resolve event weather condition + card tone to one of the 5 real photographic plates
 * in `public/sky/*.png` following docs/DESIGN.md §12.4.
 */
export function resolveSkyPlate(
  tone: CardTone,
  conditionCode: ConditionCode,
  era?: EraCode,
): SkyPlateTheme {
  // Joseon documentary sky plate is reserved exclusively for Joseon ink/rain records
  if (tone === 'joseon-ink' || (era === 'joseon' && (conditionCode === 'heavy-rain' || conditionCode === 'rain'))) {
    return SKY_PLATE_THEMES.heavy_rain_joseon;
  }
  if (conditionCode === 'snow' || conditionCode === 'sleet' || tone === 'snow') {
    return SKY_PLATE_THEMES.snow_heavy;
  }
  if (
    conditionCode === 'drizzle' ||
    conditionCode === 'rain' ||
    conditionCode === 'heavy-rain' ||
    conditionCode === 'shower' ||
    conditionCode === 'thunderstorm' ||
    tone === 'drizzle-night' ||
    tone === 'rain' ||
    tone === 'downpour'
  ) {
    return SKY_PLATE_THEMES.drizzle_night;
  }
  if (
    conditionCode === 'clear' ||
    conditionCode === 'cold' ||
    conditionCode === 'hot' ||
    tone === 'clear-cold' ||
    tone === 'clear-mild'
  ) {
    return SKY_PLATE_THEMES.clear_cold;
  }
  return SKY_PLATE_THEMES.partly_cloudy_freezing;
}

export interface SkyBackdropProps {
  tone: CardTone;
  conditionCode: ConditionCode;
  era?: EraCode;
  /** 0 = crisp weather cover plate, 1 = blurred (22px) + darkened (x0.40) + cool-toned story backdrop */
  blurProgress?: number;
  className?: string;
}

/**
 * Photographic sky-plate backdrop (docs/DESIGN.md §1-1, §3, §12.2).
 * Zero procedural Canvas/WebGL/SVG sky or cloud drawing.
 * Falls back to dark gradient ONLY if the image asset fails to load.
 */
export function SkyBackdrop({
  tone,
  conditionCode,
  era,
  blurProgress = 0,
  className = '',
}: SkyBackdropProps) {
  const plate = resolveSkyPlate(tone, conditionCode, era);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [plate.imagePath]);

  const p = Math.max(0, Math.min(1, blurProgress));
  // docs/DESIGN.md §3.3 & §12.2: story backdrop = blur(22px) + brightness(0.40) + cool-tone lift + vignette(0.42)
  const blurPx = (p * 22).toFixed(1);
  const brightness = (1 - p * 0.6).toFixed(3); // 1.000 -> 0.400
  const scale = (1 + p * 0.07).toFixed(3); // hides blur edges cleanly
  const vignetteStrength = (plate.vignette + p * (0.42 - plate.vignette)).toFixed(3);

  return (
    <div
      class={`pointer-events-none fixed inset-0 overflow-hidden bg-[#060b14] ${className}`}
      style={imgFailed ? { background: buildSkyGradientCss(tone) } : undefined}
      aria-hidden="true"
    >
      {/* Fixed photographic sky plate (background-size: cover; background-position: center) */}
      {!imgFailed && (
        <img
          src={plate.imagePath}
          alt=""
          decoding="async"
          onError={() => setImgFailed(true)}
          class="absolute inset-0 h-full w-full object-cover object-center will-change-transform"
          style={{
            filter: `blur(${blurPx}px) brightness(${brightness})`,
            transform: `scale(${scale})`,
          }}
        />
      )}

      {/* docs/DESIGN.md §3.3 cool-tone atmospheric tint & lift as story blurs in */}
      <div
        class="absolute inset-0 transition-opacity duration-150"
        style={{
          background:
            'linear-gradient(180deg, rgba(14, 24, 46, 0.36) 0%, rgba(10, 18, 36, 0.24) 55%, rgba(8, 14, 28, 0.48) 100%)',
          opacity: (0.12 + p * 0.56).toFixed(3),
        }}
      />

      {/* docs/DESIGN.md §3.2 non-uniform scrim: keeps sky photo alive while securing >=4.5:1 text contrast */}
      <div
        class="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, rgba(${plate.scrimRgb}, 0.44) 0%, rgba(${plate.scrimRgb}, 0.16) 28%, rgba(${plate.scrimRgb}, 0.42) 58%, rgba(${plate.scrimRgb}, 0.84) 100%)`,
        }}
      />

      {/* docs/DESIGN.md §3.2 & §3.3 radial vignette */}
      <div
        class="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at 50% 42%, rgba(0, 0, 0, 0) 42%, rgba(2, 6, 14, ${vignetteStrength}) 100%)`,
        }}
      />
    </div>
  );
}
