// Claim transaction (spec/epoch-drop.md "spend — Claim" and "Transactions /
// Claim"): spend the campaign UTxO (the one holding the NFT) with the leaf's
// Merkle proof, continue it at the same full address with `amount` reward
// tokens less and bit `index` set, and lock `amount` in the beneficiary's
// linear vesting UTxO. No signature from the beneficiary: anyone may submit,
// and the submitter pays fees and minimum ADA. Like create.ts, a use case over
// data built with a provider-less Mesh TxBuilder.
import {
  type VestingDatum,
  vestingDatumToData,
} from "@contracts-library/meshjs";
import {
  type BuiltTx,
  type Data,
  minCoin,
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
  claimedDatum,
  type SpendAction,
  spendActionCbor,
  spendActionToData,
} from "../core/datums.js";
import {
  hexToBytes,
  leafHash,
  verifyProof,
  vestingDatumCbor,
  vestingDatumFor,
} from "../core/encoding.js";
import {
  type CampaignParams,
  campaignDatumOf,
  campaignScript,
  findCampaignUtxo,
  quantityOf,
  vestingAddress,
} from "./campaign.js";

/** One leaf of the campaign: a `ClaimProof` from core/merkle.ts fits. */
export interface ClaimLeaf {
  index: number;
  /** Beneficiary payment key hash, hex. */
  pkh: string;
  amount: bigint;
  /** Siblings from the leaf level up, hex. */
  proof: readonly string[];
}

export interface ClaimTxInput {
  /** UTxOs at the campaign address; only the one holding the NFT is used. */
  campaignUtxos: readonly UTxO[];
  /** Campaign NFT asset name, hex (the campaign id). */
  nftName: string;
  claim: ClaimLeaf;
  /** The submitter's UTxOs: fees and the vesting output's minimum ADA. */
  walletUtxos: readonly UTxO[];
  changeAddress: string;
  /** POSIX ms upper validity bound; must not be after `claim_deadline`. */
  validUntil: number;
  /** Current POSIX ms, to refuse a claim after the deadline; `Date.now()` by default. */
  now?: number;
  params: CampaignParams;
  network: NetworkInput;
  protocolParams: Protocol;
  /** Cost models by Plutus language, V1 first. */
  costModels: number[][];
}

export interface ClaimTxParts {
  parts: TxPart[];
  /** The spent campaign UTxO. */
  campaignUtxo: UTxO;
  datum: CampaignDatum;
  /** The continuation datum: `datum` with bit `index` set. */
  nextDatum: CampaignDatum;
  nextDatumCbor: string;
  vestingAddress: string;
  vestingDatum: VestingDatum;
  vestingDatumCbor: string;
  redeemerCbor: string;
}

export interface ClaimTxResult extends Omit<ClaimTxParts, "parts"> {
  /** The balanced, unsigned transaction. */
  built: BuiltTx;
}

/** The inline datum of a vesting output, with the library's own encoder. */
export function vestingOutputDatum(datum: VestingDatum): Data {
  return vestingDatumToData(datum);
}

/** `ceil(log2(totalLeaves))`, the length of every proof. */
function treeDepth(totalLeaves: number): number {
  let depth = 0;
  for (let n = totalLeaves; n > 1; n = Math.ceil(n / 2)) depth++;
  return depth;
}

