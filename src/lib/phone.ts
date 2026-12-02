/**
 * Normalise un numéro nord-américain au format E.164 (+15145551234).
 * Retourne null si le numéro n'est pas valide.
 */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export function formatPhone(e164: string): string {
  const d = e164.replace(/\D/g, "").slice(-10);
  if (d.length !== 10) return e164;
  return `${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6)}`;
}
