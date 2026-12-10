import { readFileSync } from "node:fs";
import {
  cst,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  output,
  pubKeyAddress,
  serializeAddressObj,
  TxBuilder,
  type TxPart,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { campaignCompiledCode, hasCampaignValidator } from "../blueprint.js";
import {
  campaignDatumCbor,
  initialCampaignDatum,
  mintActionCbor,
} from "../core/datums.js";
import { bytesToHex, nftName } from "../core/encoding.js";
import { buildCampaign, type MerkleCampaign } from "../core/merkle.js";
import {
  CAMPAIGN_FEE_BPS,
  type CampaignParams,
  campaignFee,
  campaignScript,
  VESTING_SCRIPT_HASH,
} from "./campaign.js";
import { buildCreateTx, type CreateTxInput, createTxParts } from "./create.js";

// Offline: every UTxO is fabricated, protocol parameters and cost models are
// Mesh's defaults, and the builder has no provider, so the build never touches
// a network. Mesh's local evaluator still runs the real compiled `campaign`
// validator from the bundled blueprint on the Create transaction.

const vectors = JSON.parse(
  readFileSync(new URL("../../../spec/test-vectors.json", import.meta.url), {
    encoding: "utf-8",
  }),
);
const V = vectors.campaign;

const bundled = hasCampaignValidator();
const NETWORK = "preprod" as const;

const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);

const OWNER = V.datum.owner as string;
const WALLET = addr(OWNER);
const PLATFORM = addr("b0".repeat(28));
const REWARD = { policyId: V.datum.policy as string, assetName: "45504f4348" };
const REWARD_UNIT = REWARD.policyId + REWARD.assetName;

// The vector seed: Create { seed } must serialise to the golden CBOR.
const SEED = {
  txHash: V.mint_action.create.tx_id as string,
  outputIndex: V.mint_action.create.output_index as number,
};

const PARAMS: CampaignParams = {
  platform: PLATFORM,
  feeBps: CAMPAIGN_FEE_BPS,
  vestingHash: VESTING_SCRIPT_HASH,
};

// Five beneficiaries; 3 + 1000 + 1 + 1 + 1 = 1006 so the 2% fee (20.12)
// needs rounding up to 21.
function campaignOf(amounts: bigint[]): MerkleCampaign {
  return buildCampaign(
    amounts.map((amount, i) => {
      const pkh = (0xa0 + i).toString(16).repeat(28);
      return { address: addr(pkh), pkh, amount };
    }),
  );
}
const CAMPAIGN = campaignOf([3n, 1000n, 1n, 1n, 1n]);

function utxo(
  txHash: string,
  outputIndex: number,
  amount: { unit: string; quantity: string }[],
): UTxO {
  return {
    input: { txHash, outputIndex },
    output: { address: WALLET, amount },
  };
}

const WALLET_UTXOS: UTxO[] = [
  utxo(SEED.txHash, SEED.outputIndex, [
    { unit: "lovelace", quantity: "20000000" },
  ]),
  utxo("11".repeat(32), 0, [
    { unit: "lovelace", quantity: "10000000" },
    { unit: REWARD_UNIT, quantity: "5000" },
  ]),
  utxo("22".repeat(32), 3, [{ unit: "lovelace", quantity: "50000000" }]),
];

const VALID_UNTIL = 1_767_000_000_000;

function input(over: Partial<CreateTxInput> = {}): CreateTxInput {
  return {
    walletUtxos: WALLET_UTXOS,
    changeAddress: WALLET,
    seed: SEED,
    campaign: CAMPAIGN,
    owner: OWNER,
    rewardToken: REWARD,
    vestingStart: V.datum.vesting_start,
    vestingEnd: V.datum.vesting_end,
    claimDeadline: V.datum.claim_deadline,
    validUntil: VALID_UNTIL,
    params: PARAMS,
    network: NETWORK,
    protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [
      DEFAULT_V1_COST_MODEL_LIST,
      DEFAULT_V2_COST_MODEL_LIST,
      DEFAULT_V3_COST_MODEL_LIST,
    ],
    ...over,
  };
}

type Decoded = ReturnType<typeof decode>;

function decode(txCbor: string) {
  const tx = cst.deserializeTx(txCbor);
  const body = tx.body();
  const outputs = body.outputs().map((o) => {
    const value = o.amount();
    const assets = new Map<string, bigint>();
    for (const [id, q] of value.multiasset() ?? new Map()) {
      assets.set(id.toString(), q);
    }
    return {
      address: o.address().toBech32(),
      coin: value.coin(),
      assets,
      datum: o.datum(),
      scriptRef: o.scriptRef(),
    };
  });
  const mint = new Map<string, bigint>();
  for (const [id, q] of body.mint() ?? new Map()) mint.set(id.toString(), q);
  const redeemers = tx.witnessSet().redeemers()?.values() ?? [];
  return {
    inputs: body.inputs().values(),
    outputs,
    mint,
    redeemers,
    ttl: body.ttl(),
    validityStart: body.validityStartInterval(),
  };
}