function assertTime(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${what} must be a finite POSIX time, got ${value}`);
  }
}

/** The UTxO's value as a Mesh value, by unit. */
function utxoValue(utxo: UTxO): Record<string, bigint> & { lovelace: bigint } {
  const value: Record<string, bigint> & { lovelace: bigint } = {
    lovelace: 0n,
  };
  for (const a of utxo.output.amount) {
    value[a.unit] = (value[a.unit] ?? 0n) + BigInt(a.quantity);
  }
  return value;
}

/**
 * The Claim parts, after checking every rule the validator would reject the
 * claim for (T4, T5, T6, T9, T14).
 */
export function claimTxParts(input: ClaimTxInput): ClaimTxParts {
  const { claim, network } = input;
  const { script, policyId } = campaignScript(input.params, network);
  const campaignUtxo = findCampaignUtxo(
    input.campaignUtxos,
    policyId,
    input.nftName,
  );
  const datum = campaignDatumOf(campaignUtxo);

  const now = input.now ?? Date.now();
  assertTime(now, "now");
  if (now > datum.claimDeadline) {
    throw new Error(`The claim deadline (${datum.claimDeadline}) has passed`);
  }
  assertTime(input.validUntil, "validUntil");
  if (input.validUntil > datum.claimDeadline) {
    throw new Error(
      `validUntil (${input.validUntil}) must not be after claim_deadline (${datum.claimDeadline})`,
    );
  }

  // Throws on an index out of range or already claimed (T5).
  const nextDatum = claimedDatum(datum, claim.index);
  if (claim.amount <= 0n) {
    throw new Error(`Claim amount must be > 0, got ${claim.amount}`);
  }
  const depth = treeDepth(datum.totalLeaves);
  if (claim.proof.length !== depth) {
    throw new Error(
      `Merkle proof has ${claim.proof.length} siblings, the campaign tree needs ${depth}`,
    );
  }
  const reaches = verifyProof(
    leafHash(claim.index, claim.pkh, claim.amount),
    claim.index,
    claim.proof.map(hexToBytes),
    hexToBytes(datum.merkleRoot),
  );
  if (!reaches) {
    throw new Error(
      `Merkle proof of leaf ${claim.index} does not reach the campaign merkle_root`,
    );
  }

  const { policyId: rewardPolicy, assetName: rewardName } = datum.rewardToken;
  const rewardUnit = rewardPolicy + rewardName;
  const held = quantityOf([campaignUtxo], rewardUnit);
  if (held < claim.amount) {
    throw new Error(
      `The campaign holds ${held} of ${rewardUnit}, the claim needs ${claim.amount}`,
    );
  }

  // Same value minus `amount` of the reward token; same ADA (T11, T13).
  const continuationValue = utxoValue(campaignUtxo);
  continuationValue[rewardUnit] = held - claim.amount;
  if (continuationValue[rewardUnit] === 0n)
    delete continuationValue[rewardUnit];

  const vestingDatum = vestingDatumFor({
    beneficiaryPkh: claim.pkh,
    policyId: rewardPolicy,
    assetName: rewardName,
    amount: claim.amount,
    startTime: datum.vestingStart,
    endTime: datum.vestingEnd,
  });
  const vesting = vestingAddress(input.params.vestingHash, network);

  const redeemer: SpendAction = {
    kind: "Claim",
    index: claim.index,
    beneficiary: claim.pkh,
    amount: claim.amount,
    proof: [...claim.proof],
  };

  // The exact same full address (T15); no scriptRef (T13). ADA may only
  // grow: top it up to the minimum the output needs.
  const continuation = (lovelace: bigint) =>
    output({
      address: campaignUtxo.output.address,
      value: { ...continuationValue, lovelace },
      datum: { type: "inline", data: campaignDatumToData(nextDatum) },
      label: "continuation",
    });
  const minLovelace = minCoin(
    continuation(continuationValue.lovelace),
    input.protocolParams,
  );
  if (minLovelace > continuationValue.lovelace) {
    continuationValue.lovelace = minLovelace;
  }

  const parts: TxPart[] = [
    spend.plutus({
      utxo: campaignUtxo,
      script,
      redeemer: { data: spendActionToData(redeemer) },
      label: "campaign",
    }),
    continuation(continuationValue.lovelace),
    // No stake credential (T15), only ADA + amount (T13): the builder adds
    // the minimum ADA, paid by the submitter.
    output({
      address: vesting,
      value: { [rewardUnit]: claim.amount },
      datum: { type: "inline", data: vestingOutputDatum(vestingDatum) },
      label: "vesting",
    }),
    validity({ until: input.validUntil, label: "validity" }),
  ];

  return {
    parts,
    campaignUtxo,
    datum,
    nextDatum,
    nextDatumCbor: campaignDatumCbor(nextDatum),
    vestingAddress: vesting,
    vestingDatum,
    vestingDatumCbor: vestingDatumCbor(vestingDatum),
    redeemerCbor: spendActionCbor(redeemer),
  };
}

/**
 * Build the unsigned Claim transaction offline; Mesh's local evaluator runs
 * the compiled `campaign` validator, so a claim it rejects fails here. Sign
 * with the submitter's wallet and submit `built.tx`.
 */
export async function buildClaimTx(
  input: ClaimTxInput,
): Promise<ClaimTxResult> {
  const { parts, ...derived } = claimTxParts(input);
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
