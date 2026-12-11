export const MINUTES_PER_DAY = 24 * 60;

export function minutesOfDay(time?: string): number | null {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(time?.trim() ?? '');
  if (!match || Number(match[1]) >= 24) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function inSleepHours(sleep?: string, wake?: string, now = new Date()): boolean {
  const start = minutesOfDay(sleep);
  const end = minutesOfDay(wake);
  if (start === null || end === null || start === end) return false;
  const minute = now.getHours() * 60 + now.getMinutes();
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}
