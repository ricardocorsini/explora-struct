import type { Layout } from './level';

const recordPrefix = 'explorastruct.recorde.v1.';

export function courseKey(modelId: string, scale: number, layout: Layout) {
  const position = ({ x, y, z }: Layout['spawn']) =>
    [x, y, z].map((metres) => Math.round(metres * 100));
  return JSON.stringify([
    modelId,
    scale,
    position(layout.spawn),
    layout.relays.map(position),
    layout.patrols.map((patrol) => patrol.map(position)),
    layout.airPatrol?.map(position) ?? null,
  ]);
}

export interface RecordResult {
  bestTime: number;
  improved: boolean;
}

function isCompleteRun(value: unknown, relayCount: number): value is number[] {
  return (
    relayCount > 0 &&
    Array.isArray(value) &&
    value.length === relayCount &&
    value.every((time, i) => Number.isSafeInteger(time) && time >= (i ? value[i - 1] : 0))
  );
}

export class ChallengeRecords {
  private memory = new Map<string, readonly number[]>();

  read(course: string, relayCount: number) {
    const key = recordPrefix + course;
    const cached = this.memory.get(key);
    let stored: unknown;
    try {
      stored = JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
      /* Em caso de falha no armazenamento, vale o recorde desta sessão. */
    }
    if (isCompleteRun(stored, relayCount) && (!cached || stored.at(-1)! < cached.at(-1)!)) {
      this.memory.set(key, stored);
      return stored;
    }
    return cached?.length === relayCount ? cached : null;
  }

  save(course: string, splits: readonly number[], relayCount: number): RecordResult | null {
    if (!isCompleteRun(splits, relayCount)) return null;
    const record = this.read(course, relayCount)?.at(-1);
    const time = splits.at(-1)!;
    if (record !== undefined && record <= time) return { bestTime: record, improved: false };
    const key = recordPrefix + course;
    this.memory.set(key, [...splits]);
    try {
      localStorage.setItem(key, JSON.stringify(splits));
    } catch {
      /* O jogador ainda pode comparar as próximas tentativas nesta sessão. */
    }
    return { bestTime: time, improved: true };
  }
}

export class AttemptClock {
  private accumulated = 0;
  private resumedAt: number | null = null;

  reset() {
    this.accumulated = 0;
    this.resumedAt = null;
  }

  resume(now = performance.now()) {
    this.resumedAt ??= now;
  }

  stop(now = performance.now()) {
    this.accumulated = this.elapsed(now);
    this.resumedAt = null;
  }

  time(now = performance.now()) {
    return Math.floor(this.elapsed(now) / 10);
  }

  private elapsed(now: number) {
    return this.accumulated + (this.resumedAt === null ? 0 : Math.max(0, now - this.resumedAt));
  }
}

export function formatTime(centiseconds: number, precision: 1 | 2 = 2) {
  const minutes = String(Math.floor(centiseconds / 6000)).padStart(2, '0');
  const seconds = String(Math.floor(centiseconds / 100) % 60).padStart(2, '0');
  const fraction = String(centiseconds % 100).padStart(2, '0').slice(0, precision);
  return minutes + ':' + seconds + ',' + fraction;
}
