import type { HistoricalEvent, EraCode } from '@/types/event';
import { getCardToneToken, getWeatherEmoji } from '@/lib/theme';
import { resolveSkyPlate } from '@/components/sky/SkyBackdrop';
import { isFiniteNumber } from '@/lib/safe-url';

const W = 1080;
const H = 1350;
const M = 72;
const CW = W - M * 2;

const ERA_LABELS_KO: Record<EraCode, string> = {
  'three-kingdoms': '한국사 · 삼국~남북국',
  goryeo: '한국사 · 고려',
  joseon: '한국사 · 조선',
  'korean-modern': '한국사 · 근현대',
  'world-ancient': '세계사 · 고대',
  'world-medieval': '세계사 · 중세',
  'world-modern': '세계사 · 근현대',
};

const SANS = '"Pretendard Variable", "Pretendard", system-ui, -apple-system, sans-serif';
const SERIF = SANS;

function fmtMinus(n: number, digits = 1): string {
  return n.toFixed(digits).replace('-', '\u2212');
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapLinesWithMeta(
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
    const word = words[wi];
    const candidate = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      cur = candidate;
    } else if (!cur) {
      // Split overly long token character by character
      let part = '';
      for (let ci = 0; ci < word.length; ci++) {
        const ch = word[ci];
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
      if (truncated && wi < words.length) break;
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

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  return wrapLinesWithMeta(ctx, text, maxWidth, maxLines).lines;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  text: string,
  opts: {
    font: string;
    color: string;
    bg: string;
    border: string;
    dotColor?: string;
    padX?: number;
  },
): number {
  ctx.save();
  ctx.font = opts.font;
  const padX = opts.padX ?? 22;
  const dotSpace = opts.dotColor ? 20 : 0;
  const tw = ctx.measureText(text).width;
  const w = Math.ceil(tw + padX * 2 + dotSpace);

  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = opts.bg;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = opts.border;
  ctx.stroke();

  if (opts.dotColor) {
    ctx.beginPath();
    ctx.arc(x + padX + 4, y + h / 2, 5, 0, Math.PI * 2);
    ctx.fillStyle = opts.dotColor;
    ctx.fill();
  }

  ctx.fillStyle = opts.color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX + dotSpace, y + h / 2 + 1);
  ctx.restore();
  return w;
}

function drawHorizonMark(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string) {
  ctx.save();
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.arc(x + 19, y + 20, 13, Math.PI, 0, false);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 22);
  ctx.lineTo(x + 36, y + 22);
  ctx.stroke();

  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x + 9, y + 28.5);
  ctx.lineTo(x + 29, y + 28.5);
  ctx.stroke();
  ctx.restore();
}

