// Claim an allocation with a CIP-30 wallet (spec/epoch-drop.md "Transactions
// / Claim", issue #13): find the claimer's leaf in the campaign JSON, read the
// live campaign UTxO (the one holding the NFT), build the Claim offline, have
// the wallet sign it and submit it. When the campaign UTxO was spent by
// another claim meanwhile (contention), re-read it and retry, up to
// CLAIM_MAX_RETRIES times. Browser-safe: the chain is reached only through the
// injected fetchers and submitter.
import type { ISubmitter, NetworkInput, UTxO } from "@meshsdk/core";

import type { CampaignDatum } from "../core/datums.js";
import { hexToBytes, testBit } from "../core/encoding.js";
import type { ClaimProof, MerkleCampaign } from "../core/merkle.js";
import {
  type CampaignParams,
  campaignDatumOf,
  campaignScript,
  findCampaignUtxo,
} from "./campaign.js";
import type { ChainParams } from "./chain.js";
import { buildClaimTx } from "./claim.js";
import type { CampaignWallet } from "./createWithWallet.js";
import {
  confirmedWalletUtxos,
  errorText,
  isStaleInputsError,
  spentInputRefs,
  staleInputsError,
  type WalletSyncOptions,
} from "./walletSync.js";

/** Retries after a contended submission (spec: "retry up to 3 times"). */
export const CLAIM_MAX_RETRIES = 3;
/** Default wait before re-reading the campaign UTxO: about one preprod block. */
export const CLAIM_RETRY_DELAY_MS = 20_000;
/** How long a Claim stays valid after it is built (capped by the deadline). */
export const CLAIM_VALIDITY_MS = 15 * 60_000;

export type ClaimErrorCode =
  | "not-listed"
  | "already-claimed"
  | "deadline-passed"
  | "wrong-campaign"
  | "contention";

/** A claim refused for a reason the user should read as is. */
export class ClaimError extends Error {
  constructor(
    readonly code: ClaimErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ClaimError";
  }
}

export interface ClaimLookupInput {
  /** UTxOs at an address, e.g. `(a) => provider.fetchAddressUTxOs(a)`. */
  fetchAddressUtxos: (address: string) => Promise<UTxO[]>;
  /** The campaign validator parameters (platform, fee_bps, vesting_hash). */
  params: CampaignParams;
  network: NetworkInput;
  /** Campaign NFT asset name, hex. */
  nftName: string;
  /** Expected NFT policy id; rejected when `params` derive another one. */
  policyId?: string;
  /** The campaign proofs file, parsed (`parseCampaignJson`). */
  campaign: MerkleCampaign;
  /** The beneficiary address: its payment key hash selects the leaf. */
  claimer: string;
}

export type ClaimLookup =
  | { status: "not-listed" }
  | {
      status: "eligible" | "claimed";
      leaf: ClaimProof;
      /** POSIX ms, from the on-chain datum. */
      vestingStart: number;
      vestingEnd: number;
      claimDeadline: number;
      rewardToken: CampaignDatum["rewardToken"];
      campaignAddress: string;
      policyId: string;
    };

export interface ClaimRetry {
  /** 1-based retry number. */
  retry: number;
  maxRetries: number;
}

export interface ClaimWithWalletInput extends ClaimLookupInput {
  wallet: CampaignWallet;
  /** Protocol parameters and cost models, e.g. `() => fetchChainParams(provider, network)`. */
  fetchChainParams: () => Promise<ChainParams>;
  /** Chain time, POSIX ms (e.g. `() => chainTime(provider)`); `Date.now` by default. */
  chainTime?: () => Promise<number>;
  /** Submits in place of the wallet (e.g. the provider). */
  submitter?: ISubmitter;
  /** Indexer re-reads and timeout of the wallet UTxO check (walletSync.ts). */
  walletSync?: WalletSyncOptions;
  /** Called before each retry, to show progress. */
  onRetry?: (retry: ClaimRetry) => void;
  /** Wait before each re-read; CLAIM_RETRY_DELAY_MS by default. */
  retryDelayMs?: number;
}

export interface ClaimWithWalletResult {
  txHash: string;
  index: number;
  amount: bigint;
  vestingAddress: string;
  /** The vesting UTxO is `txHash#vestingOutputIndex`. */
  vestingOutputIndex: number;
  vestingStart: number;
  vestingEnd: number;
  rewardToken: CampaignDatum["rewardToken"];
  /** How many retries contention took. */
  retries: number;
}

/**
 * Whether a submission failed because an input (the campaign UTxO) is
 * already spent: the ledger's BadInputsUTxO, Ogmios' unknown output
 * reference, or a provider's "inputs are spent".
 */
export function isContentionError(err: unknown): boolean {
  return /BadInputsUTxO|UnknownOutputReference|unknown utxo references?|already been spent|already spent|inputs? (are|is) spent/i.test(
    errorText(err),
  );
}

/**
 * Why a Claim submission failed: the campaign UTxO was spent meanwhile
 * (contention: retry on a fresh read), the wallet offered spent inputs
 * (stale: retrying cannot help), or something else. A rejection that names
 * its spent inputs is contention only when they include `campaignRef`.
 */
export function claimSubmitFailure(
  err: unknown,
  campaignRef: string,
): "contention" | "stale-inputs" | "other" {
  const contention = isContentionError(err);
  if (!contention && !isStaleInputsError(err)) return "other";
  const refs = spentInputRefs(err);
  if (refs.length > 0) {
    return refs.includes(campaignRef) ? "contention" : "stale-inputs";
  }
  return contention ? "contention" : "stale-inputs";
}

/**
 * The claimer's leaf and its on-chain status. Reads the chain only when the
 * claimer is listed; throws a ClaimError when the campaign does not match.
 */
