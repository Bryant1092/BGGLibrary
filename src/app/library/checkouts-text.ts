/** "214 checkouts" for the Most played (all time) sort; '' when Tabletop.Events gave no number. */
export function checkoutsText(n: number | null | undefined): string {
  const count = Number(n);
  if (!Number.isFinite(count) || count < 0) return '';
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'checkout' : 'checkouts'}`;
}
