import { readFileSync } from "node:fs";
import {
  cst,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  guard,
  output,
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
  spend,
  TxBuilder,
  type TxPart,
  type UTxO,
  validity,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasCampaignValidator } from "../blueprint.js";
import {
  type CampaignDatum,
  campaignDatumCbor,
  campaignDatumFromCbor,
  campaignDatumToData,
  claimedDatum,
  initialCampaignDatum,
  spendActionToData,
} from "../core/datums.js";
import {
  blake2b256,
  bytesToHex,
  hexToBytes,
  nftName,
  RECOVERY_DELAY_MS,
  vestingDatumCbor,
  vestingDatumFor,
} from "../core/encoding.js";
import { buildCampaign } from "../core/merkle.js";
import {
  CAMPAIGN_FEE_BPS,
  type CampaignParams,
  campaignScript,
  VESTING_SCRIPT_HASH,
  withInlineDatumOnly,
} from "./campaign.js";
import {
  buildClaimTx,
  type ClaimTxInput,
  claimTxParts,
  vestingOutputDatum,
} from "./claim.js";
import { buildCloseTx, type CloseTxInput, closeTxParts } from "./close.js";

// Offline, like create.test.ts: fabricated UTxOs, Mesh default protocol
// parameters and cost models, no provider. Mesh's local evaluator runs the
// real compiled `campaign` validator on every Claim and Close built here, and
// on the tampered copies that the validator must reject.

const vectors = JSON.parse(
  readFileSync(new URL("../../../spec/test-vectors.json", import.meta.url), {
    encoding: "utf-8",
  }),
);
const V = vectors.campaign;
const N5 = vectors.merkle.trees.n5;

const bundled = hasCampaignValidator();
const NETWORK = "preprod" as const;
const COST_MODELS = [
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
];

const addr = (pkh: string, stake?: string) =>
  serializeAddressObj(pubKeyAddress(pkh, stake), 0);

const OWNER = V.datum.owner as string;
const OWNER_WALLET = addr(OWNER);
const SUBMITTER = addr("c1".repeat(28));
const RECIPIENT = addr("c2".repeat(28));
const PLATFORM = addr("b0".repeat(28));
const REWARD = { policyId: V.datum.policy as string, assetName: V.datum.name };
const REWARD_UNIT = REWARD.policyId + REWARD.assetName;
const FOREIGN_UNIT = `${"f0".repeat(28)}464f4f`;
const DEADLINE = V.datum.claim_deadline as number;

const PARAMS: CampaignParams = {
  platform: PLATFORM,
  feeBps: CAMPAIGN_FEE_BPS,
  vestingHash: VESTING_SCRIPT_HASH,
};

// The golden n5 tree (beneficiaries 0xa0 + i, amounts 1000 * (i + 1)), so the
// datum is the golden CampaignDatum and leaf 1 is the golden Claim redeemer.
const CAMPAIGN = buildCampaign(
  N5.leaves.map((l: { beneficiary: string; amount: number }) => ({
    address: addr(l.beneficiary),
    pkh: l.beneficiary,
    amount: BigInt(l.amount),
  })),
);
const LEAF = V.spend_action.claim;
const CLAIM = { ...CAMPAIGN.leaves[LEAF.index], proof: CAMPAIGN.proofFor(1) };

const SCRIPT = bundled ? campaignScript(PARAMS, NETWORK) : undefined;
const NFT = bytesToHex(
  nftName(V.mint_action.create.tx_id, V.mint_action.create.output_index),
);

const DATUM: CampaignDatum = initialCampaignDatum({
  owner: OWNER,
  rewardToken: REWARD,
  merkleRoot: CAMPAIGN.root,
  totalLeaves: CAMPAIGN.total_leaves,
  vestingStart: V.datum.vesting_start,
  vestingEnd: V.datum.vesting_end,
  claimDeadline: DEADLINE,
});

const CAMPAIGN_REF = { txHash: "44".repeat(32), outputIndex: 0 };

