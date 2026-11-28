export const attemptsKey = 'explorastruct.tentativas.v1';
export interface Attempt {
  model: string;
  mode: 'game' | 'tour';
  endedAt: string;
  outcome: 'concluída' | 'interrompida';
  damagePercent: number | null;
  originalVolume: number;
  removedVolume: number;
}
export function readAttempts(): Attempt[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(attemptsKey) ?? '[]');
    return Array.isArray(rows)
      ? rows.filter(
          (r) =>
            r &&
            typeof r.model === 'string' &&
            (r.damagePercent === null ||
              (Number.isFinite(r.damagePercent) && r.damagePercent >= 0 && r.damagePercent <= 100)),
        )
      : [];
  } catch {
    return [];
  }
}
export function saveAttempt(row: Attempt) {
  try {
    localStorage.setItem(attemptsKey, JSON.stringify([...readAttempts().slice(-99), row]));
  } catch {
    /* O resultado da sessão continua visível sem armazenamento local. */
  }
}
