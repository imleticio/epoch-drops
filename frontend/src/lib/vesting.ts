// The "Vesting" screen, kept free of React so it is unit-tested: every text
// and number shown for the connected wallet's vesting positions. Listing and
// withdrawing are the off-chain `listVestings` and `withdrawWithWallet` use
// cases (the contracts-library's own claimParts).
import { VestingError, type VestingPosition } from "epoch-drops-off-chain";

import { formatUtc } from "./claim.js";
import { assetLabel } from "./create.js";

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

/** Released vs total, what was withdrawn and what is still locked. */
export function releasedText(p: VestingPosition): string {
  return `${fmt(p.vested)} of ${fmt(p.total)} ${assetLabel(p.token.assetName)} released (${releasedPercent(p)}%) · ${fmt(p.withdrawn)} withdrawn · ${fmt(p.locked)} still locked`;
}

/** The vesting window and the locker's recovery time. */
export function scheduleText(p: VestingPosition): string {
  return `Vests linearly from ${formatUtc(p.startTime)} to ${formatUtc(p.endTime)}; unwithdrawn tokens can be recovered by the locker after ${formatUtc(p.recoveryTime)}.`;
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
    : `Withdrawal failed: ${messageOf(err)}`;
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
