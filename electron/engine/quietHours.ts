/** Quiet hours ("22:30"–"07:00", across midnight too). Pure, shared by every part that announces things. */
export function inQuietHours(from: string, to: string, now = new Date()): boolean {
  const mins = (t: string) => {
    const [h, m] = t.split(':').map((n) => parseInt(n, 10));
    return (h || 0) * 60 + (m || 0);
  };
  const cur = now.getHours() * 60 + now.getMinutes();
  const a = mins(from);
  const b = mins(to);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}
