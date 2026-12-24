export const DAYS_IN_MONTH: readonly number[] = [
  31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
];

export function isValidMmdd(mmdd: string): boolean {
  if (!/^\d{2}-\d{2}$/.test(mmdd)) return false;
  const month = Number.parseInt(mmdd.slice(0, 2), 10);
  const day = Number.parseInt(mmdd.slice(3, 5), 10);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= DAYS_IN_MONTH[month - 1];
}

export function getTodayKstMmdd(): string {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

export function stepMmdd(mmdd: string, delta: -1 | 1): string {
  let month = Number.parseInt(mmdd.slice(0, 2), 10);
  let day = Number.parseInt(mmdd.slice(3, 5), 10) + delta;

  if (day < 1) {
    month = month === 1 ? 12 : month - 1;
    day = DAYS_IN_MONTH[month - 1];
  } else if (day > DAYS_IN_MONTH[month - 1]) {
    month = month === 12 ? 1 : month + 1;
    day = 1;
  }

  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function pickRandomActiveDay(activeDays: string[], excludeMmdd?: string): string {
  const pool = activeDays.filter((d) => d !== excludeMmdd);
  const target = pool.length > 0 ? pool : activeDays;
  if (target.length === 0) return '12-24';
  return target[Math.floor(Math.random() * target.length)];
}
