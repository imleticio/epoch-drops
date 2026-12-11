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

/** `ms` as "2d 18h 00m", floored to the minute. */
export function epochCountdownText(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  return `${Math.floor(hours / 24)}d ${pad2(hours % 24)}h ${pad2(minutes % 60)}m`;
}