function campaignUtxo(
  over: {
    datum?: CampaignDatum;
    reward?: bigint;
    address?: string;
    nft?: boolean;
    txHash?: string;
    lovelace?: bigint;
  } = {},
): UTxO {
  const script = SCRIPT as NonNullable<typeof SCRIPT>;
  const amount = [
    { unit: "lovelace", quantity: (over.lovelace ?? 3_000_000n).toString() },
  ];
  if (over.nft ?? true)
    amount.push({ unit: script.policyId + NFT, quantity: "1" });
  amount.push({
    unit: REWARD_UNIT,
    quantity: (over.reward ?? CAMPAIGN.total).toString(),
  });
  return {
    input: { ...CAMPAIGN_REF, txHash: over.txHash ?? CAMPAIGN_REF.txHash },
    output: {
      address: over.address ?? script.address,
      amount,
      plutusData: campaignDatumCbor(over.datum ?? DATUM),
    },
  };
}

// Same address, same datum and tokens, but no NFT: must be ignored.
const fake = () => campaignUtxo({ nft: false, txHash: "55".repeat(32) });

function walletUtxo(
  address: string,
  txHash: string,
  amount: { unit: string; quantity: string }[],
): UTxO {
  return { input: { txHash, outputIndex: 0 }, output: { address, amount } };
}

const SUBMITTER_UTXOS: UTxO[] = [
  walletUtxo(SUBMITTER, "66".repeat(32), [
    { unit: "lovelace", quantity: "50000000" },
    { unit: FOREIGN_UNIT, quantity: "10" },
  ]),
  walletUtxo(SUBMITTER, "77".repeat(32), [
    { unit: "lovelace", quantity: "20000000" },
  ]),
];
const OWNER_UTXOS: UTxO[] = [
  walletUtxo(OWNER_WALLET, "88".repeat(32), [
    { unit: "lovelace", quantity: "50000000" },
  ]),
];

const VALID_UNTIL = DEADLINE - 3_600_000;
const NOW = DEADLINE - 7_200_000;

function claimInput(over: Partial<ClaimTxInput> = {}): ClaimTxInput {
  return {
    campaignUtxos: [fake(), campaignUtxo()],
    nftName: NFT,
    claim: CLAIM,
    walletUtxos: SUBMITTER_UTXOS,
    changeAddress: SUBMITTER,
    validUntil: VALID_UNTIL,
    now: NOW,
    params: PARAMS,
    network: NETWORK,
    protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: COST_MODELS,
    ...over,
  };
}

function closeInput(over: Partial<CloseTxInput> = {}): CloseTxInput {
  return {
    campaignUtxos: [fake(), campaignUtxo()],
    nftName: NFT,
    walletUtxos: OWNER_UTXOS,
    changeAddress: OWNER_WALLET,
    recipient: RECIPIENT,
    validFrom: DEADLINE + 1,
    now: DEADLINE + 60_000,
    params: PARAMS,
    network: NETWORK,
    protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: COST_MODELS,
    ...over,
  };
}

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
  return {
    inputs: body
      .inputs()
      .values()
      .map((i) => `${i.transactionId().toString()}#${Number(i.index())}`),
    outputs,
    mint,
    redeemers: tx.witnessSet().redeemers()?.values() ?? [],
    signers: (body.requiredSigners()?.values() ?? []).map((s) =>
      s.toCbor().slice(-56),
    ),
    ttl: body.ttl(),
    validityStart: body.validityStartInterval(),
  };
}

const slotTime = (slot: bigint | undefined) =>
  new TxBuilder({ network: NETWORK }).timeAt(Number(slot));

function hasStake(address: string): boolean {
  return (
    cst.deserializeAddress(address).getProps().delegationPart !== undefined
  );
}

const ref = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;

/** Build parts with the real evaluator, as the builders do. */
function buildParts(parts: TxPart[], payer: UTxO[], change: string) {
  return new TxBuilder({
    network: NETWORK,
    params: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: COST_MODELS,
  }).build(parts, { payer: { changeAddress: change, utxos: payer } });
}

function swap(parts: TxPart[], label: string, by: TxPart | null): TxPart[] {
  expect(parts.some((p) => p.label === label)).toBe(true);
  return parts.flatMap((p) => (p.label !== label ? [p] : by ? [by] : []));
}

