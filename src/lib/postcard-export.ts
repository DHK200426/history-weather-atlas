import type { CardTone, ConditionCode } from '@/types/event';
import type { SkyCaptureResult } from '@/components/sky/SkyBackdrop';
import { getCardToneToken, getWeatherEmoji } from '@/lib/theme';
import { isFiniteNumber } from '@/lib/safe-url';

const W = 1080;
const H = 1920;
const FONT_FAMILY =
  '"Pretendard Variable", "Pretendard", system-ui, -apple-system, BlinkMacSystemFont, sans-serif';

export interface StoryPostcardOptions {
  dateIso: string; // YYYY-MM-DD
  city: string;
  country?: string;
  title: string;
  conditionCode: ConditionCode;
  conditionLabel: string;
  tone: CardTone;
  tempC: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  basisLabel: string; // e.g. "일평균" | "새벽" | "낮" | "노을" | "밤"
  timeLabel?: string | null; // e.g. "18:52"
  captureSky?: (() => SkyCaptureResult | null) | null;
}

export type PostcardExportOutcome = 'shared' | 'downloaded' | 'cancelled';

function getSiteHostWatermark(): string {
  const configured =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.PUBLIC_SITE_URL === 'string'
      ? import.meta.env.PUBLIC_SITE_URL.trim()
      : '';
  if (configured) {
    try {
      return new URL(configured).host;
    } catch {
      return configured.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    }
  }
  if (typeof window !== 'undefined' && window.location.host) {
    return window.location.host;
  }
  return 'skyofthatday.wayvedev.workers.dev';
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  destW: number,
  destH: number,
): boolean {
  const sw = source.width;
  const sh = source.height;
  if (!sw || !sh) return false;

  const srcAspect = sw / sh;
  const destAspect = destW / destH;
  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;

  if (srcAspect > destAspect) {
    sWidth = sh * destAspect;
    sx = (sw - sWidth) / 2;
  } else {
    sHeight = sw / destAspect;
    sy = (sh - sHeight) / 2;
  }

  ctx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, destW, destH);
  return true;
}

function sanitizeFilenameSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9가-힣_-]/g, '')
    .slice(0, 28);
  return cleaned || 'sky';
}

function wrapTextLinesWithMeta(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): { lines: string[]; truncated: boolean } {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized) return { lines: [], truncated: false };
  const words = normalized.split(' ');
  const lines: string[] = [];
  let cur = '';
  let truncated = false;

  for (let wi = 0; wi < words.length; wi++) {
    const w = words[wi];
    const candidate = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      cur = candidate;
    } else if (!cur) {
      let part = '';
      for (let ci = 0; ci < w.length; ci++) {
        const ch = w[ci];
        if (ctx.measureText(part + ch).width > maxWidth && part) {
          lines.push(part);
          part = ch;
          if (lines.length >= maxLines) {
            truncated = true;
            part = '';
            break;
          }
        } else {
          part += ch;
        }
      }
      cur = part;
      if (truncated) break;
    } else {
      lines.push(cur);
      cur = '';
      if (lines.length >= maxLines) {
        truncated = true;
        break;
      }
      wi -= 1;
      continue;
    }
    if (lines.length >= maxLines) {
      if (cur || wi < words.length - 1) truncated = true;
      cur = '';
      break;
    }
  }
  if (cur && lines.length < maxLines) {
    lines.push(cur);
  } else if (cur) {
    truncated = true;
  }

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return { lines, truncated };
}

/**
 * Render a 1080×1920 (9:16) minimal editorial sky postcard PNG directly in the browser.
 * - Forces a live WebGL frame draw immediately prior to copy (prevents blank/black canvas).
 * - Waits for `document.fonts.ready` so Pretendard loads before text draw.
 * - Uses Web Share API (`navigator.canShare({ files })`) on mobile; falls back to download on desktop.
 */
