// Money is stored and calculated as integer cents, never as a float.

/** "1,500.50" -> 150050. Returns null for anything that is not a plain amount. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatMoney(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Cents back to the text an input shows. */
export const moneyInput = (cents: number) => String(cents / 100);
