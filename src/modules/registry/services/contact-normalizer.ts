/**
 * One canonical form per contact type, used by every module.
 *
 * Per-organisation uniqueness is only meaningful if `08030000040`,
 * `2348030000040` and `+234 803 000 0040` collapse to the same value — otherwise
 * the same person is "new" each time they are entered differently.
 */
export function normalizePhone(raw?: string | null, dialCode = '234'): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) return `+${dialCode}${digits.slice(1)}`;
  if (digits.startsWith(dialCode)) return `+${digits}`;
  return `+${dialCode}${digits}`;
}

export function normalizeEmail(raw?: string | null): string | null {
  if (!raw) return null;
  const value = String(raw).trim().toLowerCase();
  return value.includes('@') ? value : null;
}

export function normalizeUsername(raw?: string | null): string | null {
  if (!raw) return null;
  const value = String(raw).trim().toLowerCase();
  return value.length ? value : null;
}
