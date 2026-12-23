/** Normalise Pakistani mobile numbers to +923XXXXXXXXX. Returns null if invalid. */
export function normalizePhone(input) {
  const d = String(input || '').replace(/\D/g, '');
  const m = d.match(/^(?:0092|92|0)?(3\d{9})$/);
  return m ? `+92${m[1]}` : null;
}