const rejectsClaim = (parts: TxPart[]) =>
  expect(buildParts(parts, SUBMITTER_UTXOS, SUBMITTER)).rejects.toThrow(
    /script evaluation failed/,
  );
const rejectsClose = (parts: TxPart[]) =>
  expect(buildParts(parts, OWNER_UTXOS, OWNER_WALLET)).rejects.toThrow(
    /script evaluation failed/,
  );

describe("fixtures", () => {
  it("rebuild the golden n5 tree and the golden CampaignDatum", () => {
    expect(CAMPAIGN.root).toBe(V.datum.merkle_root);
    expect(campaignDatumCbor(DATUM)).toBe(V.datum.cbor);
    expect(CLAIM.pkh).toBe(LEAF.beneficiary);
    expect(CLAIM.amount).toBe(BigInt(LEAF.amount));
    expect(CLAIM.proof).toEqual(LEAF.proof);
  });
});

describe.runIf(bundled)("buildClaimTx", () => {
  const script = SCRIPT as NonNullable<typeof SCRIPT>;
  const unit = () => script.policyId + NFT;
  const vestingAddr = serializeAddressObj(
    scriptAddress(VESTING_SCRIPT_HASH),
    0,
  );
  const nextDatum = claimedDatum(DATUM, LEAF.index);
  const vestingDatum = vestingDatumFor({
    beneficiaryPkh: LEAF.beneficiary,
    policyId: REWARD.policyId,
    assetName: REWARD.assetName,
    amount: CLAIM.amount,
    startTime: V.datum.vesting_start,
    endTime: V.datum.vesting_end,
  });

  async function built(over: Partial<ClaimTxInput> = {}) {
    const result = await buildClaimTx(claimInput(over));
    return { result, tx: decode(result.built.tx) };
  }

  it("t08 spends only the campaign UTxO holding the NFT (ignores the fake one) with the golden Claim redeemer", async () => {
    const { result, tx } = await built();
    expect(ref(result.campaignUtxo)).toBe(ref(campaignUtxo()));
    expect(tx.inputs).toContain(ref(campaignUtxo()));
    expect(tx.inputs).not.toContain(ref(fake()));
    expect(tx.redeemers).toHaveLength(1);
    const [redeemer] = tx.redeemers;
    expect(redeemer.tag()).toBe(cst.RedeemerTag.Spend);
    expect(redeemer.data().toCbor()).toBe(LEAF.cbor);
    expect(result.redeemerCbor).toBe(LEAF.cbor);
    expect(result.built.redeemers[0].exUnits.mem).toBeGreaterThan(0);
  });

  it("no beneficiary signature: a third party submits without required signers", async () => {
    const { tx } = await built();
    expect(tx.signers).toEqual([]);
    expect(tx.mint.size).toBe(0);
  });

  it("t11 t13 continuation: same NFT, exact value minus amount, ADA kept, inline claimedDatum, no reference script", async () => {
    const { result, tx } = await built();
    const outs = tx.outputs.filter((o) => o.address === script.address);
    expect(outs).toHaveLength(1);
    const [out] = outs;
    expect(out.assets).toEqual(
      new Map([
        [unit(), 1n],
        [REWARD_UNIT, CAMPAIGN.total - CLAIM.amount],
      ]),
    );
    expect(out.coin).toBeGreaterThanOrEqual(3_000_000n);
    expect(out.datum?.asInlineData()?.toCbor()).toBe(
      campaignDatumCbor(nextDatum),
    );
    expect(nextDatum.claimed).toBe("40");
    expect(result.nextDatumCbor).toBe(campaignDatumCbor(nextDatum));
    expect(out.scriptRef).toBeUndefined();
  });

  it("t07 t13 t15 t16 vesting: Script(vesting_hash) with no stake credential, only ADA + amount, exact inline VestingDatum, no reference script", async () => {
    const { result, tx } = await built();
    const outs = tx.outputs.filter((o) => o.address === vestingAddr);
    expect(outs).toHaveLength(1);
    const [out] = outs;
    expect(result.vestingAddress).toBe(vestingAddr);
    expect(hasStake(out.address)).toBe(false);
    expect(out.assets).toEqual(new Map([[REWARD_UNIT, CLAIM.amount]]));
    expect(out.coin).toBeGreaterThan(0n);
    expect(out.datum?.asInlineData()?.toCbor()).toBe(
      vestingDatumCbor(vestingDatum),
    );
    expect(vestingDatum.recoveryTime).toBe(
      V.datum.vesting_end + RECOVERY_DELAY_MS,
    );
    expect(vestingDatum.locker).toEqual({
      kind: "key",
      hash: LEAF.beneficiary,
    });
    expect(out.scriptRef).toBeUndefined();
  });

  it("t09 t14 finite upper bound not after claim_deadline", async () => {
    const { tx } = await built();
    expect(tx.ttl).toBeDefined();
    expect(slotTime(tx.ttl)).toBeLessThanOrEqual(VALID_UNTIL);
    // validUntil == claim_deadline is allowed (<=).
    const edge = await built({ validUntil: DEADLINE, now: DEADLINE });
    expect(slotTime(edge.tx.ttl)).toBeLessThanOrEqual(DEADLINE);
  });

  it("t15 keeps the full campaign address: a campaign with a stake credential continues at that exact address", async () => {
    const staked = serializeAddressObj(
      scriptAddress(script.policyId, "d1".repeat(28)),
      0,
    );
    const utxo = campaignUtxo({ address: staked });
    const { tx } = await built({ campaignUtxos: [utxo] });
    expect(tx.outputs.filter((o) => o.address === staked)).toHaveLength(1);
    expect(tx.outputs.filter((o) => o.address === script.address)).toHaveLength(
      0,
    );
  });

  it("ADA may grow: tops the continuation up to its minimum ADA", async () => {
    const utxo = campaignUtxo({ lovelace: 1_000_000n });
    const { tx } = await built({ campaignUtxos: [utxo] });
    const [out] = tx.outputs.filter((o) => o.address === script.address);
    expect(out.coin).toBeGreaterThan(1_000_000n);
    expect(out.assets.get(REWARD_UNIT)).toBe(CAMPAIGN.total - CLAIM.amount);
  });

  it("t06 the last claim leaves no reward token in the continuation", async () => {
    const utxo = campaignUtxo({ reward: CLAIM.amount });
    const { tx } = await built({ campaignUtxos: [utxo] });
    const [out] = tx.outputs.filter((o) => o.address === script.address);
    expect(out.assets).toEqual(new Map([[unit(), 1n]]));
  });

  // --- the validator rejects tampered Claims --------------------------------

  const parts = () => claimTxParts(claimInput()).parts;
  const spendWith = (
    redeemer: Parameters<typeof spendActionToData>[0],
    utxo = campaignUtxo(),
  ) =>
    spend.plutus({
      utxo,
      script: script.script,
      redeemer: { data: spendActionToData(redeemer) },
      label: "campaign",
    });
  const claimRedeemer = (over: Partial<typeof CLAIM> = {}) => {
    const c = { ...CLAIM, ...over };
    return {
      kind: "Claim" as const,
      index: c.index,
      beneficiary: c.pkh,
      amount: c.amount,
      proof: c.proof,
    };
  };
  const continuation = (
    over: {
      value?: Record<string, bigint>;
      datum?: CampaignDatum;
      address?: string;
      scriptRef?: boolean;
    } = {},
  ) =>
    output({
      address: over.address ?? script.address,
      value: over.value ?? {
        lovelace: 3_000_000n,
        [unit()]: 1n,
        [REWARD_UNIT]: CAMPAIGN.total - CLAIM.amount,
      },
      datum: {
        type: "inline",
        data: campaignDatumToData(over.datum ?? nextDatum),
      },
      ...(over.scriptRef
        ? { scriptRef: { type: "sig", keyHash: OWNER } as const }
        : {}),
      label: "continuation",
    });
  const vesting = (
    over: {
      value?: Record<string, bigint>;
      address?: string;
      datum?: typeof vestingDatum;
    } = {},
  ) =>
    output({
      address: over.address ?? vestingAddr,
      value: over.value ?? { [REWARD_UNIT]: CLAIM.amount },
      datum: {
        type: "inline",
        data: vestingOutputDatum(over.datum ?? vestingDatum),
      },
      label: "vesting",
    });

  it("control: the hand-made continuation and vesting outputs validate", async () => {
    const p = swap(
      swap(parts(), "continuation", continuation()),
      "vesting",
      vesting(),
    );
    await expect(
      buildParts(p, SUBMITTER_UTXOS, SUBMITTER),
    ).resolves.toBeDefined();
  });

  it("t04 rejects a forged proof sibling", async () => {
    const proof = [...CLAIM.proof];
    proof[0] = proof[1];
    await rejectsClaim(
      swap(parts(), "campaign", spendWith(claimRedeemer({ proof }))),
    );
  });

  it("t04 rejects a proof one sibling short", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "campaign",
        spendWith(claimRedeemer({ proof: CLAIM.proof.slice(0, 2) })),
      ),
    );
  });

  it("t05 rejects a leaf whose bit is already set", async () => {
    const claimed = campaignUtxo({ datum: nextDatum });
    await rejectsClaim(
      swap(parts(), "campaign", spendWith(claimRedeemer(), claimed)),
    );
  });

  it("t05 rejects the alias index 5 of leaf 4 (N = 5)", async () => {
    const four = CAMPAIGN.leaves[4];
    await rejectsClaim(
      swap(
        parts(),
        "campaign",
        spendWith(
          claimRedeemer({
            index: 5,
            pkh: four.pkh,
            amount: four.amount,
            proof: CAMPAIGN.proofFor(4),
          }),
        ),
      ),
    );
  });

  it("t06 rejects claiming one more token than allocated", async () => {
    const more = CLAIM.amount + 1n;
    const p = swap(
      swap(
        swap(parts(), "campaign", spendWith(claimRedeemer({ amount: more }))),
        "continuation",
        continuation({
          value: {
            lovelace: 3_000_000n,
            [unit()]: 1n,
            [REWARD_UNIT]: CAMPAIGN.total - more,
          },
        }),
      ),
      "vesting",
      vesting({
        value: { [REWARD_UNIT]: more },
        datum: {
          ...vestingDatum,
          vesting: [{ ...vestingDatum.vesting[0], total: more }],
        },
      }),
    );
    await rejectsClaim(p);
  });

  it("t07 rejects a vesting output in someone else's name", async () => {
    const other = { kind: "key", hash: "c1".repeat(28) } as const;
    await rejectsClaim(
      swap(
        parts(),
        "vesting",
        vesting({
          datum: { ...vestingDatum, beneficiary: other, locker: other },
        }),
      ),
    );
  });

  it("t07 rejects tokens not sent to the vesting script", async () => {
    await rejectsClaim(
      swap(parts(), "vesting", vesting({ address: SUBMITTER })),
    );
  });

  it("t09 rejects a validity upper bound after claim_deadline", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "validity",
        validity({ until: DEADLINE + 3_600_000, label: "validity" }),
      ),
    );
  });

  it("t14 rejects a Claim with no upper bound", async () => {
    await rejectsClaim(swap(parts(), "validity", null));
  });

  it("t11 rejects a continuation with the wrong bit set", async () => {
    const wrong = { ...DATUM, claimed: "20" };
    await rejectsClaim(
      swap(parts(), "continuation", continuation({ datum: wrong })),
    );
  });

  it("t11 rejects a continuation with another merkle_root", async () => {
    const forged = { ...nextDatum, merkleRoot: "00".repeat(32) };
    await rejectsClaim(
      swap(parts(), "continuation", continuation({ datum: forged })),
    );
  });

  it("t11 rejects a continuation that drops the NFT", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "continuation",
        continuation({
          value: {
            lovelace: 3_000_000n,
            [REWARD_UNIT]: CAMPAIGN.total - CLAIM.amount,
          },
        }),
      ),
    );
  });

  it("t13 rejects a continuation with an extra token", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "continuation",
        continuation({
          value: {
            lovelace: 3_000_000n,
            [unit()]: 1n,
            [REWARD_UNIT]: CAMPAIGN.total - CLAIM.amount,
            [FOREIGN_UNIT]: 1n,
          },
        }),
      ),
    );
  });

  it("t13 rejects a continuation with a reference script", async () => {
    await rejectsClaim(
      swap(parts(), "continuation", continuation({ scriptRef: true })),
    );
  });

  it("t13 rejects a vesting output with an extra token", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "vesting",
        vesting({ value: { [REWARD_UNIT]: CLAIM.amount, [FOREIGN_UNIT]: 1n } }),
      ),
    );
  });

  it("t15 rejects a vesting output with a stake credential", async () => {
    const staked = serializeAddressObj(
      scriptAddress(VESTING_SCRIPT_HASH, "c1".repeat(28)),
      0,
    );
    await rejectsClaim(swap(parts(), "vesting", vesting({ address: staked })));
  });

  it("t15 rejects a continuation moved to the campaign script with the submitter's stake key", async () => {
    const staked = serializeAddressObj(
      scriptAddress(script.policyId, "c1".repeat(28)),
      0,
    );
    await rejectsClaim(
      swap(parts(), "continuation", continuation({ address: staked })),
    );
  });

  it("t16 rejects recovery_time != vesting_end + 30 days", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "vesting",
        vesting({
          datum: { ...vestingDatum, recoveryTime: vestingDatum.endTime },
        }),
      ),
    );
  });

  it("t16 rejects a locker other than the beneficiary", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "vesting",
        vesting({
          datum: { ...vestingDatum, locker: { kind: "key", hash: OWNER } },
        }),
      ),
    );
  });

  it("t16 rejects a schedule other than the campaign's", async () => {
    await rejectsClaim(
      swap(
        parts(),
        "vesting",
        vesting({
          datum: { ...vestingDatum, startTime: vestingDatum.startTime + 1 },
        }),
      ),
    );
  });
});

