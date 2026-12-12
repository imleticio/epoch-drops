// Create a campaign with a CIP-30 wallet (spec/epoch-drop.md "Transactions /
// Create"): read the wallet, pick the seed, build the Create offline, have the
// wallet sign it and submit it. Browser-safe: no node modules; the chain is
// reached only through the injected `fetchChainParams` and submitter.
import {
  deserializeAddress,
  type ISubmitter,
  type NetworkInput,
  type UTxO,
} from "@meshsdk/core";

import type { OutputRef } from "../core/datums.js";
import type { MerkleCampaign } from "../core/merkle.js";
import { CAMPAIGN_FEE_BPS, VESTING_SCRIPT_HASH } from "./campaign.js";
import type { ChainParams } from "./chain.js";
import { buildCreateTx } from "./create.js";
import {
  confirmedWalletUtxos,
  submitSigned,
  type WalletSyncOptions,
} from "./walletSync.js";

/** The part of a CIP-30 wallet (e.g. MeshJS BrowserWallet) Create needs. */
export interface CampaignWallet {
  getUtxos(): Promise<UTxO[]>;
  getChangeAddress(): Promise<string>;
  /** CIP-30 used addresses, bech32; read to confirm the UTxOs on chain. */
  getUsedAddresses?(): Promise<string[]>;
  /** Returns the signed transaction (MeshJS BrowserWallet's default). */
  signTx(unsignedTx: string, partialSign?: boolean): Promise<string>;
  submitTx(tx: string): Promise<string>;
}

export interface CreateWithWalletInput {
  wallet: CampaignWallet;
  /** Protocol parameters and cost models, e.g. `() => fetchChainParams(provider, network)`. */
  fetchChainParams: () => Promise<ChainParams>;
  /**
   * UTxOs at an address, e.g. `(a) => provider.fetchAddressUTxOs(a)`: when
   * given, only the wallet UTxOs confirmed on chain are spent.
   */
  fetchAddressUtxos?: (address: string) => Promise<UTxO[]>;
  /** Submits in place of the wallet (e.g. the provider). */
  submitter?: ISubmitter;
  /** Indexer re-reads and timeout of the wallet UTxO check (walletSync.ts). */
  walletSync?: WalletSyncOptions;
  campaign: MerkleCampaign;
  rewardToken: { policyId: string; assetName: string };
  /** POSIX ms. */
  vestingStart: number;
  vestingEnd: number;
  claimDeadline: number;
  /** Bech32 address that receives the 0.5% fee (`platform` parameter). */
  platform: string;
  network: NetworkInput;
  /** Clock, POSIX ms; `Date.now` by default. */
  now?: () => number;
}

export interface CreateWithWalletResult {
  txHash: string;
  policyId: string;
  campaignAddress: string;
  /** Campaign NFT asset name, hex: the campaign id with `policyId`. */
  nftName: string;
  /** NFT unit: policy id ++ asset name. */
  unit: string;
  /** Reward tokens paid to the platform. */
  fee: bigint;
  /** POSIX ms upper validity bound of the submitted Create. */
  validUntil: number;
}

/**
 * How long a Create stays valid after it is built. Short: a Plutus
 * transaction's upper bound must stay within the ledger's slot horizon.
 */
export const CREATE_VALIDITY_MS = 15 * 60_000;

const isAdaOnly = (u: UTxO) =>
  u.output.amount.every((a) => a.unit === "lovelace");

/** The seed to spend: an ADA-only UTxO when there is one, else the first. */
export function pickSeed(utxos: readonly UTxO[]): OutputRef {
  const seed = utxos.find(isAdaOnly) ?? utxos[0];
  if (seed === undefined) throw new Error("The wallet has no UTxOs to spend");
  return { txHash: seed.input.txHash, outputIndex: seed.input.outputIndex };
}

/**
 * Build, sign and submit the Create of `campaign`. Nothing is signed or
 * submitted when building fails (bad terms, missing funds, a script error)
 * or the wallet offers no UTxO confirmed on chain (WalletSyncError).
 * A node rejection for spent inputs is a WalletSyncError("stale-inputs").
 */
export async function createCampaignWithWallet(
  input: CreateWithWalletInput,
): Promise<CreateWithWalletResult> {
  const { wallet } = input;
  const changeAddress = await wallet.getChangeAddress();
  const owner = deserializeAddress(changeAddress).pubKeyHash;
  if (!owner) {
    throw new Error("The wallet's change address has no payment key hash");
  }
  const now = (input.now ?? Date.now)();
  const validUntil = Math.min(
    input.claimDeadline - 1,
    now + CREATE_VALIDITY_MS,
  );

  const [walletUtxos, chain] = await Promise.all([
    confirmedWalletUtxos({
      ...input.walletSync,
      wallet,
      fetchAddressUtxos: input.fetchAddressUtxos,
      changeAddress,
    }),
    input.fetchChainParams(),
  ]);
  const create = await buildCreateTx({
    walletUtxos,
    changeAddress,
    seed: pickSeed(walletUtxos),
    campaign: input.campaign,
    owner,
    rewardToken: input.rewardToken,
    vestingStart: input.vestingStart,
    vestingEnd: input.vestingEnd,
    claimDeadline: input.claimDeadline,
    validUntil,
    params: {
      platform: input.platform,
      feeBps: CAMPAIGN_FEE_BPS,
      vestingHash: VESTING_SCRIPT_HASH,
    },
    network: input.network,
    ...chain,
  });

  const signed = await wallet.signTx(create.built.tx, false);
  const txHash = await submitSigned(input.submitter ?? wallet, signed);
  return {
    txHash,
    policyId: create.policyId,
    campaignAddress: create.address,
    nftName: create.nftName,
    unit: create.unit,
    fee: create.fee,
    validUntil,
  };
}
