// Close transaction (spec/epoch-drop.md "spend — Close", "mint — Burn" and
// "Transactions / Close"): after `claim_deadline` the owner spends the
// campaign UTxO, burns its NFT and takes the unclaimed tokens and the ADA
// wherever they choose. Like create.ts, a use case over data built with a
// provider-less Mesh TxBuilder.
import {
  type BuiltTx,
  guard,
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
  mintActionToData,
  spendActionToData,
} from "../core/datums.js";
import {
  type CampaignParams,
  campaignDatumOf,
  campaignScript,
  findCampaignUtxo,
} from "./campaign.js";

export interface CloseTxInput {
  /** UTxOs at the campaign address; only the one holding the NFT is used. */
  campaignUtxos: readonly UTxO[];
  /** Campaign NFT asset name, hex (the campaign id). */
  nftName: string;
  /** The owner's UTxOs, for fees and collateral. */
  walletUtxos: readonly UTxO[];
  changeAddress: string;
  /** Where the unclaimed tokens and the campaign ADA go; the change address by default. */
  recipient?: string;
  /** POSIX ms lower validity bound; must be after `claim_deadline`. */
  validFrom: number;
  /** Current POSIX ms, to refuse a Close before the deadline; `Date.now()` by default. */
  now?: number;
  params: CampaignParams;
  network: NetworkInput;
  protocolParams: Protocol;
  /** Cost models by Plutus language, V1 first. */
  costModels: number[][];
}

export interface CloseTxParts {
  parts: TxPart[];
  campaignUtxo: UTxO;
  datum: CampaignDatum;
  /** The burned NFT unit. */
  unit: string;
  recipient: string;
}

export interface CloseTxResult extends Omit<CloseTxParts, "parts"> {
  /** The balanced transaction, to be signed by the owner. */
  built: BuiltTx;
}

/**
 * The Close parts, after checking the time rules the validator enforces
 * (T10, T14). The owner's signature is a required signer (T10).
 */
export function closeTxParts(input: CloseTxInput): CloseTxParts {
  const { script, policyId } = campaignScript(input.params, input.network);
  const campaignUtxo = findCampaignUtxo(
    input.campaignUtxos,
    policyId,
    input.nftName,
  );
  const datum = campaignDatumOf(campaignUtxo);
  const deadline = datum.claimDeadline;

  if (!Number.isSafeInteger(input.validFrom)) {
    throw new Error(
      `validFrom must be a finite POSIX time, got ${input.validFrom}`,
    );
  }
  if (!(input.validFrom > deadline)) {
    throw new Error(
      `validFrom (${input.validFrom}) must be after claim_deadline (${deadline})`,
    );
  }
  const now = input.now ?? Date.now();
  if (!(now > deadline)) {
    throw new Error(`The campaign is open until claim_deadline (${deadline})`);
  }

  const unit = policyId + input.nftName;
  const recovered: Record<string, bigint> = {};
  for (const a of campaignUtxo.output.amount) {
    if (a.unit === unit) continue;
    recovered[a.unit] = (recovered[a.unit] ?? 0n) + BigInt(a.quantity);
  }
  const recipient = input.recipient ?? input.changeAddress;

  const parts: TxPart[] = [
    spend.plutus({
      utxo: campaignUtxo,
      script,
      redeemer: { data: spendActionToData({ kind: "Close" }) },
      label: "campaign",
    }),
    mint.plutus({
      script,
      redeemer: { data: mintActionToData({ kind: "Burn" }) },
      assets: { [input.nftName]: -1n },
      label: "burn",
    }),
    guard.pubKey({ keyHash: datum.owner, label: "owner" }),
    output({ address: recipient, value: recovered, label: "recovered" }),
    validity({ from: input.validFrom, label: "validity" }),
  ];

  return { parts, campaignUtxo, datum, unit, recipient };
}

/**
 * Build the unsigned Close transaction offline; Mesh's local evaluator runs
 * the compiled `campaign` validator (spend and mint). The owner signs it.
 */
export async function buildCloseTx(
  input: CloseTxInput,
): Promise<CloseTxResult> {
  const { parts, ...derived } = closeTxParts(input);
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
