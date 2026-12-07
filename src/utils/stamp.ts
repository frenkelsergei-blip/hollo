/** When a line was said, small: "09:41" today, "Yesterday 21:10", or "5 Dec 21:10" — in Hebrew for Hebrew lines. */
export function stamp(t: number, he = false): string {
  if (!t) return '';
  const d = new Date(t);
  const locale = he ? 'he-IL' : 'en-GB';
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86_400_000);
  if (diff === 0) return time;
  if (diff === 1) return `${he ? 'אתמול' : 'Yesterday'} ${time}`;
  if (diff < 7) return `${d.toLocaleDateString(locale, { weekday: 'long' })} ${time}`;
  return `${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${time}`;
}