function drawPinIcon(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string) {
  ctx.save();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x + 9, y + 9, 8.5, Math.PI * 0.82, Math.PI * 0.18, false);
  ctx.lineTo(x + 9, y + 22);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#090d14';
  ctx.beginPath();
  ctx.arc(x + 9, y + 9, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSubtleGrain(ctx: CanvasRenderingContext2D, seedStr: string) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const tctx = tile.getContext('2d');
  if (!tctx) return;
  const img = tctx.createImageData(160, 160);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const v = (h >>> 24) & 0xff;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 10;
  }
  tctx.putImageData(img, 0, 0);
  const pat = ctx.createPattern(tile, 'repeat');
  if (pat) {
    ctx.save();
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

/**
 * Render and download a sleek 1080×1350 editorial share card PNG directly in the browser.
 * Works for all 366 days / 1,134 events with zero server cost.
 */
export async function downloadEventCardPng(event: HistoricalEvent): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // proceed with system fonts if font loading fails
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const sensitive = Boolean(event.sensitive);
  const tone = getCardToneToken(event.card_tone);
  const plate = resolveSkyPlate(event.card_tone, event.weather.condition_code, event.era, event.time_of_day);
  const isDoc = event.weather.measurement === 'documentary';

  const textColor = sensitive ? '#F1F5F9' : plate.text;
  const accentColor = sensitive ? '#CBD5E1' : plate.accent;
  const gradColors: readonly string[] = sensitive
    ? ['#0b0f16', '#161d27', '#232c3a']
    : tone.gradient;

  // 1. Multi-layered atmospheric sky gradient
  const bgGrad = ctx.createLinearGradient(0, 0, W * 0.25, H);
  bgGrad.addColorStop(0, gradColors[0] ?? '#0b0f16');
  bgGrad.addColorStop(0.52, gradColors[1] ?? '#161d27');
  bgGrad.addColorStop(1, gradColors[2] ?? '#232c3a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle celestial glow matched to time_of_day
  const glowColor = sensitive
    ? 'rgba(190, 204, 220, 0.08)'
    : event.time_of_day === 'dusk'
      ? 'rgba(244, 146, 106, 0.28)'
      : event.time_of_day === 'dawn'
        ? 'rgba(251, 196, 148, 0.24)'
        : event.time_of_day === 'night'
          ? 'rgba(196, 214, 255, 0.14)'
          : 'rgba(255, 240, 210, 0.18)';

  const radial = ctx.createRadialGradient(W * 0.78, H * 0.16, 20, W * 0.78, H * 0.16, W * 0.72);
  radial.addColorStop(0, glowColor);
  radial.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, W, H);

  // Scrim for guaranteed WCAG AA readability
  const scrim = ctx.createLinearGradient(0, 0, 0, H);
  scrim.addColorStop(0, 'rgba(5, 10, 18, 0.24)');
  scrim.addColorStop(0.45, 'rgba(5, 10, 18, 0.16)');
  scrim.addColorStop(0.8, 'rgba(5, 10, 18, 0.68)');
  scrim.addColorStop(1, 'rgba(5, 10, 18, 0.86)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, W, H);

  drawSubtleGrain(ctx, event.id);

  // 2. Top Bar: Date Pill + Era Pill (+ Memorial pill if sensitive)
  const regionDot = sensitive ? '#cbd5e1' : event.region === 'kr' ? '#e07a5f' : '#60a5fa';
  const dateText =
    event.display_date.length <= 24
      ? event.display_date
      : `${event.solar_year}.${event.mmdd.replace('-', '.')} (${event.calendar_type === 'lunar' ? '음력 환산' : '원력 환산'})`;
  const w1 = drawPill(ctx, M, 60, 46, dateText, {
    font: `600 21px ${SANS}`,
    color: 'rgba(255,255,255,0.96)',
    bg: 'rgba(8, 13, 22, 0.54)',
    border: 'rgba(255, 255, 255, 0.24)',
    dotColor: regionDot,
  });

  const w2 = drawPill(ctx, M + w1 + 10, 62, 42, ERA_LABELS_KO[event.era], {
    font: `500 18px ${SANS}`,
    color: 'rgba(255,255,255,0.86)',
    bg: 'rgba(8, 13, 22, 0.36)',
    border: 'rgba(255, 255, 255, 0.18)',
    padX: 18,
  });

  if (sensitive) {
    drawPill(ctx, M + w1 + w2 + 20, 62, 42, '추모 · 기록', {
      font: `600 17px ${SANS}`,
      color: '#e2e8f0',
      bg: 'rgba(203, 213, 225, 0.14)',
      border: 'rgba(203, 213, 225, 0.42)',
      padX: 16,
    });
  }

  // 3. Weather Hero
  let curY = 200;
  const w = event.weather;
  if (isDoc) {
    // Kicker
    ctx.fillStyle = accentColor;
    ctx.font = `600 20px ${SANS}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(w.grade === 'S' ? '승정원일기 당일 원문' : '사료 원문 기록', M, curY);

    // Big serif condition label (auto-fit to avoid colliding with hanja seal or card edge)
    const docLabelMaxW = w.hanja_seal ? CW - 184 - 28 : CW;
    let docLabelSize = 84;
    while (docLabelSize > 44) {
      ctx.font = `700 ${docLabelSize}px ${SERIF}`;
      if (ctx.measureText(w.label).width <= docLabelMaxW) break;
      docLabelSize -= 2;
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.48)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = textColor;
    ctx.font = `700 ${docLabelSize}px ${SERIF}`;
    ctx.fillText(w.label, M, curY + 102, docLabelMaxW);
    ctx.restore();

    // Vermilion seal ONLY when hanja_seal is present (East Asian chronicles)
    if (w.hanja_seal) {
      const sealSize = 184;
      const sealX = W - M - sealSize;
      const sealY = curY + 6;
      ctx.save();
      ctx.translate(sealX + sealSize / 2, sealY + sealSize / 2);
      ctx.rotate((-2.4 * Math.PI) / 180);
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 12;
      roundRectPath(ctx, -sealSize / 2, -sealSize / 2, sealSize, sealSize, 24);
      ctx.fillStyle = '#C53A2A';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      roundRectPath(ctx, -sealSize / 2 + 12, -sealSize / 2 + 12, sealSize - 24, sealSize - 24, 15);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(250, 236, 218, 0.84)';
      ctx.stroke();
      ctx.fillStyle = '#FBF0E2';
      ctx.font = `700 104px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(w.hanja_seal, 0, 4);
      ctx.restore();
    }

    drawPill(ctx, M, curY + 132, 44, '기온 미측정 · 사료 원문', {
      font: `600 19px ${SANS}`,
      color: '#F7EFE2',
      bg: 'rgba(18, 13, 10, 0.56)',
      border: 'rgba(240, 181, 141, 0.42)',
      dotColor: accentColor,
    });

    if (w.raw_text) {
      const boxY = curY + 196;
      ctx.font = `400 22px ${SERIF}`;
      const rawLines = wrapLines(ctx, `「${w.raw_text}」`, CW - 44, 2);
      const boxH = 34 + rawLines.length * 34;
      roundRectPath(ctx, M, boxY, CW, boxH, 18);
      ctx.fillStyle = 'rgba(18, 13, 10, 0.56)';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(240, 181, 141, 0.34)';
      ctx.stroke();
      ctx.fillStyle = '#F7EFE2';
      ctx.textBaseline = 'top';
      rawLines.forEach((ln, idx) => ctx.fillText(ln, M + 22, boxY + 18 + idx * 34));
      curY = boxY + boxH + 44;
    } else {
      curY += 220;
    }
  } else {
    const kicker = event.local_time_label ? `당일 기온 · ${event.local_time_label}` : '당일 기온';
    ctx.fillStyle = accentColor;
    ctx.font = `600 20px ${SANS}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(kicker, M, curY);

    let bigTemp = '—';
    if (isFiniteNumber(w.temp_c)) bigTemp = `${fmtMinus(w.temp_c)}°C`;
    else if (isFiniteNumber(w.temp_min_c) && isFiniteNumber(w.temp_max_c)) {
      bigTemp = `${fmtMinus(w.temp_min_c)}° ~ ${fmtMinus(w.temp_max_c)}°C`;
    } else if (isFiniteNumber(w.temp_max_c)) bigTemp = `${fmtMinus(w.temp_max_c)}°C`;
    else if (isFiniteNumber(w.temp_min_c)) bigTemp = `${fmtMinus(w.temp_min_c)}°C`;

    const isRange = bigTemp.includes('~');
    let tempSize = isRange ? 98 : 148;
    while (tempSize > 56) {
      ctx.font = `300 ${tempSize}px ${SANS}`;
      if (ctx.measureText(bigTemp).width <= CW) break;
      tempSize -= 4;
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = textColor;
    ctx.font = `300 ${tempSize}px ${SANS}`;
    ctx.fillText(bigTemp, M - 4, curY + (isRange ? 116 : 150), CW);
    ctx.restore();

    drawPill(ctx, M, curY + (isRange ? 148 : 182), 46, `${getWeatherEmoji(w.condition_code)} ${w.label}`, {
      font: `600 22px ${SANS}`,
      color: 'rgba(255,255,255,0.96)',
      bg: 'rgba(10, 16, 26, 0.54)',
      border: 'rgba(255, 255, 255, 0.26)',
    });

    curY += isRange ? 236 : 272;
  }

  // 4. Divider with accent bar
  ctx.fillStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.fillRect(M, curY, CW, 1.5);
  ctx.fillStyle = accentColor;
  roundRectPath(ctx, M, curY - 1, 64, 3.5, 2);
  ctx.fill();

  // 5. Location + Title + whyThisDaySky / One-liner
  curY += 36;
  drawPinIcon(ctx, M, curY - 2, accentColor);
  ctx.fillStyle = accentColor;
  ctx.font = `600 25px ${SANS}`;
  ctx.textBaseline = 'top';
  ctx.fillText(event.location.name, M + 28, curY - 2, CW - 28);

  curY += 44;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.48)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = textColor;
  let titleSize = 50;
  let titleLines: string[] = [];
  while (titleSize >= 36) {
    ctx.font = `700 ${titleSize}px ${SERIF}`;
    const wrapped = wrapLinesWithMeta(ctx, event.title, CW, 2);
    titleLines = wrapped.lines;
    if (!wrapped.truncated) break;
    titleSize -= 2;
  }
  const titleLH = Math.round(titleSize * 1.32);
  titleLines.forEach((ln, i) => ctx.fillText(ln, M, curY + i * titleLH));
  ctx.restore();

  curY += titleLines.length * titleLH + 22;
  const leadText = (event.whyThisDaySky || event.one_liner || '').trim();
  ctx.fillStyle = 'rgba(241, 245, 249, 0.90)';
  ctx.font = `400 25px ${SANS}`;
  const leadLines = wrapLines(ctx, leadText, CW, 3);
  leadLines.forEach((ln, i) => ctx.fillText(ln, M, curY + i * 39));

  // 6. 3 Frosted-Glass Metric Cards
  const cardTop = 1020;
  const cardH = 154;
  const gap = 16;
  const cardW = (CW - gap * 2) / 3;

  const metrics: Array<{ k: string; v: string; sub: string; serif?: boolean }> = isDoc
    ? [
        { k: '기록 유형', v: w.grade === 'S' ? '직접 관측 사료' : '정성 기상 사료', sub: '기온 추정 없음' },
        {
          k: '사료 원문',
          v: (w.raw_text || w.label).slice(0, 12) + ((w.raw_text || '').length > 12 ? '…' : ''),
          sub: '원기록 인용',
          serif: true,
        },
        {
          k: '출처 서책',
          v: w.source_name.slice(0, 12) + (w.source_name.length > 12 ? '…' : ''),
          sub: '계측 이전 기록',
        },
      ]
    : [
        {
          k: '최저 / 최고',
          v:
            isFiniteNumber(w.temp_min_c) && isFiniteNumber(w.temp_max_c)
              ? `${fmtMinus(w.temp_min_c)}° / ${fmtMinus(w.temp_max_c)}°C`
              : isFiniteNumber(w.temp_c)
                ? `${fmtMinus(w.temp_c)}°C`
                : '기록 없음',
          sub: isFiniteNumber(w.temp_c) ? `일평균 ${fmtMinus(w.temp_c)}°C` : '당일 기온',
        },
        {
          k: '강수량',
          v: isFiniteNumber(w.precip_mm) ? `${w.precip_mm.toFixed(1)} mm` : '기록 없음',
          sub: isFiniteNumber(w.precip_mm) ? '당일 누적' : '미제공',
        },
        {
          k: '최대 풍속',
          v: isFiniteNumber(w.wind_kmh_max) ? `${w.wind_kmh_max.toFixed(1)} km/h` : '기록 없음',
          sub:
            isFiniteNumber(w.wind_kmh_max)
              ? `약 ${(w.wind_kmh_max / 3.6).toFixed(1)} m/s`
              : isFiniteNumber(w.station_distance_km)
                ? `거리 ${w.station_distance_km}km`
                : '미제공',
        },
      ];

  metrics.forEach((m, idx) => {
    const x = M + idx * (cardW + gap);
    roundRectPath(ctx, x, cardTop, cardW, cardH, 24);
    ctx.fillStyle = `rgba(6, 12, 22, ${Math.min(0.68, plate.panelDarkAlpha + 0.24).toFixed(2)})`;
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = `500 17px ${SANS}`;
    ctx.fillText(m.k, x + 22, cardTop + 22);

    // Auto-fit metric value inside card
    let vSize = 29;
    while (vSize > 19) {
      ctx.font = `600 ${vSize}px ${m.serif ? SERIF : SANS}`;
      if (ctx.measureText(m.v).width <= cardW - 44) break;
      vSize -= 1;
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(m.v, x + 22, cardTop + 66);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.font = `400 16px ${SANS}`;
    ctx.fillText(m.sub, x + 22, cardTop + 114);
  });

  // 7. Footer
  const ftY = 1218;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(M, ftY, CW, 1);

  drawHorizonMark(ctx, M, ftY + 26, accentColor);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.font = `700 24px ${SANS}`;
  ctx.textBaseline = 'top';
  ctx.fillText('그날의 하늘', M + 48, ftY + 32);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
  ctx.font = `500 17px ${SANS}`;
  const srcText = w.source_name.length > 42 ? `${w.source_name.slice(0, 41)}…` : w.source_name;
  ctx.fillText(srcText, W - M, ftY + 26);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.font = `400 15px ${SANS}`;
  const configuredSiteUrl =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.PUBLIC_SITE_URL === 'string'
      ? import.meta.env.PUBLIC_SITE_URL.trim()
      : '';
  let siteHost = 'skyofthatday.wayvedev.workers.dev';
  if (configuredSiteUrl) {
    try {
      siteHost = new URL(configuredSiteUrl).host;
    } catch {
      siteHost = configuredSiteUrl.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || siteHost;
    }
  } else if (typeof window !== 'undefined' && window.location.host) {
    siteHost = window.location.host;
  }
  const footerUrl = event.id.startsWith('custom-')
    ? siteHost
    : `${siteHost}/${event.mmdd}/${event.slug}/`;
  ctx.fillText(footerUrl, W - M, ftY + 54);
  ctx.textAlign = 'left';

  // Trigger clean PNG download
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG 생성 실패');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${event.mmdd}-${event.slug}-sky-card.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