describe.runIf(bundled)("buildClaimTx input checks", () => {
  it("rejects when no UTxO holds the campaign NFT", async () => {
    const script = SCRIPT as NonNullable<typeof SCRIPT>;
    await expect(
      buildClaimTx(claimInput({ campaignUtxos: [fake()] })),
    ).rejects.toThrow(
      `No UTxO holds the campaign NFT ${script.policyId + NFT}`,
    );
  });

  it("t05 rejects an index that has already claimed", async () => {
    const claimed = campaignUtxo({ datum: claimedDatum(DATUM, LEAF.index) });
    await expect(
      buildClaimTx(claimInput({ campaignUtxos: [claimed] })),
    ).rejects.toThrow("index 1 has already claimed");
  });

  it("t05 rejects an index out of range", async () => {
    await expect(
      buildClaimTx(claimInput({ claim: { ...CLAIM, index: 5 } })),
    ).rejects.toThrow("index 5 is out of range 0..4");
  });

  it("t04 t06 rejects a proof that does not match the leaf", async () => {
    await expect(
      buildClaimTx(
        claimInput({ claim: { ...CLAIM, amount: CLAIM.amount + 1n } }),
      ),
    ).rejects.toThrow(
      "Merkle proof of leaf 1 does not reach the campaign merkle_root",
    );
  });

  it("t04 rejects a proof of the wrong length", async () => {
    await expect(
      buildClaimTx(
        claimInput({ claim: { ...CLAIM, proof: CLAIM.proof.slice(1) } }),
      ),
    ).rejects.toThrow("Merkle proof has 2 siblings, the campaign tree needs 3");
  });

  it("t06 rejects a zero amount", async () => {
    await expect(
      buildClaimTx(claimInput({ claim: { ...CLAIM, amount: 0n } })),
    ).rejects.toThrow("Claim amount must be > 0, got 0");
  });

  it("t09 rejects a claim once the deadline has passed", async () => {
    await expect(
      buildClaimTx(claimInput({ now: DEADLINE + 1 })),
    ).rejects.toThrow(`The claim deadline (${DEADLINE}) has passed`);
  });

  it("t09 rejects validUntil after claim_deadline", async () => {
    await expect(
      buildClaimTx(claimInput({ validUntil: DEADLINE + 1 })),
    ).rejects.toThrow(
      `validUntil (${DEADLINE + 1}) must not be after claim_deadline (${DEADLINE})`,
    );
  });
});