async function buildDecoded(over: Partial<CreateTxInput> = {}) {
  const result = await buildCreateTx(input(over));
  return { result, tx: decode(result.built.tx) };
}

function campaignOutputs(tx: Decoded, address: string) {
  return tx.outputs.filter((o) => o.address === address);
}

describe("campaign script", () => {
  it("degrades to null when the blueprint is missing or lacks the campaign validator", () => {
    expect(campaignCompiledCode(null)).toBeNull();
    expect(
      campaignCompiledCode({
        validators: [{ title: "giftcard.gift_card.mint", compiledCode: "00" }],
      }),
    ).toBeNull();
  });

  it.runIf(bundled)(
    "applies (platform, fee_bps, vesting_hash): policy id = script hash = address credential",
    () => {
      const script = campaignScript(PARAMS, NETWORK);
      expect(script.policyId).toMatch(/^[0-9a-f]{56}$/);
      expect(script.address.startsWith("addr_test1w")).toBe(true);
      const credential = cst
        .deserializeAddress(script.address)
        .getProps()
        .paymentPart?.hash.toString();
      expect(credential).toBe(script.policyId);
      // Different parameters give a different script.
      const other = campaignScript({ ...PARAMS, feeBps: 300 }, NETWORK);
      expect(other.policyId).not.toBe(script.policyId);
    },
  );

  it("rounds the fee up: ceil(total * fee_bps / 10000)", () => {
    expect(campaignFee(1006n, 200)).toBe(21n);
    expect(campaignFee(1000n, 200)).toBe(20n);
    expect(campaignFee(1n, 200)).toBe(1n);
    expect(campaignFee(5000n, 0)).toBe(0n);
  });
});

describe.runIf(bundled)("buildCreateTx", () => {
  it("spends the seed", async () => {
    const { tx } = await buildDecoded();
    expect(
      tx.inputs.some(
        (i) =>
          i.transactionId().toString() === SEED.txHash &&
          Number(i.index()) === SEED.outputIndex,
      ),
    ).toBe(true);
  });

  it("t02 single mint: exactly 1 NFT named nftName(seed) with the Create redeemer of the golden vector", async () => {
    const { result, tx } = await buildDecoded();
    const name = bytesToHex(nftName(SEED.txHash, SEED.outputIndex));
    expect(result.nftName).toBe(name);
    expect([...tx.mint.entries()]).toEqual([[result.policyId + name, 1n]]);
    expect(tx.redeemers).toHaveLength(1);
    const [redeemer] = tx.redeemers;
    expect(redeemer.tag()).toBe(cst.RedeemerTag.Mint);
    expect(redeemer.data().toCbor()).toBe(V.mint_action.create.cbor);
    expect(mintActionCbor({ kind: "Create", seed: SEED })).toBe(
      V.mint_action.create.cbor,
    );
  });

  it("t13 exact value: one campaign output holding only ADA, the NFT and exactly total reward tokens, no reference script", async () => {
    const { result, tx } = await buildDecoded();
    const outs = campaignOutputs(tx, result.address);
    expect(outs).toHaveLength(1);
    const [out] = outs;
    expect(out.coin).toBeGreaterThan(0n);
    expect(out.assets).toEqual(
      new Map([
        [result.unit, 1n],
        [REWARD_UNIT, CAMPAIGN.total],
      ]),
    );
    expect(out.scriptRef).toBeUndefined();
  });

  it("t03 datum: the campaign output carries the inline initialCampaignDatum", async () => {
    const { result, tx } = await buildDecoded();
    const [out] = campaignOutputs(tx, result.address);
    const expected = campaignDatumCbor(
      initialCampaignDatum({
        owner: OWNER,
        rewardToken: REWARD,
        merkleRoot: CAMPAIGN.root,
        totalLeaves: CAMPAIGN.total_leaves,
        vestingStart: V.datum.vesting_start,
        vestingEnd: V.datum.vesting_end,
        claimDeadline: V.datum.claim_deadline,
      }),
    );
    expect(out.datum?.asInlineData()?.toCbor()).toBe(expected);
    expect(result.datumCbor).toBe(expected);
  });

  it("t03 datum: matches the golden CampaignDatum CBOR for the vector terms", async () => {
    // A 5-leaf campaign whose root is the vector root cannot be rebuilt here
    // (the vector tree's leaves are not addresses), so check the datum builder
    // the transaction uses against the vector directly.
    const datum = initialCampaignDatum({
      owner: V.datum.owner,
      rewardToken: { policyId: V.datum.policy, assetName: V.datum.name },
      merkleRoot: V.datum.merkle_root,
      totalLeaves: V.datum.total_leaves,
      vestingStart: V.datum.vesting_start,
      vestingEnd: V.datum.vesting_end,
      claimDeadline: V.datum.claim_deadline,
    });
    expect(campaignDatumCbor(datum)).toBe(V.datum.cbor);
  });

  it("t01 fee: pays ceil(total * fee_bps / 10000) reward tokens to platform", async () => {
    const { result, tx } = await buildDecoded();
    expect(CAMPAIGN.total).toBe(1006n);
    expect(result.fee).toBe(21n);
    const fees = tx.outputs.filter((o) => o.address === PLATFORM);
    expect(fees).toHaveLength(1);
    expect(fees[0].assets.get(REWARD_UNIT)).toBe(21n);
  });

  it("t14 finite bound: the upper bound is finite and before claim_deadline", async () => {
    const { result, tx } = await buildDecoded();
    expect(tx.ttl).toBeDefined();
    const builder = new TxBuilder({ network: NETWORK });
    const upper = builder.timeAt(Number(tx.ttl));
    expect(upper).toBeLessThanOrEqual(VALID_UNTIL);
    expect(upper).toBeLessThan(V.datum.claim_deadline);
    expect(result.built.validity?.until).toBeDefined();
  });

  it("validates against the compiled campaign validator (Mesh offline evaluator)", async () => {
    const { result } = await buildDecoded();
    const [redeemer] = result.built.redeemers;
    expect(redeemer.exUnits.mem).toBeGreaterThan(0);
    expect(redeemer.exUnits.steps).toBeGreaterThan(0);
  });

  it("t01 fee: the evaluator rejects the same Create underpaying the fee by one", async () => {
    const { parts, fee } = createTxParts(input());
    const underpaid: TxPart[] = parts.map((p) =>
      p.kind === "output" && p.label === "fee"
        ? output({
            address: PLATFORM,
            value: { [REWARD_UNIT]: fee - 1n },
            label: "fee",
          })
        : p,
    );
    const builder = new TxBuilder({
      network: NETWORK,
      params: DEFAULT_PROTOCOL_PARAMETERS,
      costModels: input().costModels,
    });
    await expect(
      builder.build(underpaid, {
        payer: { changeAddress: WALLET, utxos: WALLET_UTXOS },
      }),
    ).rejects.toThrow(/script evaluation failed/);
  });
});

