// The "Vesting" screen, kept free of React so it is unit-tested: every text
// and number shown for the connected wallet's vesting positions. Listing and
// withdrawing are the off-chain `listVestings` and `withdrawWithWallet` use
// cases (the contracts-library's own claimParts).
import { VestingError, type VestingPosition } from "epoch-drops-off-chain";

import { formatUtc } from "./claim.js";
import { assetLabel } from "./create.js";
import { failureText } from "./txError.js";

/** The empty state. */
export const NO_POSITIONS_TEXT = "No vesting positions for this wallet.";

const fmt = (n: bigint) => n.toLocaleString("en-US");

const messageOf = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
};

/** Released (vested) share of the total, 0..100, floored: the progress bar. */
export function releasedPercent(p: VestingPosition): number {
  if (p.total <= 0n) return 0;
  const pct = Number((p.vested * 100n) / p.total);
  return Math.min(100, Math.max(0, pct));
}

/** Released vs total, what was withdrawn and what is still in the contract. */
export function releasedText(p: VestingPosition): string {
  return `${fmt(p.vested)} of ${fmt(p.total)} ${assetLabel(p.token.assetName)} released (${releasedPercent(p)}%) · ${fmt(p.withdrawn)} withdrawn · ${fmt(p.locked)} in contract`;
}

/** The vesting window and the locker's recovery time. */
export function scheduleText(p: VestingPosition): string {
  return `Vests linearly from ${formatUtc(p.startTime)} to ${formatUtc(p.endTime)}; unwithdrawn tokens can be recovered by the locker after ${formatUtc(p.recoveryTime)}.`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Time left until the vesting end, floored: "23d 04h", or "04h 30m" within
 * the last day. Null once the vesting has ended.
 */
export function countdownText(p: VestingPosition): string | null {
  const left = p.endTime - p.now;
  if (left <= 0) return null;
  const minutes = Math.floor(left / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  return days > 0
    ? `${days}d ${pad2(hours % 24)}h`
    : `${pad2(hours)}h ${pad2(minutes % 60)}m`;
}

/** The label of a position's withdraw button. */
export function withdrawButtonText(p: VestingPosition): string {
  if (p.withdrawable > 0n) return `Withdraw ${fmt(p.withdrawable)} available`;
  return p.now <= p.startTime
    ? "Nothing to withdraw yet"
    : "Nothing to withdraw now";
}

/** A successful withdrawal. */
export function withdrawnText(
  withdrawn: bigint,
  remaining: bigint,
  assetName: string,
): string {
  const tokens = `${fmt(withdrawn)} ${assetLabel(assetName)}`;
  return remaining > 0n
    ? `Withdrew ${tokens}; ${fmt(remaining)} stay locked.`
    : `Withdrew ${tokens}; the position is fully withdrawn.`;
}

/** A failed withdrawal as shown to the user. */
export function withdrawErrorText(err: unknown): string {
  return err instanceof VestingError
    ? err.message
    : failureText(err, "Withdrawal");
}

/** A failed read of the positions. */
export function listErrorText(err: unknown): string {
  return `Could not read the vesting positions: ${messageOf(err)}`;
}

/** The first thing missing before positions can be listed, or null. */
export function vestingBlocker(r: {
  wallet: boolean;
  provider: boolean;
}): string | null {
  if (!r.wallet) return "Connect a preprod wallet first.";
  if (!r.provider) {
    return "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to read the chain and submit.";
  }
  return null;
}

/** One cell of the vesting block grid. */
export type BlockState = "withdrawn" | "available" | "locked";

const maxBig = (a: bigint, b: bigint) => (a > b ? a : b);

/**
 * The position split by state: withdrawn, released but not yet withdrawn
 * (available), and still locked by the schedule. Adds up to `total`.
 */
export function blockAmounts(p: VestingPosition): Record<BlockState, bigint> {
  const released = maxBig(p.vested, p.withdrawn);
  return {
    withdrawn: p.withdrawn,
    available: released - p.withdrawn,
    locked: maxBig(p.total - released, 0n),
  };
}

/**
 * The position as `cells` blocks, in order: withdrawn, available, then locked
 * (see `blockAmounts`). Boundaries are floored on the cumulative share, so the
 * counts always add up to `cells`.
 */
export function blockStates(p: VestingPosition, cells = 100): BlockState[] {
  if (p.total <= 0n) return Array<BlockState>(cells).fill("locked");
  const { withdrawn, available } = blockAmounts(p);
  const cut = (x: bigint): number =>
    Number((maxBig(0n, x < p.total ? x : p.total) * BigInt(cells)) / p.total);
  const withdrawnEnd = cut(withdrawn);
  const releasedEnd = cut(withdrawn + available);
  return Array.from({ length: cells }, (_, i) =>
    i < withdrawnEnd ? "withdrawn" : i < releasedEnd ? "available" : "locked",
  );
}
