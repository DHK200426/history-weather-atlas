import { useEffect, useRef } from 'preact/hooks';
import type { CardTone, ConditionCode, EraCode, TimeOfDay } from '@/types/event';
import { buildSkyGradientCss, getCardToneToken } from '@/lib/theme';
import type { MoonPhaseInfo } from '@/lib/moon-phase';

export type SkyPlateId =
  | 'clear_cold'
  | 'partly_cloudy_freezing'
  | 'drizzle_night'
  | 'heavy_rain_joseon'
  | 'snow_heavy';

export interface SkyPlateTheme {
  id: SkyPlateId;
  text: string;
  accent: string;
  panelTintRgb: string;
  panelDarkAlpha: number;
  storyDarkAlpha: number;
  vignette: number;
  scrimRgb: string;
}

/**
 * Frosted glass & palette tokens from docs/DESIGN.md (§4, §12.2) shared across Detail & Story panels.
 */
export const SKY_PLATE_THEMES: Record<SkyPlateId, SkyPlateTheme> = {
  clear_cold: {
    id: 'clear_cold',
    text: '#FFFFFF',
    accent: '#BAE6FD',
    panelTintRgb: '204, 229, 255',
    panelDarkAlpha: 80 / 255,
    storyDarkAlpha: 106 / 255,
    vignette: 0.22,
    scrimRgb: '5, 13, 28',
  },
  partly_cloudy_freezing: {
    id: 'partly_cloudy_freezing',
    text: '#FFFFFF',
    accent: '#CBD5E1',
    panelTintRgb: '206, 228, 242',
    panelDarkAlpha: 68 / 255,
    storyDarkAlpha: 94 / 255,
    vignette: 0.20,
    scrimRgb: '5, 13, 26',
  },
  drizzle_night: {
    id: 'drizzle_night',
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
    text: '#FFFFFF',
    accent: '#DCEBFF',
    panelTintRgb: '214, 230, 250',
    panelDarkAlpha: 66 / 255,
    storyDarkAlpha: 92 / 255,
    vignette: 0.20,
    scrimRgb: '5, 10, 23',
  },
};