describe.runIf(bundled)("buildCreateTx input checks", () => {
  it("rejects a wallet without total + fee of the reward token", async () => {
    const poor = WALLET_UTXOS.map((u) =>
      u.input.txHash === "11".repeat(32)
        ? utxo("11".repeat(32), 0, [
            { unit: "lovelace", quantity: "10000000" },
            { unit: REWARD_UNIT, quantity: "1026" },
          ])
        : u,
    );
    await expect(buildCreateTx(input({ walletUtxos: poor }))).rejects.toThrow(
      `Wallet holds 1026 of ${REWARD_UNIT}, needs total + fee = 1006 + 21 = 1027`,
    );
  });

  it("rejects a validity upper bound not before claim_deadline", async () => {
    await expect(
      buildCreateTx(input({ validUntil: V.datum.claim_deadline })),
    ).rejects.toThrow(
      `validUntil (${V.datum.claim_deadline}) must be before claim_deadline (${V.datum.claim_deadline})`,
    );
  });

  it("rejects a seed that is not one of the wallet UTxOs", async () => {
    const seed = { txHash: "33".repeat(32), outputIndex: 0 };
    await expect(buildCreateTx(input({ seed }))).rejects.toThrow(
      `Seed ${seed.txHash}#0 is not among the wallet UTxOs`,
    );
  });

  it("rejects a campaign whose total is not the sum of its leaves", async () => {
    const forged = { ...CAMPAIGN, total: CAMPAIGN.total + 1n };
    await expect(buildCreateTx(input({ campaign: forged }))).rejects.toThrow(
      "Campaign total 1007 is not the sum of its leaves (1006)",
    );
  });

  it("rejects reversed vesting dates (initialCampaignDatum)", async () => {
    await expect(
      buildCreateTx(
        input({
          vestingStart: V.datum.vesting_end,
          vestingEnd: V.datum.vesting_start,
        }),
      ),
    ).rejects.toThrow("must be before vesting_end");
  });

  it("rejects ADA as the reward token", async () => {
    await expect(
      buildCreateTx(input({ rewardToken: { policyId: "", assetName: "" } })),
    ).rejects.toThrow("reward_token must not be ADA");
  });
});