export async function lookupClaim(
  input: ClaimLookupInput,
): Promise<ClaimLookup> {
  return (await readClaim(input)).lookup;
}

/** The lookup and the campaign address UTxOs it was read from. */
async function readClaim(
  input: ClaimLookupInput,
): Promise<{ lookup: ClaimLookup; utxos: UTxO[] }> {
  const { policyId, address } = campaignScript(input.params, input.network);
  if (input.policyId !== undefined && input.policyId !== policyId) {
    throw new ClaimError(
      "wrong-campaign",
      `Campaign policy ${input.policyId} was not created with this platform's parameters (they give policy ${policyId}).`,
    );
  }
  const leaf = input.campaign.proofForAddress(input.claimer);
  if (leaf === undefined)
    return { lookup: { status: "not-listed" }, utxos: [] };

  const utxos = await input.fetchAddressUtxos(address);
  const utxo = findCampaignUtxo(utxos, policyId, input.nftName);
  const datum = campaignDatumOf(utxo);
  if (datum.merkleRoot !== input.campaign.root) {
    throw new ClaimError(
      "wrong-campaign",
      "The campaign JSON does not match the on-chain campaign (different Merkle root).",
    );
  }
  const claimed =
    leaf.index < datum.totalLeaves &&
    testBit(hexToBytes(datum.claimed), leaf.index);
  return {
    lookup: {
      status: claimed ? "claimed" : "eligible",
      leaf,
      vestingStart: datum.vestingStart,
      vestingEnd: datum.vestingEnd,
      claimDeadline: datum.claimDeadline,
      rewardToken: datum.rewardToken,
      campaignAddress: address,
      policyId,
    },
    utxos,
  };
}

const sleep = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

/** Read the campaign, refusing a claim that cannot succeed, before signing. */
async function eligibleLeaf(input: ClaimWithWalletInput) {
  const { lookup, utxos } = await readClaim(input);
  if (lookup.status === "not-listed") {
    throw new ClaimError("not-listed", "This wallet is not in the campaign.");
  }
  if (lookup.status === "claimed") {
    throw new ClaimError(
      "already-claimed",
      "Already claimed: this wallet's allocation in the campaign has been claimed.",
    );
  }
  return { lookup, campaignUtxos: utxos };
}

/**
 * Build, sign and submit the claimer's Claim. Nothing is signed when the
 * claimer is not listed, has already claimed, building fails, or the wallet
 * offers no UTxO confirmed on chain (WalletSyncError). A contended
 * submission is retried on a freshly read campaign UTxO (signed again); a
 * rejection for the wallet's own spent inputs is not retried: it is a
 * WalletSyncError("stale-inputs").
 */
export async function claimWithWallet(
  input: ClaimWithWalletInput,
): Promise<ClaimWithWalletResult> {
  const { wallet } = input;
  const delay = input.retryDelayMs ?? CLAIM_RETRY_DELAY_MS;
  for (let retry = 0; ; retry++) {
    const { lookup, campaignUtxos } = await eligibleLeaf(input);
    const now = await (input.chainTime ?? (async () => Date.now()))();
    if (now > lookup.claimDeadline) {
      throw new ClaimError(
        "deadline-passed",
        "The claim deadline of this campaign has passed.",
      );
    }
    const changeAddress = await wallet.getChangeAddress();
    const [walletUtxos, chain] = await Promise.all([
      confirmedWalletUtxos({
        ...input.walletSync,
        wallet,
        fetchAddressUtxos: input.fetchAddressUtxos,
        changeAddress,
      }),
      input.fetchChainParams(),
    ]);
    const campaignUtxo = findCampaignUtxo(
      campaignUtxos,
      lookup.policyId,
      input.nftName,
    );
    const campaignRef = `${campaignUtxo.input.txHash}#${campaignUtxo.input.outputIndex}`;
    const claim = await buildClaimTx({
      campaignUtxos,
      nftName: input.nftName,
      claim: lookup.leaf,
      walletUtxos,
      changeAddress,
      validUntil: Math.min(lookup.claimDeadline, now + CLAIM_VALIDITY_MS),
      now,
      params: input.params,
      network: input.network,
      ...chain,
    });

    // Partial sign: the tx spends a script UTxO the wallet has no key for, and
    // a CIP-30 wallet refuses a full sign of it. Mesh's BrowserWallet merges
    // the wallet's witnesses into the tx, so the result is ready to submit.
    const signed = await wallet.signTx(claim.built.tx, true);
    let txHash: string;
    try {
      txHash = await (input.submitter ?? wallet).submitTx(signed);
    } catch (err) {
      const failure = claimSubmitFailure(err, campaignRef);
      if (failure === "stale-inputs") throw staleInputsError(err);
      if (failure === "other") throw err;
      if (retry >= CLAIM_MAX_RETRIES) {
        throw new ClaimError(
          "contention",
          `The campaign is busy: other claims kept spending its UTxO, and ${CLAIM_MAX_RETRIES} retries failed. Try again in a minute.`,
        );
      }
      input.onRetry?.({ retry: retry + 1, maxRetries: CLAIM_MAX_RETRIES });
      await sleep(delay);
      continue;
    }

    const vesting = claim.built.outputs.find((o) => o.label === "vesting");
    if (vesting === undefined)
      throw new Error("The Claim has no vesting output");
    return {
      txHash,
      index: lookup.leaf.index,
      amount: lookup.leaf.amount,
      vestingAddress: claim.vestingAddress,
      vestingOutputIndex: vesting.outputIndex,
      vestingStart: lookup.vestingStart,
      vestingEnd: lookup.vestingEnd,
      rewardToken: lookup.rewardToken,
      retries: retry,
    };
  }
}