export async function exportStoryPostcardPng(
  opts: StoryPostcardOptions,
): Promise<PostcardExportOutcome> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // 1. Background: force-capture live WebGL sky + FX overlay in cover aspect ratio
  const toneToken = getCardToneToken(opts.tone);
  const fallbackGrad = ctx.createLinearGradient(0, 0, 0, H);
  fallbackGrad.addColorStop(0, toneToken.gradient[0]);
  fallbackGrad.addColorStop(0.52, toneToken.gradient[1]);
  fallbackGrad.addColorStop(1, toneToken.gradient[2]);
  ctx.fillStyle = fallbackGrad;
  ctx.fillRect(0, 0, W, H);

  const captured = opts.captureSky?.() ?? null;
  if (captured) {
    try {
      drawCover(ctx, captured.glCanvas, W, H);
      drawCover(ctx, captured.fxCanvas, W, H);
    } catch {
      // Keep gradient fallback if canvas copy fails
    }
  }

  // 2. Subtle atmospheric vignette scrim (preserves sky emotion while ensuring crisp typography)
  const scrim = ctx.createLinearGradient(0, 0, 0, H);
  scrim.addColorStop(0, 'rgba(5, 10, 20, 0.22)');
  scrim.addColorStop(0.32, 'rgba(5, 10, 20, 0.04)');
  scrim.addColorStop(0.64, 'rgba(5, 10, 20, 0.24)');
  scrim.addColorStop(1, 'rgba(5, 10, 20, 0.72)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, W, H);

  const padX = 88;
  const contentW = W - padX * 2;
  const dotDate = opts.dateIso.replace(/-/g, '.');
  const tempDisplay = isFiniteNumber(opts.tempC) ? `${opts.tempC.toFixed(1)}°C` : null;
  const emoji = getWeatherEmoji(opts.conditionCode);

  // 3. Top minimal editorial header
  ctx.save();
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.font = `600 28px ${FONT_FAMILY}`;
  ctx.fillText('그날의 하늘', padX, 118);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.font = `500 26px ${FONT_FAMILY}`;
  const topRight = opts.timeLabel ? `${opts.basisLabel} · ${opts.timeLabel}` : opts.basisLabel;
  ctx.fillText(topRight, W - padX, 120);
  ctx.restore();

  // 4. Lower editorial postcard block
  const baseBottomY = 1690;

  // One-line signature metadata: "2004.04.26 · 서울 · 노을 · 맑음 · 14.2°C"
  const metaParts = [
    dotDate,
    opts.city.toUpperCase(),
    opts.basisLabel,
    opts.conditionLabel,
    tempDisplay,
  ].filter(Boolean);
  const metaLine = metaParts.join(' · ');

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;

  // Giant temperature or condition focal point (auto-fitted within contentW)
  let blockY = baseBottomY - 380;
  ctx.textBaseline = 'top';
  if (isFiniteNumber(opts.tempC)) {
    const tempHero = `${opts.tempC.toFixed(1)}°`;
    let tempFontSize = 158;
    while (tempFontSize > 96) {
      ctx.font = `700 ${tempFontSize}px ${FONT_FAMILY}`;
      if (ctx.measureText(tempHero).width <= contentW) break;
      tempFontSize -= 6;
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(tempHero, padX, blockY);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
    ctx.font = `600 42px ${FONT_FAMILY}`;
    const condText = `${emoji} ${opts.conditionLabel}`;
    ctx.fillText(condText, padX, blockY + 178);
    blockY += 250;
  } else {
    const condHero = `${emoji} ${opts.conditionLabel}`;
    let condFontSize = 96;
    while (condFontSize > 52) {
      ctx.font = `700 ${condFontSize}px ${FONT_FAMILY}`;
      if (ctx.measureText(condHero).width <= contentW) break;
      condFontSize -= 4;
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(condHero, padX, blockY + 60);
    blockY += 200;
  }

  // Thin editorial divider
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.fillRect(padX, blockY, contentW, 2);
  ctx.fillStyle = toneToken.accentColor || '#bae6fd';
  ctx.fillRect(padX, blockY, 96, 3);
  blockY += 34;

  // Custom event title (auto-fitted into up to 2 lines cleanly)
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#FFFFFF';
  let titleSize = 56;
  let titleWrap = { lines: [] as string[], truncated: false };
  while (titleSize >= 38) {
    ctx.font = `700 ${titleSize}px ${FONT_FAMILY}`;
    titleWrap = wrapTextLinesWithMeta(ctx, opts.title, contentW, 2);
    if (!titleWrap.truncated) break;
    titleSize -= 2;
  }
  const titleLineH = Math.round(titleSize * 1.28);
  for (const line of titleWrap.lines) {
    ctx.fillText(line, padX, blockY);
    blockY += titleLineH;
  }

  // Signature minimal summary line
  blockY += 12;
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
  let metaFontSize = 30;
  while (metaFontSize > 22) {
    ctx.font = `500 ${metaFontSize}px ${FONT_FAMILY}`;
    if (ctx.measureText(metaLine).width <= contentW) break;
    metaFontSize -= 2;
  }
  ctx.fillText(metaLine, padX, blockY);

  if (isFiniteNumber(opts.tempMinC) && isFiniteNumber(opts.tempMaxC)) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.font = `500 24px ${FONT_FAMILY}`;
    ctx.fillText(
      `최저 ${opts.tempMinC.toFixed(1)}° · 최고 ${opts.tempMaxC.toFixed(1)}°C · ERA5 재분석`,
      padX,
      blockY + 46,
    );
  }
  ctx.restore();

  // 5. Subtle domain watermark at bottom center
  const hostWatermark = getSiteHostWatermark();
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
  ctx.font = `500 22px ${FONT_FAMILY}`;
  ctx.fillText(hostWatermark, W / 2, H - 56);
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG 생성에 실패했습니다');

  const filename = `sky-${opts.dateIso}-${sanitizeFilenameSegment(opts.city)}.png`;
  const pngFile = new File([blob], filename, { type: 'image/png' });

  // Mobile Web Share API (files) when supported
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      if (navigator.canShare({ files: [pngFile] })) {
        await navigator.share({
          files: [pngFile],
          title: `${opts.title} (${dotDate})`,
          text: metaLine,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to standard file download on share error
    }
  }

  // Standard PNG file download
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
