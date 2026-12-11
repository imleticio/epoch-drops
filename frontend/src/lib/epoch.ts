// The preprod epoch clock shown in the hero, computed locally from the
// network's slot configuration (MeshJS's SLOT_CONFIG_NETWORK.preprod: the
// Shelley era starts at epoch 4, 2022-06-21 00:00 UTC, with 432,000 slots of
// 1 s per epoch). No network calls: epoch boundaries only move by hard fork.
import { SLOT_CONFIG_NETWORK } from "@meshsdk/core";

const PREPROD = SLOT_CONFIG_NETWORK.preprod;

/** Length of a preprod epoch, ms (5 days). */
export const EPOCH_MS = PREPROD.epochLength * PREPROD.slotLength;

export interface EpochClock {
  epoch: number;
  /** POSIX ms of the epoch's first and the next epoch's first slot. */
  start: number;
  end: number;
  /** Share of the epoch elapsed, 0 (at its start) to < 1. */
  progress: number;
  /** ms until the next epoch. */
  remainingMs: number;
}

/** The preprod epoch at POSIX ms `now`. */
export function epochAt(now: number): EpochClock {
  const index = Math.floor((now - PREPROD.zeroTime) / EPOCH_MS);
  const start = PREPROD.zeroTime + index * EPOCH_MS;
  const end = start + EPOCH_MS;
  return {
    epoch: PREPROD.startEpoch + index,
    start,
    end,
    progress: (now - start) / EPOCH_MS,
    remainingMs: end - now,
  };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** `ms` as "4d 23h" (a day or more) or "0h 49m", floored. */
export function epochDurationText(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours >= 24
    ? `${Math.floor(hours / 24)}d ${pad2(hours % 24)}h`
    : `${hours}h ${pad2(minutes % 60)}m`;
}

const unit = (n: number, name: string) =>
  n === 0 ? [] : [`${n} ${name}${n === 1 ? "" : "s"}`];

/** `ms` spelled out for screen readers: "4 days 23 hours", "49 minutes". */
export function epochSpokenText(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  const parts = [
    ...unit(Math.floor(hours / 24), "day"),
    ...unit(hours % 24, "hour"),
    ...unit(minutes % 60, "minute"),
  ];
  return parts.length ? parts.join(" ") : "less than a minute";
}

/** An epoch's `progress` (0 to < 1) as a whole, floored percent. */
export function epochPercent(progress: number): number {
  return Math.floor(progress * 100);
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** POSIX ms `at` as "Dec 12, 00:00 UTC". */
export function epochEndText(at: number): string {
  const d = new Date(at);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

/** POSIX ms `at` as its UTC day, "Dec 7". */
export function epochDayText(at: number): string {
  const d = new Date(at);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** The labels at the ends of the header's epoch line. */
export function epochEdgeLabels(clock: EpochClock): {
  start: string;
  end: string;
} {
  return {
    start: `Epoch ${clock.epoch} · started ${epochDayText(clock.start)}`,
    end: `${clock.epoch + 1} · ${epochDayText(clock.end)}`,
  };
}

/** A dot of an epoch track: its palette tone (0 amber, 1 pink, 2 violet,
 * 3 cyan; null while unlit) and whether it is the "now" dot. */
export interface TrackDot {
  tone: number | null;
  now: boolean;
}

// Ordered-dither thresholds between two neighbouring tones.
const DITHER = [0, 0.5, 0.25, 0.75];

/** `count` dots for an epoch `progress` (0 to < 1): lit up to the elapsed
 * share, amber → pink → violet → cyan along the line, the last lit one "now". */
export function epochTrack(progress: number, count: number): TrackDot[] {
  const now = Math.min(count - 1, Math.floor(progress * count));
  return Array.from({ length: count }, (_, i) => {
    if (i > now) return { tone: null, now: false };
    const x = count > 1 ? (i / (count - 1)) * 3 : 0;
    const step = Math.min(2, Math.floor(x));
    return {
      tone: x - step > DITHER[i % 4] ? step + 1 : step,
      now: i === now,
    };
  });
}
