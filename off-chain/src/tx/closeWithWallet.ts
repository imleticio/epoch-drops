// Close a campaign with a CIP-30 wallet (spec/epoch-drop.md "Transactions /
// Close"): read the live campaign UTxO (the one holding the NFT), refuse
// before signing when the wallet is not the owner, the claim deadline has not
// passed or the campaign is gone, else build the Close offline (owner as
// required signer, validity from after the deadline, NFT burned), have the
// wallet sign it and submit it. Browser-safe: the chain is reached only
// through the injected fetchers and submitter.
import {
  deserializeAddress,
  type ISubmitter,
  type NetworkInput,
  type UTxO,
} from "@meshsdk/core";

import type { CampaignDatum } from "../core/datums.js";
import {
  type CampaignParams,
  campaignDatumOf,
  campaignScript,
  findCampaignUtxo,
  quantityOf,
} from "./campaign.js";
import type { ChainParams } from "./chain.js";
import { buildCloseTx } from "./close.js";
import type { CampaignWallet } from "./createWithWallet.js";
import {
  confirmedWalletUtxos,
  submitSigned,
  type WalletSyncOptions,
} from "./walletSync.js";

export type CloseErrorCode =
  | "not-found"
  | "not-owner"
  | "too-early"
  | "wrong-campaign";

/** A Close refused for a reason the user should read as is. */
export class CloseError extends Error {
  constructor(
    readonly code: CloseErrorCode,
    message: string,
    /** For "too-early": the claim deadline, POSIX ms; Close is valid after it. */
    readonly closableAfter?: number,
  ) {
    super(message);
    this.name = "CloseError";
  }
}

export interface CloseLookupInput {
  /** UTxOs at an address, e.g. `(a) => provider.fetchAddressUTxOs(a)`. */
  fetchAddressUtxos: (address: string) => Promise<UTxO[]>;
  /** The campaign validator parameters (platform, fee_bps, vesting_hash). */
  params: CampaignParams;
  network: NetworkInput;
  /** Campaign NFT asset name, hex. */
  nftName: string;
  /** Expected NFT policy id; rejected when `params` derive another one. */
  policyId?: string;
  /** The wallet address whose payment key is checked against the owner. */
  address: string;
}

export type CloseLookup =
  | { status: "not-found" }
  | {
      status: "found";
      /** Owner payment key hash, from the datum. */
      owner: string;
      /** Whether `address`'s payment key is the owner's. */
      isOwner: boolean;
      /** Reward tokens still locked: what a Close returns. */
      remaining: bigint;
      /** Lovelace locked in the campaign UTxO (also returned). */
      lovelace: bigint;
      rewardToken: CampaignDatum["rewardToken"];
      /** POSIX ms; Close is valid strictly after it. */
      claimDeadline: number;
      campaignAddress: string;
      policyId: string;
      /** The campaign UTxO, `txHash#index`. */
      utxoRef: string;
    };

export interface CloseWithWalletInput
  extends Omit<CloseLookupInput, "address"> {
  wallet: CampaignWallet;
  /** Protocol parameters and cost models, e.g. `() => fetchChainParams(provider, network)`. */
  fetchChainParams: () => Promise<ChainParams>;
  /** Chain time, POSIX ms (e.g. `() => chainTime(provider)`); `Date.now` by default. */
  chainTime?: () => Promise<number>;
  /** Where the unclaimed tokens and the ADA go; the wallet's change address by default. */
  recipient?: string;
  /** Submits in place of the wallet (e.g. the provider). */
  submitter?: ISubmitter;
  /** Indexer re-reads and timeout of the wallet UTxO check (walletSync.ts). */
  walletSync?: WalletSyncOptions;
}

export interface CloseWithWalletResult {
  txHash: string;
  /** Reward tokens returned to `recipient`. */
  returned: bigint;
  rewardToken: CampaignDatum["rewardToken"];
  /** Lovelace of the campaign UTxO, also sent to `recipient`. */
  lovelace: bigint;
  recipient: string;
  /** The burned NFT unit (the campaign id). */
  unit: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const utcText = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
};

const NOT_FOUND =
  "Campaign not found: no UTxO at the campaign address holds its NFT. It is already closed, or the campaign id is wrong.";

/** The payment key hash of `address`, or "" for a script address. */
const paymentKeyOf = (address: string) =>
  deserializeAddress(address).pubKeyHash ?? "";