export function resolveSkyPlate(
  tone: CardTone,
  conditionCode: ConditionCode,
  era?: EraCode,
  timeOfDay?: TimeOfDay | null,
): SkyPlateTheme {
  if (tone === 'joseon-ink' || (era === 'joseon' && (conditionCode === 'heavy-rain' || conditionCode === 'rain'))) {
    return SKY_PLATE_THEMES.heavy_rain_joseon;
  }
  if (conditionCode === 'snow' || conditionCode === 'sleet' || tone === 'snow') {
    return SKY_PLATE_THEMES.snow_heavy;
  }
  if (
    timeOfDay === 'night' ||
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

export function getTimeOfDayBadge(timeOfDay?: TimeOfDay | null): { icon: string; label: string } | null {
  switch (timeOfDay) {
    case 'dawn':
      return { icon: '🌅', label: '새벽' };
    case 'morning':
      return { icon: '🌤️', label: '오전' };
    case 'afternoon':
      return { icon: '☀️', label: '낮 · 오후' };
    case 'dusk':
      return { icon: '🌇', label: '해 질 녘' };
    case 'night':
      return { icon: '🌙', label: '밤' };
    default:
      return null;
  }
}

export interface SkyCaptureResult {
  glCanvas: HTMLCanvasElement;
  fxCanvas: HTMLCanvasElement;
}

export interface SkyBackdropProps {
  tone: CardTone;
  conditionCode: ConditionCode;
  era?: EraCode;
  timeOfDay?: TimeOfDay | null;
  /** Astronomical lunar phase for night sky rendering (3D spherical terminator, earthshine, hemisphere) */
  moonPhase?: MoonPhaseInfo | null;
  /** Optional 0~100 hourly cloud cover percentage to refine volumetric clouds */
  cloudCoverPct?: number | null;
  /** 0 = crisp Slide 1 sky, 1 = blurred (22px) & darkened Slide 2/3 editorial backdrop */
  blurProgress?: number;
  /** Imperative hook: forces an immediate 1-frame render and returns the live WebGL + FX canvases */
  captureRef?: { current: (() => SkyCaptureResult | null) | null };
  /** Enable preserveDrawingBuffer only when canvas capture is needed (e.g. 9:16 postcard export) */
  preserveDrawingBuffer?: boolean;
  /** Pause rAF animation loop when occluded by an overlay (e.g. TrustDrawer) */
  paused?: boolean;
  /**
   * 'fixed' (default) pins the backdrop to the viewport. 'absolute' fills the nearest positioned
   * ancestor instead — use it inside fullscreen overlays (`fixed ... h-dvh`) so the sky, scrim
   * and overlay box always share the exact same geometry (no mobile dynamic-viewport mismatch).
   */
  positioning?: 'fixed' | 'absolute';
  className?: string;
}

interface SkyShaderState {
  zenith: RGB;
  midSky: RGB;
  horizon: RGB;
  horizonGlow: RGB;
  horizonGlowAmt: number;
  cloudLit: RGB;
  cloudShadow: RGB;
  sunColor: RGB;
  rimColor: RGB;
  sunPos: [number, number];
  sunIntensity: number;
  isNight: number;
  moonIntensity: number;
  moonLightDir: [number, number, number];
  moonIllum: number;
  moonHemisphere: number;
  cloudCover: number;
  cloudOpacity: number;
  cloudSpeed: number;
  fogAmount: number;
  starVisibility: number;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function computeSkyShaderTarget(params: {
  tone: CardTone;
  conditionCode: ConditionCode;
  era?: EraCode;
  timeOfDay?: TimeOfDay | null;
  moonPhase?: MoonPhaseInfo | null;
  cloudCoverPct?: number | null;
  isSmallScreen: boolean;
}): SkyShaderState {
  const { tone, conditionCode, era, timeOfDay, moonPhase, cloudCoverPct, isSmallScreen } = params;
  const toneToken = getCardToneToken(tone);
  const isJoseon =
    tone === 'joseon-ink' ||
    (era === 'joseon' && (conditionCode === 'heavy-rain' || conditionCode === 'rain'));
  const resolvedTime: TimeOfDay = timeOfDay ?? (tone === 'drizzle-night' ? 'night' : 'afternoon');

  const isNight = resolvedTime === 'night';
  const isDawn = resolvedTime === 'dawn';
  const isMorning = resolvedTime === 'morning';
  const isDusk = resolvedTime === 'dusk';

  const isSunny =
    !isJoseon &&
    (conditionCode === 'clear' || conditionCode === 'hot' || conditionCode === 'cold');
  const isPartlyCloudy = !isJoseon && conditionCode === 'partly-cloudy';
  const isOvercast = !isJoseon && (conditionCode === 'overcast' || conditionCode === 'unknown');
  const isFog = conditionCode === 'fog';
  const isThunder = conditionCode === 'thunderstorm';
  const isHeavyRain = conditionCode === 'heavy-rain' || isThunder;
  const isRain = conditionCode === 'rain' || conditionCode === 'shower' || isHeavyRain;
  const isDrizzle = conditionCode === 'drizzle';
  const isSnow = conditionCode === 'snow' || conditionCode === 'sleet';
  const isWindy = conditionCode === 'wind';

  const baseZ = hexToRgb01(toneToken.gradient[0]);
  const baseM = hexToRgb01(toneToken.gradient[1]);
  const baseH = hexToRgb01(toneToken.gradient[2]);
  const stormDamp = isHeavyRain || isThunder ? 0.35 : isRain || isOvercast ? 0.58 : 1.0;

  let zenith: RGB = baseZ;
  let midSky: RGB = baseM;
  let horizon: RGB = baseH;
  let horizonGlow: RGB = [0.85, 0.90, 0.98];
  let horizonGlowAmt = 0.14;
  let sunColor: RGB = [1.0, 0.95, 0.84];
  let rimColor: RGB = [1.0, 0.90, 0.72];
  let sunPos: [number, number] = [isSmallScreen ? 0.78 : 0.76, isSmallScreen ? 0.82 : 0.80];

  if (isJoseon) {
    zenith = [0.07, 0.06, 0.05];
    midSky = [0.14, 0.12, 0.10];
    horizon = [0.22, 0.19, 0.15];
    horizonGlow = [0.68, 0.56, 0.40];
    horizonGlowAmt = isDawn ? 0.28 : 0.12;
    sunPos = [0.25, 0.32];
  } else if (isNight) {
    zenith = mixRgb(baseZ, [0.015, 0.032, 0.078], 0.82);
    midSky = mixRgb(baseM, [0.038, 0.075, 0.155], 0.80);
    horizon = mixRgb(baseH, [0.085, 0.145, 0.245], 0.76);
    horizonGlow = [0.24, 0.36, 0.58];
    horizonGlowAmt = 0.16;
    rimColor = [0.74, 0.85, 1.0];
    sunPos = [isSmallScreen ? 0.78 : 0.76, 0.80];
  } else if (isDawn) {
    zenith = mixRgb(baseZ, [0.045, 0.085, 0.21], 0.72);
    midSky = mixRgb(baseM, [0.15, 0.20, 0.36], 0.68);
    horizon = mixRgb(baseH, [0.62, 0.42, 0.38], 0.62 * stormDamp);
    horizonGlow = [0.95, 0.64, 0.48];
    horizonGlowAmt = 0.48 * stormDamp;
    sunColor = [1.0, 0.84, 0.68];
    rimColor = [0.98, 0.68, 0.52];
    sunPos = [isSmallScreen ? 0.24 : 0.26, 0.34];
  } else if (isDusk) {
    zenith = mixRgb(baseZ, [0.055, 0.095, 0.23], 0.74);
    midSky = mixRgb(baseM, [0.22, 0.19, 0.34], 0.66);
    horizon = mixRgb(baseH, [0.74, 0.40, 0.28], 0.68 * stormDamp);
    horizonGlow = [0.98, 0.58, 0.34];
    horizonGlowAmt = 0.56 * stormDamp;
    sunColor = [1.0, 0.80, 0.52];
    rimColor = [1.0, 0.64, 0.36];
    sunPos = [isSmallScreen ? 0.76 : 0.78, 0.32];
  } else if (isMorning) {
    zenith = mixRgb(baseZ, [0.06, 0.20, 0.42], 0.48 * stormDamp);
    midSky = mixRgb(baseM, [0.16, 0.39, 0.64], 0.48 * stormDamp);
    horizon = mixRgb(baseH, [0.46, 0.68, 0.84], 0.45 * stormDamp);
    horizonGlow = [0.88, 0.94, 1.0];
    horizonGlowAmt = 0.22 * stormDamp;
    sunColor = [1.0, 0.97, 0.88];
    rimColor = [1.0, 0.94, 0.82];
    sunPos = [isSmallScreen ? 0.26 : 0.28, 0.78];
  }

  const sunIntensity =
    isJoseon || isNight
      ? 0.0
      : isSunny
        ? 1.0
        : isPartlyCloudy
          ? isDawn || isDusk
            ? 0.72
            : 0.56
          : isDawn || isDusk
            ? 0.38 * stormDamp
            : 0.0;

  const moonIntensity =
    !isNight || isJoseon
      ? 0.0
      : isSunny
        ? 0.95
        : isPartlyCloudy
          ? 0.78
          : isSnow || isDrizzle
            ? 0.42
            : 0.22;

  let cloudCover =
    isHeavyRain || isThunder
      ? 0.88
      : isOvercast || isRain
        ? 0.74
        : isDrizzle || isSnow
          ? 0.66
          : isPartlyCloudy
            ? 0.44
            : isJoseon
              ? 0.64
              : isFog
                ? 0.58
                : isSunny
                  ? 0.14
                  : 0.26;

  if (typeof cloudCoverPct === 'number' && Number.isFinite(cloudCoverPct) && !isJoseon) {
    const normalized = Math.max(0.08, Math.min(0.92, (cloudCoverPct / 100) * 0.84 + 0.08));
    cloudCover = lerpNum(cloudCover, normalized, 0.65);
  }

  const cloudOpacity = isSunny
    ? isNight
      ? 0.22
      : 0.34
    : isJoseon
      ? 0.56
      : isHeavyRain || isThunder
        ? 0.92
        : 0.84;

  const cloudSpeed = isWindy ? 2.6 : isHeavyRain || isThunder ? 1.8 : isSnow ? 0.9 : 1.0;
  const fogAmount = isFog ? 1.0 : isDrizzle ? 0.30 : isSnow ? 0.22 : 0.0;

  let cloudLit: RGB = [0.95, 0.97, 1.0];
  let cloudShadow: RGB = [0.32, 0.42, 0.56];
  if (isJoseon) {
    cloudLit = [0.54, 0.47, 0.39];
    cloudShadow = [0.10, 0.08, 0.07];
  } else if (isNight) {
    cloudLit = isHeavyRain || isThunder ? [0.24, 0.30, 0.40] : [0.42, 0.52, 0.68];
    cloudShadow = [0.04, 0.07, 0.13];
  } else if (isDusk) {
    cloudLit = isHeavyRain ? [0.58, 0.44, 0.42] : [0.98, 0.76, 0.58];
    cloudShadow = [0.16, 0.16, 0.28];
  } else if (isDawn) {
    cloudLit = isHeavyRain ? [0.56, 0.48, 0.50] : [0.96, 0.80, 0.74];
    cloudShadow = [0.18, 0.21, 0.33];
  } else if (isHeavyRain || isThunder) {
    cloudLit = [0.46, 0.54, 0.64];
    cloudShadow = [0.08, 0.12, 0.19];
  } else if (isOvercast || isRain || isDrizzle) {
    cloudLit = [0.70, 0.76, 0.84];
    cloudShadow = [0.20, 0.26, 0.35];
  } else if (isSnow) {
    cloudLit = [0.88, 0.93, 0.98];
    cloudShadow = [0.32, 0.42, 0.55];
  } else if (isFog) {
    cloudLit = [0.76, 0.82, 0.88];
    cloudShadow = [0.28, 0.35, 0.44];
  } else {
    cloudLit = [0.99, 0.98, 0.95];
    cloudShadow = [0.36, 0.49, 0.65];
  }

  const moonIllum = moonPhase ? moonPhase.illumination : 0.9;
  const moonLightDir: [number, number, number] = moonPhase
    ? [...moonPhase.lightDir]
    : [0, 0, 1];
  const moonHemisphere = moonPhase ? moonPhase.hemisphere : 1;

  // Darker, moonless nights let more stars shine clearly
  const moonlessStarBoost = isNight ? 1.0 + (1.0 - moonIllum) * 0.25 : 1.0;
  const starVisibility = Math.min(
    1.15,
    (isJoseon
      ? 0
      : isNight
        ? isSunny || isPartlyCloudy
          ? 0.92
          : 0.36
        : isDawn || isDusk
          ? isSunny || isPartlyCloudy
            ? 0.32
            : 0
          : 0) * moonlessStarBoost,
  );

  return {
    zenith,
    midSky,
    horizon,
    horizonGlow,
    horizonGlowAmt,
    cloudLit,
    cloudShadow,
    sunColor,
    rimColor,
    sunPos,
    sunIntensity,
    isNight: isNight ? 1.0 : 0.0,
    moonIntensity,
    moonLightDir,
    moonIllum,
    moonHemisphere,
    cloudCover,
    cloudOpacity,
    cloudSpeed,
    fogAmount,
    starVisibility,
  };
}

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  width: number;
  alpha: number;
}

interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
  freq: number;
  blur: boolean;
}

interface Star {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  phase: number;
  speed: number;
}

interface WindStreak {
  x: number;
  y: number;
  vx: number;
  len: number;
  alpha: number;
  curve: number;
}

interface BoltSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  alpha: number;
}