describe.runIf(bundled)("buildCloseTx", () => {
  const script = SCRIPT as NonNullable<typeof SCRIPT>;
  const unit = () => script.policyId + NFT;

  async function built(over: Partial<CloseTxInput> = {}) {
    const result = await buildCloseTx(closeInput(over));
    return { result, tx: decode(result.built.tx) };
  }

  it("t10 spends the NFT campaign UTxO with Close, burns the NFT with Burn, requires the owner", async () => {
    const { result, tx } = await built();
    expect(tx.inputs).toContain(ref(campaignUtxo()));
    expect(tx.inputs).not.toContain(ref(fake()));
    expect([...tx.mint.entries()]).toEqual([[unit(), -1n]]);
    const byTag = new Map(
      tx.redeemers.map((r) => [r.tag(), r.data().toCbor()]),
    );
    expect(byTag.get(cst.RedeemerTag.Spend)).toBe(V.spend_action.close.cbor);
    expect(byTag.get(cst.RedeemerTag.Mint)).toBe(V.mint_action.burn.cbor);
    expect(tx.signers).toEqual([OWNER]);
    expect(result.built.redeemers).toHaveLength(2);
  });

  it("t10 t14 finite lower bound strictly after claim_deadline", async () => {
    const { tx } = await built();
    expect(tx.validityStart).toBeDefined();
    expect(slotTime(tx.validityStart)).toBeGreaterThan(DEADLINE);
  });

  it("sends the unclaimed tokens and the campaign ADA to the chosen recipient", async () => {
    const { tx } = await built();
    const outs = tx.outputs.filter((o) => o.address === RECIPIENT);
    expect(outs).toHaveLength(1);
    expect(outs[0].assets).toEqual(new Map([[REWARD_UNIT, CAMPAIGN.total]]));
    expect(outs[0].coin).toBe(3_000_000n);
    expect(tx.outputs.some((o) => o.address === script.address)).toBe(false);
  });

  it("defaults the recipient to the change address", async () => {
    const { tx } = await built({ recipient: undefined });
    const tokens = tx.outputs
      .filter((o) => o.address === OWNER_WALLET)
      .reduce((s, o) => s + (o.assets.get(REWARD_UNIT) ?? 0n), 0n);
    expect(tokens).toBe(CAMPAIGN.total);
  });

  const parts = () => closeTxParts(closeInput()).parts;

  it("t10 rejects a Close whose lower bound is the deadline itself", async () => {
    await rejectsClose(
      swap(
        parts(),
        "validity",
        validity({ from: DEADLINE, label: "validity" }),
      ),
    );
  });

  it("t10 rejects a Close without the owner's signature", async () => {
    await rejectsClose(swap(parts(), "owner", null));
  });

  it("t10 rejects a Close signed by another key", async () => {
    await rejectsClose(
      swap(
        parts(),
        "owner",
        guard.pubKey({ keyHash: "c1".repeat(28), label: "owner" }),
      ),
    );
  });

  it("t14 rejects a Close with no lower bound", async () => {
    await rejectsClose(swap(parts(), "validity", null));
  });
});

