// Create transaction (spec/epoch-drop.md "mint — Create { seed }" and
// "Transactions / Create"): spend the seed, mint the campaign NFT, lock `total`
// reward tokens with the initial datum, pay the fee to `platform`, and bound
// the validity before `claim_deadline`. A use case: it receives every input as
// data (wallet UTxOs, campaign, protocol parameters) and builds with a Mesh
// TxBuilder that has no provider, so it never reads the chain.
import {
  type BuiltTx,
  mint,
  type NetworkInput,
  output,
  type Protocol,
  spend,
  TxBuilder,
  type TxPart,
  type UTxO,
  validity,
} from "@meshsdk/core";

import {
  type CampaignDatum,
  campaignDatumCbor,
  campaignDatumToData,
  initialCampaignDatum,
  mintActionToData,
  type OutputRef,
} from "../core/datums.js";
import { bytesToHex, nftName } from "../core/encoding.js";
import type { MerkleCampaign } from "../core/merkle.js";
import {
  type CampaignParams,
  campaignFee,
  campaignScript,
} from "./campaign.js";

export interface CreateTxInput {
  /** The creator's UTxOs: the seed, the reward tokens, ADA for fees. */
  walletUtxos: readonly UTxO[];
  /** Where the change goes. */
  changeAddress: string;
  /** The one-shot seed, one of `walletUtxos`; the NFT name derives from it. */
  seed: OutputRef;
  /** The Merkle campaign built from the CSV (core/merkle.ts). */
  campaign: MerkleCampaign;
  /** Creator's payment key hash (signs Close). */
  owner: string;
  rewardToken: { policyId: string; assetName: string };
  /** POSIX ms. */
  vestingStart: number;
  vestingEnd: number;
  claimDeadline: number;
  /** POSIX ms upper validity bound; must be before `claimDeadline`. */
  validUntil: number;
  params: CampaignParams;
  /** Network (slot clock, address network id), e.g. "preprod" or customNetwork(...). */
  network: NetworkInput;
  protocolParams: Protocol;
  /** Cost models by Plutus language, V1 first. */
  costModels: number[][];
}

export interface CreateTxParts {
  parts: TxPart[];
  policyId: string;
  /** Campaign address. */
  address: string;
  /** NFT asset name, hex. */
  nftName: string;
  /** NFT unit: policy id ++ asset name. */
  unit: string;
  datum: CampaignDatum;
  datumCbor: string;
  /** Reward tokens paid to `platform`. */
  fee: bigint;
}

export interface CreateTxResult extends Omit<CreateTxParts, "parts"> {
  /** The balanced, unsigned transaction. */
  built: BuiltTx;
}

const ref = (r: OutputRef) => `${r.txHash}#${r.outputIndex}`;

function assertCampaign(campaign: MerkleCampaign): void {
  const sum = campaign.leaves.reduce((s, l) => s + l.amount, 0n);
  if (sum !== campaign.total) {
    throw new Error(
      `Campaign total ${campaign.total} is not the sum of its leaves (${sum})`,
    );
  }
  if (campaign.leaves.length !== campaign.total_leaves) {
    throw new Error(
      `Campaign total_leaves ${campaign.total_leaves} is not its leaf count (${campaign.leaves.length})`,
    );
  }
  if (campaign.total <= 0n) throw new Error("Campaign total must be > 0");
}

function quantityOf(utxos: readonly UTxO[], unit: string): bigint {
  let sum = 0n;
  for (const u of utxos) {
    for (const a of u.output.amount) {
      if (a.unit === unit) sum += BigInt(a.quantity);
    }
  }
  return sum;
}

/**
 * The Create parts and derived identifiers, after checking every input the
 * validator would reject (T1, T2, T3, T13, T14) and the wallet's funds.
 */
export function createTxParts(input: CreateTxInput): CreateTxParts {
  const { campaign, seed, rewardToken, params } = input;
  assertCampaign(campaign);

  const seedUtxo = input.walletUtxos.find(
    (u) =>
      u.input.txHash === seed.txHash &&
      u.input.outputIndex === seed.outputIndex,
  );
  if (seedUtxo === undefined) {
    throw new Error(`Seed ${ref(seed)} is not among the wallet UTxOs`);
  }

  if (!Number.isSafeInteger(input.validUntil)) {
    throw new Error(
      `validUntil must be a finite POSIX time, got ${input.validUntil}`,
    );
  }
  if (!(input.validUntil < input.claimDeadline)) {
    throw new Error(
      `validUntil (${input.validUntil}) must be before claim_deadline (${input.claimDeadline})`,
    );
  }

  // Throws on a bad owner, ADA reward token, root, leaf count or vesting dates.
  const datum = initialCampaignDatum({
    owner: input.owner,
    rewardToken,
    merkleRoot: campaign.root,
    totalLeaves: campaign.total_leaves,
    vestingStart: input.vestingStart,
    vestingEnd: input.vestingEnd,
    claimDeadline: input.claimDeadline,
  });

  const { script, policyId, address } = campaignScript(params, input.network);
  if (rewardToken.policyId === policyId) {
    throw new Error("reward_token must not be the campaign NFT policy");
  }

  const total = campaign.total;
  const fee = campaignFee(total, params.feeBps);
  const rewardUnit = rewardToken.policyId + rewardToken.assetName;
  const held = quantityOf(input.walletUtxos, rewardUnit);
  if (held < total + fee) {
    throw new Error(
      `Wallet holds ${held} of ${rewardUnit}, needs total + fee = ${total} + ${fee} = ${total + fee}`,
    );
  }

  const name = bytesToHex(nftName(seed.txHash, seed.outputIndex));
  const unit = policyId + name;

  const parts: TxPart[] = [
    spend.pubKey({ utxo: seedUtxo, label: "seed" }),
    mint.plutus({
      script,
      redeemer: { data: mintActionToData({ kind: "Create", seed }) },
      assets: { [name]: 1n },
    }),
    // No lovelace: the builder adds the minimum ADA. No scriptRef (T13).
    output({
      address,
      value: { [unit]: 1n, [rewardUnit]: total },
      datum: { type: "inline", data: campaignDatumToData(datum) },
      label: "campaign",
    }),
    output({
      address: params.platform,
      value: { [rewardUnit]: fee },
      label: "fee",
    }),
    validity({ until: input.validUntil }),
  ];

  return {
    parts,
    policyId,
    address,
    nftName: name,
    unit,
    datum,
    datumCbor: campaignDatumCbor(datum),
    fee,
  };
}

/**
 * Build the unsigned Create transaction offline. Mesh's local evaluator runs
 * the compiled `campaign` validator, so a transaction the validator rejects
 * fails here instead of on submit. Sign and submit the returned `built.tx`.
 */
export async function buildCreateTx(
  input: CreateTxInput,
): Promise<CreateTxResult> {
  const { parts, ...derived } = createTxParts(input);
  const builder = new TxBuilder({
    network: input.network,
    params: input.protocolParams,
    costModels: input.costModels,
  });
  const built = await builder.build(parts, {
    payer: { changeAddress: input.changeAddress, utxos: input.walletUtxos },
  });
  return { ...derived, built };
}
