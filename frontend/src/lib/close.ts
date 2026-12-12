// The "Close" screen, kept free of React so it is unit-tested: the campaign id
// input, what the owner sees before closing (remaining tokens, deadline
// countdown, owner check) and every message. The Close itself (checks, build,
// sign, submit) is the off-chain `closeWithWallet` use case.
import {
  CloseError,
  type CloseLookup,
  type ParsedCampaign,
} from "epoch-drops-off-chain";

import {
  formatUtc,
  type ResolvedCampaignId,
  resolveCampaignId,
} from "./claim.js";
import { assetLabel, type PlatformAddress } from "./create.js";
import { epochDurationText } from "./epoch.js";

/** Shown in demo mode, where Close is not simulated. */
export const CLOSE_DEMO_TEXT =
  "Close is not simulated in demo mode: open the app without ?demo to close a campaign on preprod.";

const EMPTY_ID = "Enter the campaign id (the campaign NFT unit).";

/**
 * The campaign to close: the id of a loaded version 2 campaign JSON, else the
 * id the owner typed.
 */
export function resolveCloseCampaignId(
  campaign: ParsedCampaign | null,
  text: string,
  network: string,
): ResolvedCampaignId {
  const id = resolveCampaignId(campaign, text, network);
  return !id.ok && id.error === EMPTY_ID
    ? {
        ok: false,
        error:
          "Load the campaign JSON (saved after Create) or enter the campaign id.",
      }
    : id;
}

export interface CloseReadiness {
  demo: boolean;
  wallet: boolean;
  provider: boolean;
  platform: PlatformAddress;
  campaignId: ResolvedCampaignId;
}

/** The first thing missing before the campaign can be looked up, or null. */
export function closeBlocker(r: CloseReadiness): string | null {
  if (r.demo) return CLOSE_DEMO_TEXT;
  if (!r.campaignId.ok) return r.campaignId.error;
  if (!r.wallet) return "Connect the owner's preprod wallet first.";
  if (!r.provider) {
    return "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to read the chain and submit.";
  }
  if (!r.platform.ok) return r.platform.error;
  return null;
}

/** The claim deadline status at `now`: a countdown before, closable after. */
export function deadlineText(deadline: number, now: number): string {
  return now > deadline
    ? `The claim deadline passed on ${formatUtc(deadline)}: the campaign can be closed.`
    : `Claims stay open for ${epochDurationText(deadline - now)} more: the campaign can be closed after ${formatUtc(deadline)}.`;
}

/** Lovelace as ADA, without trailing zeros: 3_500_000n -> "3.5". */
export function formatAda(lovelace: bigint): string {
  const whole = (lovelace / 1_000_000n).toLocaleString("en-US");
  const frac = (lovelace % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return frac === "" ? whole : `${whole}.${frac}`;
}

type Found = Extract<CloseLookup, { status: "found" }>;

/** What a Close returns to the owner. */
export function remainingText(lookup: Found): string {
  return `${lookup.remaining.toLocaleString("en-US")} ${assetLabel(lookup.rewardToken.assetName)} tokens and ${formatAda(lookup.lovelace)} ADA go back to the owner.`;
}

/** Whether this wallet can close the campaign now, and what to tell it. */
export function closeState(
  lookup: CloseLookup,
  now: number,
): { canClose: boolean; message: string } {
  if (lookup.status === "not-found") {
    return {
      canClose: false,
      message:
        "Campaign not found: no UTxO at the campaign address holds its NFT. It is already closed, or the campaign id is wrong.",
    };
  }
  if (!lookup.isOwner) {
    return {
      canClose: false,
      message:
        "This wallet is not the campaign owner: only the wallet that created the campaign can close it.",
    };
  }
  return {
    canClose: now > lookup.claimDeadline,
    message: deadlineText(lookup.claimDeadline, now),
  };
}

const messageOf = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
};

/** A failed Close as shown to the user. */
export function closeErrorText(err: unknown): string {
  return err instanceof CloseError
    ? err.message
    : `Close failed: ${messageOf(err)}`;
}