describe.runIf(bundled)("buildCloseTx input checks", () => {
  it("rejects validFrom not after claim_deadline", async () => {
    await expect(
      buildCloseTx(closeInput({ validFrom: DEADLINE })),
    ).rejects.toThrow(
      `validFrom (${DEADLINE}) must be after claim_deadline (${DEADLINE})`,
    );
  });

  it("t10 rejects a Close before the deadline has passed", async () => {
    await expect(buildCloseTx(closeInput({ now: DEADLINE }))).rejects.toThrow(
      `The campaign is open until claim_deadline (${DEADLINE})`,
    );
  });

  it("rejects when no UTxO holds the campaign NFT", async () => {
    await expect(
      buildCloseTx(closeInput({ campaignUtxos: [fake()] })),
    ).rejects.toThrow("No UTxO holds the campaign NFT");
  });
});

// A Blockfrost-compatible indexer (Yaci Store) can serve an inline datum whose
// `inline_datum` bytes are a re-encoding of the bytes its `data_hash` hashes.
// The builders must still spend it, and must not let that encoding leak into
// the datum they write.

/** Re-encode CBOR with definite-length arrays and maps (Data subset). */
function definiteCbor(hex: string): string {
  const b = hexToBytes(hex);
  let i = 0;
  const out: number[] = [];
  const head = (major: number, n: bigint) => {
    const m = major << 5;
    if (n < 24n) out.push(m | Number(n));
    else {
      const size = n < 0x100n ? 1 : n < 0x10000n ? 2 : n < 0x100000000n ? 4 : 8;
      out.push(m | { 1: 24, 2: 25, 4: 26, 8: 27 }[size]);
      for (let k = size - 1; k >= 0; k--)
        out.push(Number((n >> BigInt(8 * k)) & 0xffn));
    }
  };
  const readArg = (info: number): bigint => {
    if (info < 24) return BigInt(info);
    const size = { 24: 1, 25: 2, 26: 4, 27: 8 }[info];
    if (size === undefined) throw new Error(`unsupported CBOR info ${info}`);
    let n = 0n;
    for (let k = 0; k < size; k++) n = (n << 8n) | BigInt(b[i++]);
    return n;
  };
  const item = (): void => {
    const first = b[i++];
    const major = first >> 5;
    const info = first & 0x1f;
    if (major === 4 || major === 5) {
      const per = major === 4 ? 1 : 2;
      const sub: number[] = [];
      const saved = out.splice(0);
      let count = 0n;
      if (info === 31) {
        while (b[i] !== 0xff) {
          for (let k = 0; k < per; k++) item();
          count++;
        }
        i++;
      } else {
        const n = readArg(info);
        for (; count < n; count++) for (let k = 0; k < per; k++) item();
      }
      sub.push(...out.splice(0));
      out.push(...saved);
      head(major, count);
      out.push(...sub);
      return;
    }
    if (info === 31) throw new Error("unsupported indefinite CBOR item");
    const n = readArg(info);
    head(major, n);
    if (major === 2 || major === 3) {
      out.push(...b.slice(i, i + Number(n)));
      i += Number(n);
    } else if (major === 6) item();
  };
  item();
  return bytesToHex(Uint8Array.from(out));
}

