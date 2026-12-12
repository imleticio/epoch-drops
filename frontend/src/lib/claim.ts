// The "Claim" screen, kept free of React so it is unit-tested: the campaign
// id and proofs-file inputs, claim links, and every message shown to the
// claimer. The claim itself (lookup, contention retries) is the off-chain
// `claimWithWallet` use case.
//
// Campaign identity: the version 2 proofs JSON (downloaded after Create)
// carries the campaign id (NFT policy id and name); a version 1 file carries
// the Merkle tree only, so the claimer enters the campaign id (the NFT unit
// Create shows). Either way the campaign address is derived from the
// PLATFORM_ADDRESS env value and checked against the id's policy.
import {
  ClaimError,
  type ClaimLookup,
  type ClaimRetry,
  type ParsedCampaign,
  parseCampaignJson,
} from "epoch-drops-off-chain";

import { assetLabel, type PlatformAddress } from "./create.js";
import type { ReadResult } from "./files.js";
import { failureText } from "./txError.js";

export type CampaignIdResult =
  | { ok: true; policyId: string; nftName: string }
  | { ok: false; error: string };

/** The campaign id: the NFT unit, policy id (28 bytes) ++ asset name (32 bytes). */
export function parseCampaignId(text: string): CampaignIdResult {
  const id = text.trim().toLowerCase();
  if (id === "") {
    return {
      ok: false,
      error: "Enter the campaign id (the campaign NFT unit).",
    };
  }
  const m = /^([0-9a-f]{56})\.?([0-9a-f]{64})$/.exec(id);
  return m
    ? { ok: true, policyId: m[1], nftName: m[2] }
    : {
        ok: false,
        error:
          "The campaign id must be the campaign NFT unit: 120 hex characters (56 of policy id, 64 of asset name).",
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

export type ResolvedCampaignId =
  | { ok: true; policyId: string; nftName: string; fromFile: boolean }
  | { ok: false; error: string };

/**
 * The campaign id to claim from: the loaded file's id when it is a version 2
 * file (for `network`), else the id the claimer typed.
 */
export function resolveCampaignId(
  campaign: ParsedCampaign | null,
  text: string,
  network: string,
): ResolvedCampaignId {
  const id = campaign?.id;
  if (id === undefined) {
    const typed = parseCampaignId(text);
    return typed.ok ? { ...typed, fromFile: false } : typed;
  }
  if (id.network !== network) {
    return {
      ok: false,
      error: `This campaign JSON is for ${id.network}, but this app runs on ${network}.`,
    };
  }
  return {
    ok: true,
    policyId: id.policyId,
    nftName: id.nftName,
    fromFile: true,
  };
}

/** Why the campaign id's policy is not this platform's (`derived`), or null. */
export function campaignPolicyProblem(
  policyId: string,
  derived: string,
): string | null {
  return policyId === derived
    ? null
    : `This campaign (policy ${policyId}) was not created with this platform: PLATFORM_ADDRESS gives policy ${derived}. Check the campaign id and PLATFORM_ADDRESS in .env.`;
}

export type CampaignJsonResult =
  | { ok: true; campaign: ParsedCampaign }
  | { ok: false; error: string };

/** The campaign rebuilt from its proofs file, or why the file is unusable. */
export function loadCampaignJson(text: string): CampaignJsonResult {
  try {
    return { ok: true, campaign: parseCampaignJson(text) };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof SyntaxError
          ? `This is not a campaign JSON file: ${err.message}`
          : `This is not a valid campaign JSON file: ${messageOf(err)}`,
    };
  }
}

export type UrlResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

/** An http(s) URL of the proofs file. */
export function parseJsonUrl(text: string): UrlResult {
  const raw = text.trim();
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return { ok: true, url: raw };
    }
  } catch {
    // fall through
  }
  return {
    ok: false,
    error: "Enter an http(s) URL of the campaign JSON file.",
  };
}

/** Downloads the proofs file at `url`, turning failures into a message. */
export async function fetchCampaignJson(
  url: string,
  fetchFn: (url: string) => Promise<Response> = (u) => fetch(u),
): Promise<ReadResult> {
  try {
    const response = await fetchFn(url);
    if (!response.ok) {
      return {
        ok: false,
        error: `Could not download ${url}: HTTP ${response.status}`,
      };
    }
    return { ok: true, text: await response.text() };
  } catch (err) {
    return {
      ok: false,
      error: `Could not download ${url}: ${messageOf(err)} (the server must allow cross-origin requests)`,
    };
  }
}

/** A claim link's `?campaign=<NFT unit>&json=<proofs URL>`. */
export function claimLinkParams(search: string): {
  campaignId: string;
  jsonUrl: string;
} {
  const params = new URLSearchParams(search);
  return {
    campaignId: params.get("campaign") ?? "",
    jsonUrl: params.get("json") ?? "",
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** POSIX ms as "YYYY-MM-DD HH:MM UTC". */
export function formatUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

const fmt = (n: bigint) => n.toLocaleString("en-US");

/** What the claimer is entitled to, or why not. */
export function eligibilityText(lookup: ClaimLookup): string {
  if (lookup.status === "not-listed") {
    return "This wallet is not in the campaign.";
  }
  const tokens = `${fmt(lookup.leaf.amount)} ${assetLabel(lookup.rewardToken.assetName)} tokens`;
  return lookup.status === "claimed"
    ? `Already claimed: this wallet's ${tokens} were claimed before.`
    : `You are eligible for ${tokens}, vesting from ${formatUtc(lookup.vestingStart)} to ${formatUtc(lookup.vestingEnd)}.`;
}

/** Progress shown while a contended claim is retried. */
export function retryText({ retry, maxRetries }: ClaimRetry): string {
  return `Retrying… (${retry} of ${maxRetries}): another claim spent the campaign UTxO first. Sign again when your wallet asks.`;
}

/** A failed claim as shown to the user. */
export function claimErrorText(err: unknown): string {
  return err instanceof ClaimError ? err.message : failureText(err, "Claim");
}

/** The vesting UTxO reference, `txHash#index`. */
export function vestingUtxoText(txHash: string, outputIndex: number): string {
  return `${txHash}#${outputIndex}`;
}

export interface ClaimReadiness {
  wallet: boolean;
  provider: boolean;
  platform: PlatformAddress;
  campaignId: CampaignIdResult;
  campaign: boolean;
}

/** The first thing missing before the claim can be looked up, or null. */
export function claimBlocker(r: ClaimReadiness): string | null {
  if (!r.campaign) return "Load the campaign JSON file first.";
  if (!r.campaignId.ok) return r.campaignId.error;
  if (!r.wallet) return "Connect a preprod wallet first.";
  if (!r.provider) {
    return "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to read the chain and submit.";
  }
  if (!r.platform.ok) return r.platform.error;
  return null;
}