async function readClose(
  input: CloseLookupInput,
): Promise<{ lookup: CloseLookup; utxos: UTxO[] }> {
  const { policyId, address } = campaignScript(input.params, input.network);
  if (input.policyId !== undefined && input.policyId !== policyId) {
    throw new CloseError(
      "wrong-campaign",
      `Campaign policy ${input.policyId} was not created with this platform's parameters (they give policy ${policyId}).`,
    );
  }
  const utxos = await input.fetchAddressUtxos(address);
  const unit = policyId + input.nftName;
  // After a Close the NFT is burned: no UTxO holds it any more.
  if (quantityOf(utxos, unit) === 0n) {
    return { lookup: { status: "not-found" }, utxos };
  }
  const utxo = findCampaignUtxo(utxos, policyId, input.nftName);
  const datum = campaignDatumOf(utxo);
  const reward = datum.rewardToken.policyId + datum.rewardToken.assetName;
  return {
    lookup: {
      status: "found",
      owner: datum.owner,
      isOwner: paymentKeyOf(input.address) === datum.owner,
      remaining: quantityOf([utxo], reward),
      lovelace: quantityOf([utxo], "lovelace"),
      rewardToken: datum.rewardToken,
      claimDeadline: datum.claimDeadline,
      campaignAddress: address,
      policyId,
      utxoRef: `${utxo.input.txHash}#${utxo.input.outputIndex}`,
    },
    utxos,
  };
}

/**
 * The campaign as its owner sees it before closing: owner check, remaining
 * tokens and the claim deadline. Throws a CloseError for a foreign policy.
 */
export async function lookupClose(
  input: CloseLookupInput,
): Promise<CloseLookup> {
  return (await readClose(input)).lookup;
}

/**
 * Build, sign and submit the owner's Close. Nothing is signed when the
 * campaign is not found (already closed), the wallet is not the owner, the
 * claim deadline has not passed, building fails, or the wallet offers no
 * UTxO confirmed on chain (WalletSyncError). A node rejection for spent
 * inputs is a WalletSyncError("stale-inputs").
 */
export async function closeWithWallet(
  input: CloseWithWalletInput,
): Promise<CloseWithWalletResult> {
  const { wallet } = input;
  const changeAddress = await wallet.getChangeAddress();
  const { lookup, utxos } = await readClose({
    ...input,
    address: changeAddress,
  });
  if (lookup.status === "not-found") {
    throw new CloseError("not-found", NOT_FOUND);
  }
  if (!lookup.isOwner) {
    throw new CloseError(
      "not-owner",
      `Only the campaign owner can close it: this wallet's key (${paymentKeyOf(changeAddress)}) is not the owner (${lookup.owner}).`,
    );
  }
  const now = await (input.chainTime ?? (async () => Date.now()))();
  if (!(now > lookup.claimDeadline)) {
    throw new CloseError(
      "too-early",
      `The claim deadline has not passed yet: this campaign can be closed after ${utcText(lookup.claimDeadline)}.`,
      lookup.claimDeadline,
    );
  }

  const [walletUtxos, chain] = await Promise.all([
    confirmedWalletUtxos({
      ...input.walletSync,
      wallet,
      fetchAddressUtxos: input.fetchAddressUtxos,
      changeAddress,
    }),
    input.fetchChainParams(),
  ]);
  const close = await buildCloseTx({
    campaignUtxos: utxos,
    nftName: input.nftName,
    walletUtxos,
    changeAddress,
    recipient: input.recipient,
    // Chain time is a past block's time, so this lower bound never starts
    // ahead of the node's slot, and it is after the deadline.
    validFrom: now,
    now,
    params: input.params,
    network: input.network,
    ...chain,
  });

  // Partial sign: the tx spends a script UTxO the wallet has no key for, and
  // a CIP-30 wallet refuses a full sign of it. Mesh's BrowserWallet merges
  // the wallet's witnesses into the tx, so the result is ready to submit.
  const signed = await wallet.signTx(close.built.tx, true);
  const txHash = await submitSigned(input.submitter ?? wallet, signed);
  return {
    txHash,
    returned: lookup.remaining,
    rewardToken: lookup.rewardToken,
    lovelace: lookup.lovelace,
    recipient: close.recipient,
    unit: close.unit,
  };
}