interface LightningState {
  nextAt: number;
  flash: number;
  boltAlpha: number;
  segments: BoltSegment[];
  originX: number;
  originY: number;
}

type RGB = [number, number, number];

function hexToRgb01(hex: string): RGB {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.08, 0.16, 0.28];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

const VERTEX_SHADER_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Real-time Apple Weather-inspired WebGL Sky + Time-of-Day Sun/Moon + 5-octave Perspective Volumetric FBM Clouds
const FRAGMENT_SHADER_SRC = `
precision highp float;
varying vec2 vUv;

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uMidSky;
uniform vec3 uHorizon;
uniform vec3 uHorizonGlow;
uniform float uHorizonGlowAmt;
uniform vec3 uCloudLit;
uniform vec3 uCloudShadow;
uniform vec3 uSunColor;
uniform vec3 uRimColor;
uniform vec2 uSunPos;
uniform float uSunIntensity;
uniform float uIsNight;
uniform float uMoonIntensity;
uniform vec3 uMoonLightDir;
uniform float uMoonIllum;
uniform float uMoonHemisphere;
uniform float uCloudCover;
uniform float uCloudOpacity;
uniform float uCloudSpeed;
uniform float uFogAmount;
uniform float uFlash;
uniform vec2 uFlashPos;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = ROT * p * 2.04 + vec2(13.7, 7.3);
    a *= 0.5;
  }
  return v;
}

float cloudDensity(vec2 p, float t, float cover) {
  vec2 drift = vec2(t * 0.028, t * 0.005);
  vec2 q = vec2(
    fbm(p * 0.65 + drift),
    fbm(p * 0.65 + vec2(5.2, 1.3) - drift * 0.5)
  );
  float base = fbm(p + q * 0.68 + drift);
  float detail = noise(p * 3.4 - drift * 1.4) * 0.14;
  float n = base + detail - 0.06;
  float threshold = mix(0.66, 0.24, cover);
  return smoothstep(threshold, threshold + 0.34, n);
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / max(1.0, uRes.y);
  vec2 pAspect = vec2((uv.x - 0.5) * aspect, uv.y);
  vec2 sunAspect = vec2((uSunPos.x - 0.5) * aspect, uSunPos.y);

  // 1. Physical Sky Dome Gradient (Zenith -> Mid -> Horizon)
  float h = clamp(uv.y, 0.0, 1.0);
  vec3 sky = mix(uHorizon, uMidSky, smoothstep(0.0, 0.50, h));
  sky = mix(sky, uZenith, smoothstep(0.36, 1.0, h));

  // Dawn / Dusk warm horizon atmospheric glow band
  if (uHorizonGlowAmt > 0.01) {
    float band = exp(-abs(h - 0.17) * 4.8) * uHorizonGlowAmt;
    float towardSun = exp(-abs(pAspect.x - sunAspect.x) * 1.15);
    sky += uHorizonGlow * band * (0.45 + 0.65 * towardSun);
  }

  // 2. Solar Corona OR Nocturnal Lunar Disc + Halo
  float bodyDist = length(pAspect - sunAspect);
  if (uIsNight < 0.5 && uSunIntensity > 0.01) {
    float mieWide = exp(-bodyDist * 2.2) * 0.36 * uSunIntensity;
    float mieInner = exp(-bodyDist * 10.5) * 0.62 * uSunIntensity;
    float sunCore = smoothstep(0.036, 0.011, bodyDist) * 0.90 * uSunIntensity;
    sky += uRimColor * mieWide + uSunColor * mieInner + vec3(1.0, 0.99, 0.95) * sunCore;

    // Subtle optical lens flare along sun -> center axis (daytime only)
    vec2 axis = -sunAspect;
    float f1 = smoothstep(0.055, 0.01, length(pAspect - (sunAspect + axis * 0.55))) * 0.05;
    float f2 = smoothstep(0.085, 0.02, length(pAspect - (sunAspect + axis * 1.15))) * 0.038;
    float f3 = smoothstep(0.032, 0.008, length(pAspect - (sunAspect + axis * 1.48))) * 0.052;
    sky += uSunColor * (f1 + f3) * uSunIntensity;
    sky += vec3(0.62, 0.82, 1.0) * f2 * uSunIntensity;
  } else if (uIsNight >= 0.5 && uMoonIntensity > 0.01) {
    // Physically-based 3D spherical Moon with exact astronomical phase terminator, maria & Earthshine
    float moonRadius = 0.034;
    vec2 mLocal = (pAspect - sunAspect) / moonRadius;
    float r2 = dot(mLocal, mLocal);
    float illum = clamp(uMoonIllum, 0.0, 1.0);
    // Fade out cleanly near true New Moon (<1.5% illumination) for authentic moonless skies
    float moonVis = smoothstep(0.012, 0.05, illum);
    float haloScale = mix(0.14, 1.0, pow(illum, 0.72)) * moonVis;

    // Illumination-scaled silver-blue atmospheric night halo
    float moonHalo = exp(-bodyDist * 4.0) * 0.24 * uMoonIntensity * haloScale;
    float moonInner = exp(-bodyDist * 14.5) * 0.40 * uMoonIntensity * haloScale;
    sky += vec3(0.56, 0.68, 0.88) * moonHalo + vec3(0.84, 0.90, 0.98) * moonInner;

    // Anti-aliased 3D lunar disc
    float discMask = 1.0 - smoothstep(0.92, 1.04, sqrt(r2));
    if (discMask > 0.001 && moonVis > 0.001) {
      float nz = sqrt(max(0.0, 1.0 - min(r2, 1.0)));
      vec3 normal3 = vec3(mLocal.x, mLocal.y, nz);
      vec3 lightDir = normalize(uMoonLightDir);
      float ndl = dot(normal3, lightDir);

      // Lommel-Seeliger-like regolith lighting: soft realistic terminator + bright limb
      float litTerm = smoothstep(-0.045, 0.14, ndl) * (0.82 + 0.18 * clamp(ndl, 0.0, 1.0));
      float limb = mix(0.88, 1.0, pow(nz, 0.35));

      // Procedural basaltic lunar maria locked to lunar disc coordinates
      vec2 mariaUv = vec2(mLocal.x * uMoonHemisphere, mLocal.y);
      float mLow = fbm(mariaUv * 2.6 + vec2(2.4, 1.9));
      float mHigh = noise(mariaUv * 8.5 + vec2(5.7, 3.1));
      float maria = mix(0.64, 1.0, smoothstep(0.38, 0.70, mLow * 0.76 + mHigh * 0.24));

      // Subtle cool Earthshine on the unlit portion (strongest on crescent/quarter moons)
      vec3 moonDark = sky * 0.72 + vec3(0.055, 0.078, 0.125) * (0.35 + 0.65 * (1.0 - illum)) * (0.75 + 0.25 * maria);
      vec3 moonLit = vec3(0.97, 0.96, 0.92) * maria * limb;
      vec3 moonCol = mix(moonDark, moonLit, litTerm);

      float discAlpha = clamp(discMask * mix(0.76, 0.98, litTerm) * clamp(uMoonIntensity * 1.05, 0.0, 1.0) * moonVis, 0.0, 0.98);
      sky = mix(sky, moonCol, discAlpha);
    }
  }

  // 3. Perspective-Projected Volumetric FBM Cloud Deck
  if (uCloudOpacity > 0.01) {
    // High wispy cirrus veil
    float cirrusH = max(0.24, uv.y * 0.9 + 0.14);
    vec2 cirrusP = vec2((uv.x - 0.5) * aspect / cirrusH * 0.85, 0.75 / cirrusH);
    float cirrusN = fbm(cirrusP * vec2(0.75, 1.85) + vec2(uTime * 0.014 * uCloudSpeed, 0.0));
    float cirrus = smoothstep(0.56, 0.86, cirrusN) * smoothstep(0.10, 0.45, uv.y) * 0.22 * uCloudOpacity;
    sky = mix(sky, mix(uCloudLit, uRimColor, 0.35), cirrus);

    // Main volumetric cloud layer
    float planeH = max(0.22, uv.y * 1.05 + 0.12);
    vec2 cloudP = vec2((uv.x - 0.5) * aspect / planeH * 1.05, 1.05 / planeH);
    float tScaled = uTime * uCloudSpeed;

    float d = cloudDensity(cloudP, tScaled, uCloudCover);

    // Directional light marching toward Sun or Moon -> 3D sunlit/moonlit crowns + shaded bases
    vec2 lightDir2d = normalize(sunAspect - pAspect + vec2(0.001));
    float dLight = cloudDensity(cloudP + lightDir2d * 0.18 + vec2(0.0, 0.11), tScaled, uCloudCover);
    float shadow = clamp(exp(-(dLight - d) * 3.1), 0.20, 1.24);

    float crown = clamp(0.42 + 0.58 * shadow, 0.0, 1.0);
    vec3 cloudCol = mix(uCloudShadow, uCloudLit, crown);

    // Warm sunset/dawn or cool illumination-scaled silver-lining backlit rim around Sun/Moon
    float rimPower = uIsNight >= 0.5 ? uMoonIntensity * (0.08 + 0.40 * clamp(uMoonIllum, 0.0, 1.0)) : uSunIntensity * 0.75;
    if (rimPower > 0.04) {
      float silver = exp(-bodyDist * 2.5) * smoothstep(0.08, 0.55, d) * (1.0 - smoothstep(0.55, 0.95, d));
      cloudCol += uRimColor * silver * rimPower;
    }

    // Internal storm lightning illumination
    if (uFlash > 0.01) {
      vec2 flashAspect = vec2((uFlashPos.x - 0.5) * aspect, uFlashPos.y);
      float fDist = length(pAspect - flashAspect);
      float internalGlow = exp(-fDist * 2.4) * uFlash * (0.35 + 0.65 * d);
      cloudCol += vec3(0.76, 0.88, 1.0) * internalGlow * 1.15;
    }

    float horizonFade = smoothstep(0.04, 0.34, uv.y);
    float alpha = clamp(d * uCloudOpacity * horizonFade, 0.0, 0.96);
    sky = mix(sky, cloudCol, alpha);
  }

  // 4. Volumetric Low-Altitude Fog / Mist Strata
  if (uFogAmount > 0.01) {
    vec2 fogP = vec2(uv.x * aspect * 1.6 + uTime * 0.035, uv.y * 3.2);
    float fogN = fbm(fogP);
    float fogBand = smoothstep(0.82, 0.05, uv.y) * smoothstep(0.28, 0.80, fogN);
    vec3 fogCol = mix(uHorizon, uCloudLit, 0.52);
    sky = mix(sky, fogCol, clamp(fogBand * uFogAmount * 0.68, 0.0, 0.72));
  }

  // Filmic dithering grain (prevents dark sky gradient banding)
  float grain = (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) * (1.0 / 160.0);
  sky = clamp(sky + grain, 0.0, 1.0);

  gl_FragColor = vec4(sky, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function generateLightningBolt(startX: number, startY: number, endY: number): BoltSegment[] {
  const segments: BoltSegment[] = [];
  const subdivide = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    jitter: number,
    depth: number,
    width: number,
    alpha: number,
  ) => {
    if (depth === 0) {
      segments.push({ x1, y1, x2, y2, width, alpha });
      return;
    }
    const mx = (x1 + x2) / 2 + (Math.random() - 0.5) * jitter;
    const my = (y1 + y2) / 2 + (Math.random() - 0.5) * (jitter * 0.24);
    subdivide(x1, y1, mx, my, jitter * 0.55, depth - 1, width, alpha);
    subdivide(mx, my, x2, y2, jitter * 0.55, depth - 1, width, alpha);

    if (depth >= 2 && Math.random() < 0.42) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      const bx = mx + dir * (40 + Math.random() * 90);
      const by = my + (endY - my) * (0.3 + Math.random() * 0.36);
      subdivide(mx, my, bx, by, jitter * 0.45, Math.max(1, depth - 2), width * 0.52, alpha * 0.62);
    }
  };
  subdivide(startX, startY, startX + (Math.random() - 0.5) * 140, endY, 94, 4, 2.5, 0.96);
  return segments;
}

/**
 * Time-of-Day Aware Photorealistic Apple Weather-inspired Sky Renderer:
 * - WebGL GLSL 5-octave perspective volumetric FBM clouds with Sun/Moon elevation,
 *   dawn/dusk twilight horizon glow, backlit silver/golden cloud linings, and storm flash.
 * - 2D Canvas overlay for multi-depth rain, bokeh snow, forked fractal lightning, stars, and wind.
 */
export function SkyBackdrop({
  tone,
  conditionCode,
  era,
  timeOfDay = null,
  moonPhase = null,
  cloudCoverPct = null,
  blurProgress = 0,
  captureRef,
  preserveDrawingBuffer,
  paused = false,
  positioning = 'fixed',
  className = '',
}: SkyBackdropProps) {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedPropRef = useRef(paused);
  const resumeLoopRef = useRef<(() => void) | null>(null);
  const clampedBlur = Math.max(0, Math.min(1, blurProgress));
  const shouldPreserveBuffer = preserveDrawingBuffer ?? Boolean(captureRef);

  const isJoseon =
    tone === 'joseon-ink' ||
    (era === 'joseon' && (conditionCode === 'heavy-rain' || conditionCode === 'rain'));
  const resolvedTime: TimeOfDay = timeOfDay ?? (tone === 'drizzle-night' ? 'night' : 'afternoon');
  const isNight = resolvedTime === 'night';
  const isMorning = resolvedTime === 'morning';
  const isDusk = resolvedTime === 'dusk';

  const isThunder = conditionCode === 'thunderstorm';
  const isHeavyRain = conditionCode === 'heavy-rain' || isThunder;
  const isRain = conditionCode === 'rain' || conditionCode === 'shower' || isHeavyRain;
  const isDrizzle = conditionCode === 'drizzle';
  const isSnow = conditionCode === 'snow' || conditionCode === 'sleet';
  const isWindy = conditionCode === 'wind';

  const initialSmall = typeof window !== 'undefined' ? window.innerWidth < 640 : false;
  const targetStateRef = useRef<SkyShaderState>(
    computeSkyShaderTarget({
      tone,
      conditionCode,
      era,
      timeOfDay,
      moonPhase,
      cloudCoverPct,
      isSmallScreen: initialSmall,
    }),
  );
  const fxModeRef = useRef({
    isJoseon,
    isDusk,
    isThunder,
    isHeavyRain,
    isRain,
    isDrizzle,
    isSnow,
    isWindy,
  });
  const rebuildFxRef = useRef<(() => void) | null>(null);
  const forceDrawRef = useRef<(() => void) | null>(null);

  // Smoothly update target shader parameters whenever timeOfDay / moonPhase / weather / cloudCoverPct changes
  useEffect(() => {
    const small = typeof window !== 'undefined' ? window.innerWidth < 640 : false;
    targetStateRef.current = computeSkyShaderTarget({
      tone,
      conditionCode,
      era,
      timeOfDay,
      moonPhase,
      cloudCoverPct,
      isSmallScreen: small,
    });
    const prevFx = fxModeRef.current;
    const fxChanged =
      prevFx.isThunder !== isThunder ||
      prevFx.isHeavyRain !== isHeavyRain ||
      prevFx.isRain !== isRain ||
      prevFx.isDrizzle !== isDrizzle ||
      prevFx.isSnow !== isSnow ||
      prevFx.isWindy !== isWindy;
    fxModeRef.current = {
      isJoseon,
      isDusk,
      isThunder,
      isHeavyRain,
      isRain,
      isDrizzle,
      isSnow,
      isWindy,
    };
    if (fxChanged) {
      rebuildFxRef.current?.();
    }
    forceDrawRef.current?.();
  }, [
    tone,
    conditionCode,
    era,
    timeOfDay,
    moonPhase?.phase,
    moonPhase?.hemisphere,
    cloudCoverPct,
    isJoseon,
    isDusk,
    isThunder,
    isHeavyRain,
    isRain,
    isDrizzle,
    isSnow,
    isWindy,
  ]);

  // Synchronize external paused prop (stops/resumes rAF loop cleanly without idle spinning)
  useEffect(() => {
    pausedPropRef.current = paused;
    if (!paused) {
      resumeLoopRef.current?.();
    }
  }, [paused]);

  // Persistent WebGL context + smooth lerp animation loop (mounts once — zero flicker on time-slot switch)
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const fxCanvas = fxCanvasRef.current;
    if (!glCanvas || !fxCanvas) return;
    const fxCtx = fxCanvas.getContext('2d');
    if (!fxCtx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const measure = () => {
      const box = backdropRef.current;
      const w = box?.clientWidth || window.innerWidth;
      const h = box?.clientHeight || window.innerHeight;
      return { w: Math.max(1, w), h: Math.max(1, h) };
    };

    let { w: width, h: height } = measure();
    let fxDpr = Math.min(window.devicePixelRatio || 1, 2);

    const gl = glCanvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: shouldPreserveBuffer,
      powerPreference: 'default',
    });

    let vs: WebGLShader | null = null;
    let fs: WebGLShader | null = null;
    let prog: WebGLProgram | null = null;
    let buf: WebGLBuffer | null = null;
    let glContextLost = false;
    const uniforms: Record<string, WebGLUniformLocation | null> = {};

    const disposeGlResources = () => {
      if (!gl || gl.isContextLost()) {
        prog = null;
        vs = null;
        fs = null;
        buf = null;
        return;
      }
      if (buf) gl.deleteBuffer(buf);
      if (prog) gl.deleteProgram(prog);
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      buf = null;
      prog = null;
      vs = null;
      fs = null;
    };

    const initGlResources = () => {
      if (!gl || gl.isContextLost()) return;
      vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      if (vs && fs) {
        prog = gl.createProgram();
        if (prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl.deleteProgram(prog);
            prog = null;
          }
        }
      }
      if (prog) {
        gl.useProgram(prog);
        buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW,
        );
        const loc = gl.getAttribLocation(prog, 'aPos');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

        const names = [
          'uRes', 'uTime', 'uZenith', 'uMidSky', 'uHorizon',
          'uHorizonGlow', 'uHorizonGlowAmt',
          'uCloudLit', 'uCloudShadow', 'uSunColor', 'uRimColor',
          'uSunPos', 'uSunIntensity', 'uIsNight', 'uMoonIntensity',
          'uMoonLightDir', 'uMoonIllum', 'uMoonHemisphere',
          'uCloudCover', 'uCloudOpacity', 'uCloudSpeed', 'uFogAmount',
          'uFlash', 'uFlashPos',
        ];
        for (const n of names) {
          uniforms[n] = gl.getUniformLocation(prog, n);
        }
      }
    };

    initGlResources();
    if (!gl || !prog) {
      glCanvas.style.opacity = '0';
    }

    // Canvases are sized purely by CSS (absolute inset-0 h-full w-full) so they always match the
    // backdrop box exactly; the drawing buffers follow the measured box (ResizeObserver + dynamic
    // viewport events), never a stale window.innerHeight snapshot from mount time.
    let resizeInitialized = false;
    const resize = () => {
      const next = measure();
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (resizeInitialized && next.w === width && next.h === height && nextDpr === fxDpr) {
        return;
      }
      resizeInitialized = true;
      width = next.w;
      height = next.h;
      fxDpr = nextDpr;

      const glScale = Math.min(window.devicePixelRatio || 1, 1.25) * 0.85;
      glCanvas.width = Math.max(1, Math.round(width * glScale));
      glCanvas.height = Math.max(1, Math.round(height * glScale));
      if (gl && !glContextLost) gl.viewport(0, 0, glCanvas.width, glCanvas.height);

      fxCanvas.width = Math.round(width * fxDpr);
      fxCanvas.height = Math.round(height * fxDpr);
      fxCtx.setTransform(fxDpr, 0, 0, fxDpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && backdropRef.current
        ? new ResizeObserver(() => resize())
        : null;
    if (resizeObserver && backdropRef.current) resizeObserver.observe(backdropRef.current);

    // Clone initial target state as live interpolated shader state
    const cur: SkyShaderState = {
      ...targetStateRef.current,
      zenith: [...targetStateRef.current.zenith] as RGB,
      midSky: [...targetStateRef.current.midSky] as RGB,
      horizon: [...targetStateRef.current.horizon] as RGB,
      horizonGlow: [...targetStateRef.current.horizonGlow] as RGB,
      cloudLit: [...targetStateRef.current.cloudLit] as RGB,
      cloudShadow: [...targetStateRef.current.cloudShadow] as RGB,
      sunColor: [...targetStateRef.current.sunColor] as RGB,
      rimColor: [...targetStateRef.current.rimColor] as RGB,
      sunPos: [...targetStateRef.current.sunPos] as [number, number],
      moonLightDir: [...targetStateRef.current.moonLightDir] as [number, number, number],
    };

    // Always keep a starfield ready so night/dusk/dawn transitions fade stars smoothly via starVisibility
    const stars: Star[] = Array.from({ length: 110 }, () => ({
      x: Math.random() * width,
      y: Math.random() * (height * 0.72),
      radius: 0.55 + Math.random() * 1.55,
      alpha: 0.28 + Math.random() * 0.62,
      phase: Math.random() * Math.PI * 2,
      speed: 1.1 + Math.random() * 2.4,
    }));

    let drops: Drop[] = [];
    let flakes: Flake[] = [];
    let windStreaks: WindStreak[] = [];

    const rebuildParticles = () => {
      const m = fxModeRef.current;
      const rainCount = m.isHeavyRain ? 150 : m.isRain ? 90 : m.isDrizzle ? 52 : 0;
      drops = Array.from({ length: rainCount }, () => {
        const depth = 0.35 + Math.random() * 0.85;
        const speedMult = m.isHeavyRain ? 21 : m.isRain ? 14 : 7.5;
        const slant = m.isHeavyRain ? -3.4 : m.isRain ? -1.8 : -0.7;
        return {
          x: Math.random() * (width + 120) - 60,
          y: Math.random() * height,
          vx: slant * depth,
          vy: (speedMult + Math.random() * 6) * depth,
          len: (m.isHeavyRain ? 26 : m.isRain ? 18 : 9) * depth,
          width: (m.isHeavyRain ? 1.5 : 1.05) * depth,
          alpha: (m.isHeavyRain ? 0.16 : 0.12) + depth * (m.isHeavyRain ? 0.30 : 0.22),
        };
      });

      const snowCount = m.isSnow ? 92 : 0;
      flakes = Array.from({ length: snowCount }, (_, idx) => {
        const foreground = idx % 7 === 0;
        const depth = foreground ? 1.25 : 0.35 + Math.random() * 0.75;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (-0.35 + Math.random() * 0.7) * depth,
          vy: (0.75 + Math.random() * 1.45) * depth,
          radius: foreground ? 4.0 + Math.random() * 3.5 : 1.1 + Math.random() * 2.2,
          alpha: foreground ? 0.18 + Math.random() * 0.2 : 0.34 + Math.random() * 0.52,
          phase: Math.random() * Math.PI * 2,
          freq: 0.6 + Math.random() * 1.1,
          blur: foreground,
        };
      });

      const windCount = m.isWindy ? 26 : 0;
      windStreaks = Array.from({ length: windCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: 7 + Math.random() * 9,
        len: 70 + Math.random() * 140,
        alpha: 0.07 + Math.random() * 0.13,
        curve: (Math.random() - 0.5) * 24,
      }));
    };
    rebuildParticles();
    rebuildFxRef.current = rebuildParticles;

    const lightning: LightningState = {
      nextAt: 1.2 + Math.random() * 2.4,
      flash: 0,
      boltAlpha: 0,
      segments: [],
      originX: width * 0.55,
      originY: height * 0.16,
    };

    let rafId = 0;
    let tick = 12.4;
    let lastTime = performance.now();
    let hidden = typeof document !== 'undefined' ? document.hidden : false;

    const isPaused = () => hidden || pausedPropRef.current;

    const handleVisibility = () => {
      hidden = document.hidden;
      if (!isPaused()) {
        lastTime = performance.now();
        scheduleNextFrame();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const stepAndRender = (now: number, snapToTarget: boolean = false) => {
      const dtSec = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;
      if (!prefersReducedMotion && !snapToTarget) {
        tick += dtSec;
      }

      const tgt = targetStateRef.current;
      const alpha = prefersReducedMotion || snapToTarget ? 1.0 : 1 - Math.exp(-dtSec * 5.2);
      cur.zenith = mixRgb(cur.zenith, tgt.zenith, alpha);
      cur.midSky = mixRgb(cur.midSky, tgt.midSky, alpha);
      cur.horizon = mixRgb(cur.horizon, tgt.horizon, alpha);
      cur.horizonGlow = mixRgb(cur.horizonGlow, tgt.horizonGlow, alpha);
      cur.horizonGlowAmt = lerpNum(cur.horizonGlowAmt, tgt.horizonGlowAmt, alpha);
      cur.cloudLit = mixRgb(cur.cloudLit, tgt.cloudLit, alpha);
      cur.cloudShadow = mixRgb(cur.cloudShadow, tgt.cloudShadow, alpha);
      cur.sunColor = mixRgb(cur.sunColor, tgt.sunColor, alpha);
      cur.rimColor = mixRgb(cur.rimColor, tgt.rimColor, alpha);
      cur.sunPos = [lerpNum(cur.sunPos[0], tgt.sunPos[0], alpha), lerpNum(cur.sunPos[1], tgt.sunPos[1], alpha)];
      cur.sunIntensity = lerpNum(cur.sunIntensity, tgt.sunIntensity, alpha);
      cur.isNight = lerpNum(cur.isNight, tgt.isNight, alpha);
      cur.moonIntensity = lerpNum(cur.moonIntensity, tgt.moonIntensity, alpha);
      cur.moonLightDir = [
        lerpNum(cur.moonLightDir[0], tgt.moonLightDir[0], alpha),
        lerpNum(cur.moonLightDir[1], tgt.moonLightDir[1], alpha),
        lerpNum(cur.moonLightDir[2], tgt.moonLightDir[2], alpha),
      ];
      const mlLen = Math.hypot(cur.moonLightDir[0], cur.moonLightDir[1], cur.moonLightDir[2]) || 1;
      cur.moonLightDir = [
        cur.moonLightDir[0] / mlLen,
        cur.moonLightDir[1] / mlLen,
        cur.moonLightDir[2] / mlLen,
      ];
      cur.moonIllum = lerpNum(cur.moonIllum, tgt.moonIllum, alpha);
      cur.moonHemisphere = tgt.moonHemisphere;
      cur.cloudCover = lerpNum(cur.cloudCover, tgt.cloudCover, alpha);
      cur.cloudOpacity = lerpNum(cur.cloudOpacity, tgt.cloudOpacity, alpha);
      cur.cloudSpeed = lerpNum(cur.cloudSpeed, tgt.cloudSpeed, alpha);
      cur.fogAmount = lerpNum(cur.fogAmount, tgt.fogAmount, alpha);
      cur.starVisibility = lerpNum(cur.starVisibility, tgt.starVisibility, alpha);

      const m = fxModeRef.current;
      if (m.isThunder) {
        if (!prefersReducedMotion) {
          if (tick >= lightning.nextAt) {
            lightning.originX = width * (0.22 + Math.random() * 0.56);
            lightning.originY = height * (0.08 + Math.random() * 0.14);
            lightning.segments = generateLightningBolt(
              lightning.originX,
              lightning.originY,
              height * (0.58 + Math.random() * 0.28),
            );
            lightning.flash = 0.92;
            lightning.boltAlpha = 1.0;
            lightning.nextAt = tick + 3.0 + Math.random() * 3.6;
          } else {
            lightning.flash = Math.max(0, lightning.flash - dtSec * 2.6);
            lightning.boltAlpha = Math.max(0, lightning.boltAlpha - dtSec * 3.6);
          }
        } else if (lightning.segments.length === 0) {
          lightning.originX = width * 0.68;
          lightning.originY = height * 0.12;
          lightning.segments = generateLightningBolt(lightning.originX, lightning.originY, height * 0.6);
          lightning.flash = 0.28;
          lightning.boltAlpha = 0.5;
        }
      } else {
        lightning.flash = 0;
        lightning.boltAlpha = 0;
      }

      if (gl && prog && !glContextLost) {
        gl.useProgram(prog);
        gl.uniform2f(uniforms.uRes, glCanvas.width, glCanvas.height);
        gl.uniform1f(uniforms.uTime, tick);
        gl.uniform3f(uniforms.uZenith, cur.zenith[0], cur.zenith[1], cur.zenith[2]);
        gl.uniform3f(uniforms.uMidSky, cur.midSky[0], cur.midSky[1], cur.midSky[2]);
        gl.uniform3f(uniforms.uHorizon, cur.horizon[0], cur.horizon[1], cur.horizon[2]);
        gl.uniform3f(uniforms.uHorizonGlow, cur.horizonGlow[0], cur.horizonGlow[1], cur.horizonGlow[2]);
        gl.uniform1f(uniforms.uHorizonGlowAmt, cur.horizonGlowAmt);
        gl.uniform3f(uniforms.uCloudLit, cur.cloudLit[0], cur.cloudLit[1], cur.cloudLit[2]);
        gl.uniform3f(uniforms.uCloudShadow, cur.cloudShadow[0], cur.cloudShadow[1], cur.cloudShadow[2]);
        gl.uniform3f(uniforms.uSunColor, cur.sunColor[0], cur.sunColor[1], cur.sunColor[2]);
        gl.uniform3f(uniforms.uRimColor, cur.rimColor[0], cur.rimColor[1], cur.rimColor[2]);
        gl.uniform2f(uniforms.uSunPos, cur.sunPos[0], cur.sunPos[1]);
        gl.uniform1f(uniforms.uSunIntensity, cur.sunIntensity);
        gl.uniform1f(uniforms.uIsNight, cur.isNight);
        gl.uniform1f(uniforms.uMoonIntensity, cur.moonIntensity);
        gl.uniform3f(
          uniforms.uMoonLightDir,
          cur.moonLightDir[0],
          cur.moonLightDir[1],
          cur.moonLightDir[2],
        );
        gl.uniform1f(uniforms.uMoonIllum, cur.moonIllum);
        gl.uniform1f(uniforms.uMoonHemisphere, cur.moonHemisphere);
        gl.uniform1f(uniforms.uCloudCover, cur.cloudCover);
        gl.uniform1f(uniforms.uCloudOpacity, cur.cloudOpacity);
        gl.uniform1f(uniforms.uCloudSpeed, cur.cloudSpeed);
        gl.uniform1f(uniforms.uFogAmount, cur.fogAmount);
        gl.uniform1f(uniforms.uFlash, lightning.flash);
        gl.uniform2f(
          uniforms.uFlashPos,
          lightning.originX / Math.max(1, width),
          1.0 - lightning.originY / Math.max(1, height),
        );
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      fxCtx.clearRect(0, 0, width, height);

      if (cur.starVisibility > 0.015) {
        const moonRadiusPx = 0.034 * height;
        const moonPxX = cur.sunPos[0] * width;
        const moonPxY = (1 - cur.sunPos[1]) * height;
        const occultMoon = cur.isNight > 0.5 && cur.moonIntensity > 0.12 && cur.moonIllum > 0.04;
        for (const st of stars) {
          if (occultMoon && Math.hypot(st.x - moonPxX, st.y - moonPxY) < moonRadiusPx * 1.06) {
            continue;
          }
          const twinkle = 0.45 + 0.55 * Math.sin(tick * st.speed + st.phase);
          fxCtx.fillStyle = `rgba(236, 246, 255, ${(Math.min(1, st.alpha * cur.starVisibility) * twinkle).toFixed(3)})`;
          fxCtx.beginPath();
          fxCtx.arc(st.x, st.y, st.radius, 0, Math.PI * 2);
          fxCtx.fill();
        }
      }

      if (m.isThunder && lightning.boltAlpha > 0.02 && lightning.segments.length > 0) {
        fxCtx.save();
        fxCtx.lineCap = 'round';
        fxCtx.lineJoin = 'round';
        fxCtx.shadowColor = 'rgba(147, 197, 253, 0.95)';
        fxCtx.shadowBlur = 18;
        for (const seg of lightning.segments) {
          fxCtx.strokeStyle = `rgba(186, 230, 253, ${(seg.alpha * lightning.boltAlpha * 0.55).toFixed(3)})`;
          fxCtx.lineWidth = seg.width * 2.5;
          fxCtx.beginPath();
          fxCtx.moveTo(seg.x1, seg.y1);
          fxCtx.lineTo(seg.x2, seg.y2);
          fxCtx.stroke();
        }
        fxCtx.shadowBlur = 6;
        for (const seg of lightning.segments) {
          fxCtx.strokeStyle = `rgba(255, 255, 255, ${(seg.alpha * lightning.boltAlpha).toFixed(3)})`;
          fxCtx.lineWidth = seg.width;
          fxCtx.beginPath();
          fxCtx.moveTo(seg.x1, seg.y1);
          fxCtx.lineTo(seg.x2, seg.y2);
          fxCtx.stroke();
        }
        fxCtx.restore();
      }

      if (drops.length > 0) {
        fxCtx.lineCap = 'round';
        const colorRgb = m.isJoseon ? '224, 210, 186' : m.isDusk ? '245, 210, 190' : '212, 236, 255';
        for (const d of drops) {
          if (!prefersReducedMotion && !snapToTarget) {
            d.x += d.vx * (dtSec * 60);
            d.y += d.vy * (dtSec * 60);
            if (d.y > height + 30) {
              d.y = -d.len - Math.random() * 40;
              d.x = Math.random() * (width + 160) - 40;
            }
            if (d.x < -80) d.x = width + 40;
          }
          const x2 = d.x + d.vx * 1.15;
          const y2 = d.y + d.len;
          const rg = fxCtx.createLinearGradient(d.x, d.y, x2, y2);
          rg.addColorStop(0, `rgba(${colorRgb}, 0)`);
          rg.addColorStop(0.65, `rgba(${colorRgb}, ${(d.alpha * 0.72).toFixed(3)})`);
          rg.addColorStop(1, `rgba(${colorRgb}, ${d.alpha.toFixed(3)})`);
          fxCtx.strokeStyle = rg;
          fxCtx.lineWidth = d.width;
          fxCtx.beginPath();
          fxCtx.moveTo(d.x, d.y);
          fxCtx.lineTo(x2, y2);
          fxCtx.stroke();
        }
      }

      if (flakes.length > 0) {
        for (const fl of flakes) {
          if (!prefersReducedMotion && !snapToTarget) {
            fl.x += (fl.vx + Math.sin(tick * fl.freq + fl.phase) * 0.55) * (dtSec * 60);
            fl.y += fl.vy * (dtSec * 60);
            if (fl.y > height + 16) {
              fl.y = -12;
              fl.x = Math.random() * width;
            }
            if (fl.x > width + 16) fl.x = -12;
            if (fl.x < -16) fl.x = width + 12;
          }
          if (fl.blur) {
            const sg = fxCtx.createRadialGradient(fl.x, fl.y, 0.2, fl.x, fl.y, fl.radius * 1.8);
            sg.addColorStop(0, `rgba(244, 250, 255, ${fl.alpha.toFixed(3)})`);
            sg.addColorStop(0.6, `rgba(224, 242, 254, ${(fl.alpha * 0.4).toFixed(3)})`);
            sg.addColorStop(1, 'rgba(224, 242, 254, 0)');
            fxCtx.fillStyle = sg;
            fxCtx.beginPath();
            fxCtx.arc(fl.x, fl.y, fl.radius * 1.8, 0, Math.PI * 2);
            fxCtx.fill();
          } else {
            fxCtx.fillStyle = `rgba(244, 250, 255, ${fl.alpha.toFixed(3)})`;
            fxCtx.beginPath();
            fxCtx.arc(fl.x, fl.y, fl.radius, 0, Math.PI * 2);
            fxCtx.fill();
          }
        }
      }

      if (windStreaks.length > 0) {
        fxCtx.lineCap = 'round';
        for (const ws of windStreaks) {
          if (!prefersReducedMotion && !snapToTarget) {
            ws.x += ws.vx * (dtSec * 60);
            if (ws.x > width + 80) {
              ws.x = -ws.len - 40;
              ws.y = Math.random() * height;
            }
          }
          const wg = fxCtx.createLinearGradient(ws.x, ws.y, ws.x + ws.len, ws.y);
          wg.addColorStop(0, 'rgba(207, 250, 254, 0)');
          wg.addColorStop(0.5, `rgba(207, 250, 254, ${ws.alpha.toFixed(3)})`);
          wg.addColorStop(1, 'rgba(207, 250, 254, 0)');
          fxCtx.strokeStyle = wg;
          fxCtx.lineWidth = 1.25;
          fxCtx.beginPath();
          fxCtx.moveTo(ws.x, ws.y);
          fxCtx.quadraticCurveTo(ws.x + ws.len * 0.5, ws.y + ws.curve, ws.x + ws.len, ws.y);
          fxCtx.stroke();
        }
      }
    };

    const drawLoop = (now: number) => {
      rafId = 0;
      if (isPaused()) return;
      stepAndRender(now, false);
      if (!prefersReducedMotion && !isPaused()) {
        rafId = window.requestAnimationFrame(drawLoop);
      }
    };

    const scheduleNextFrame = () => {
      if (prefersReducedMotion || rafId || isPaused()) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(drawLoop);
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      glContextLost = true;
      prog = null;
      vs = null;
      fs = null;
      buf = null;
      // Reveal parent CSS sky gradient fallback instead of showing an opaque black canvas
      glCanvas.style.opacity = '0';
    };

    const handleContextRestored = () => {
      glContextLost = false;
      initGlResources();
      resize();
      if (prog) {
        glCanvas.style.opacity = '';
      }
      stepAndRender(performance.now(), true);
      scheduleNextFrame();
    };

    glCanvas.addEventListener('webglcontextlost', handleContextLost, false);
    glCanvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    resumeLoopRef.current = scheduleNextFrame;

    forceDrawRef.current = () => {
      if (prefersReducedMotion || isPaused()) {
        stepAndRender(performance.now(), true);
      }
    };

    if (captureRef) {
      captureRef.current = () => {
        stepAndRender(performance.now(), true);
        if (gl && !glContextLost) gl.finish();
        return { glCanvas, fxCanvas };
      };
    }

    // Always render initial frame immediately, then continue rAF only when active
    stepAndRender(performance.now(), false);
    scheduleNextFrame();

    return () => {
      window.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      resizeObserver?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      glCanvas.removeEventListener('webglcontextlost', handleContextLost, false);
      glCanvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (captureRef) captureRef.current = null;
      resumeLoopRef.current = null;
      rebuildFxRef.current = null;
      forceDrawRef.current = null;
      disposeGlResources();
    };
  }, []);

  const blurPx = (clampedBlur * 22).toFixed(1);
  const brightness = (1 - clampedBlur * 0.46).toFixed(3);
  // Bright daytime skies (clear / morning / snow) need a stronger scrim so white 12~15px text
  // stays readable (WCAG AA) regardless of light/dark theme.
  const isSnowSky = isSnow || tone === 'snow';
  const isBrightSky =
    !isNight &&
    !isDusk &&
    (isMorning ||
      tone === 'clear-mild' ||
      tone === 'clear-cold' ||
      isSnowSky ||
      conditionCode === 'clear' ||
      conditionCode === 'hot' ||
      conditionCode === 'cold');
  const baseScrim = isBrightSky ? 1.0 : 0.14;
  const scrimOpacity = Math.min(1.0, baseScrim + clampedBlur * 0.48).toFixed(3);
  const scrimGradient = isBrightSky
    ? isSnowSky
      ? 'linear-gradient(180deg, rgba(6,11,20,0.58) 0%, rgba(6,11,20,0.52) 46%, rgba(6,11,20,0.92) 100%)'
      : 'linear-gradient(180deg, rgba(6,11,20,0.42) 0%, rgba(6,11,20,0.36) 46%, rgba(6,11,20,0.86) 100%)'
    : 'linear-gradient(180deg, rgba(6,11,20,0.26) 0%, rgba(6,11,20,0.14) 36%, rgba(6,11,20,0.80) 100%)';

  const layerStyle = {
    filter: clampedBlur > 0.01 ? `blur(${blurPx}px) brightness(${brightness})` : undefined,
    transform: clampedBlur > 0.01 ? `scale(${(1 + clampedBlur * 0.06).toFixed(3)})` : undefined,
  };

  return (
    <div
      ref={backdropRef}
      class={`pointer-events-none ${positioning === 'absolute' ? 'absolute' : 'fixed'} inset-0 overflow-hidden bg-[#060b14] ${className}`}
      style={{ background: buildSkyGradientCss(tone) }}
      aria-hidden="true"
    >
      <canvas
        ref={glCanvasRef}
        class="absolute inset-0 h-full w-full will-change-transform"
        style={layerStyle}
      />
      <canvas
        ref={fxCanvasRef}
        class="absolute inset-0 h-full w-full will-change-transform"
        style={layerStyle}
      />
      <div
        class="absolute inset-0 transition-opacity duration-150"
        style={{
          background: scrimGradient,
          opacity: scrimOpacity,
        }}
      />
    </div>
  );
}
