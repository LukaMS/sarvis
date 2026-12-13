// Decides whether a barcode the camera reports should start a lookup (P5B.9).
// The camera reports the same code several times a second while it stays in view; one scan must be one lookup.

/** The same code is ignored this long after it was last accepted (covers Back from the product page). */
export const SCAN_COOLDOWN_MS = 8000;

export interface LastScan {
  code: string;
  at: number;
}

/** True when `code` should start a lookup: it is not the code accepted less than the cool-down ago. */
export function shouldLookUp(
  last: LastScan | null,
  code: string,
  now: number,
  cooldownMs: number = SCAN_COOLDOWN_MS,
): boolean {
  const c = code.trim();
  if (!c) return false;
  if (!last) return true;
  return last.code !== c || now - last.at >= cooldownMs;
}