describe.runIf(bundled)("indexer re-encoded inline datum", () => {
  const original = campaignDatumCbor(DATUM);
  const reencoded = definiteCbor(original);

  /** The campaign UTxO as such an indexer serves it. */
  const served = (): UTxO => {
    const u = campaignUtxo();
    return {
      input: u.input,
      output: {
        ...u.output,
        plutusData: reencoded,
        dataHash: bytesToHex(blake2b256(hexToBytes(original))),
      },
    };
  };

  it("the fixture is a different encoding of the same datum", () => {
    expect(reencoded).not.toBe(original);
    expect(campaignDatumFromCbor(reencoded)).toEqual(DATUM);
  });

  it("Claim spends it and writes the continuation datum in the builder's own encoding", async () => {
    const result = await buildClaimTx(
      claimInput({ campaignUtxos: [fake(), served()] }),
    );
    const tx = decode(result.built.tx);
    expect(tx.inputs).toContain(ref(campaignUtxo()));
    const next = claimedDatum(DATUM, LEAF.index);
    const outs = tx.outputs.filter(
      (o) => o.address === (SCRIPT as NonNullable<typeof SCRIPT>).address,
    );
    expect(outs).toHaveLength(1);
    expect(outs[0].datum?.asInlineData()?.toCbor()).toBe(
      campaignDatumCbor(next),
    );
  });

  it("Close spends it", async () => {
    const result = await buildCloseTx(
      closeInput({ campaignUtxos: [fake(), served()] }),
    );
    expect(decode(result.built.tx).inputs).toContain(ref(campaignUtxo()));
  });

  it("withInlineDatumOnly drops the dataHash of an inline datum only", () => {
    const normal = withInlineDatumOnly(served());
    expect(normal.output.dataHash).toBeUndefined();
    expect(normal.output.plutusData).toBe(reencoded);
    const hashOnly: UTxO = {
      input: CAMPAIGN_REF,
      output: { address: OWNER_WALLET, amount: [], dataHash: "ab".repeat(32) },
    };
    expect(withInlineDatumOnly(hashOnly)).toBe(hashOnly);
  });
});
