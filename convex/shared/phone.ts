/** Kenyan numbers are stored as 2547XXXXXXXX so 07.., +254.. and 254.. all match. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (input.trim().startsWith("+")) return digits;
  if (digits.length === 10 && digits.startsWith("0")) return `254${digits.slice(1)}`;
  if (digits.length === 9 && /^[17]/.test(digits)) return `254${digits}`;
  return digits;
}

export function isValidPhone(input: string): boolean {
  if (!/^\+?[\d\s()-]+$/.test(input.trim())) return false;
  const length = normalizePhone(input).length;
  return length >= 9 && length <= 15;
}

/** Turns a partially typed number into the stored prefix form. */
export function phoneSearchPrefix(input: string): string {
  const digits = input.replace(/\D/g, "");
  return digits.startsWith("0") ? `254${digits.slice(1)}` : digits;
}
