import {
  cst,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  pubKeyAddress,
  resolveNativeScriptHash,
  scriptAddress,
  serializeAddressObj,
  stringToHex,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  buildTestTokenTx,
  TEST_TOKEN_DEFAULT_AMOUNT,
  TEST_TOKEN_DEFAULT_NAME,
  type TestTokenTxInput,
  testTokenPolicy,
} from "./test-token.js";

// Offline: fabricated UTxOs, Mesh's default protocol parameters and cost
// models, and a builder without a provider.

const OWNER = "c1".repeat(28);
const WALLET = serializeAddressObj(pubKeyAddress(OWNER), 0);

const WALLET_UTXOS: UTxO[] = [
  {
    input: { txHash: "33".repeat(32), outputIndex: 0 },
    output: {
      address: WALLET,
      amount: [{ unit: "lovelace", quantity: "100000000" }],
    },
  },
];

function input(over: Partial<TestTokenTxInput> = {}): TestTokenTxInput {
  return {
    walletUtxos: WALLET_UTXOS,
    ownerAddress: WALLET,
    network: "preprod",
    protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [
      DEFAULT_V1_COST_MODEL_LIST,
      DEFAULT_V2_COST_MODEL_LIST,
      DEFAULT_V3_COST_MODEL_LIST,
    ],
    ...over,
  };
}

function decode(txCbor: string) {
  const tx = cst.deserializeTx(txCbor);
  const body = tx.body();
  const mint = new Map<string, bigint>();
  for (const [id, q] of body.mint() ?? new Map()) mint.set(id.toString(), q);
  const outputs = body.outputs().map((o) => {
    const assets = new Map<string, bigint>();
    for (const [id, q] of o.amount().multiasset() ?? new Map()) {
      assets.set(id.toString(), q);
    }
    return { address: o.address().toBech32(), assets };
  });
  const nativeScripts = (tx.witnessSet().nativeScripts()?.values() ?? []).map(
    (s) => s.hash().toString(),
  );
  return { mint, outputs, nativeScripts, ttl: body.ttl() };
}

describe("testTokenPolicy", () => {
  it("is sig(owner) without a lock, all[sig(owner), before(slot)] with one", () => {
    expect(testTokenPolicy(OWNER)).toEqual({ type: "sig", keyHash: OWNER });
    expect(testTokenPolicy(OWNER, 123n)).toEqual({
      type: "all",
      scripts: [
        { type: "sig", keyHash: OWNER },
        { type: "before", slot: "123" },
      ],
    });
  });
});

describe("buildTestTokenTx", () => {
  it("defaults to 1,000,000,000 EPOCHTEST", () => {
    expect(TEST_TOKEN_DEFAULT_NAME).toBe("EPOCHTEST");
    expect(TEST_TOKEN_DEFAULT_AMOUNT).toBe(1_000_000_000n);
  });

  it("mints the default amount under policy = hash(sig owner) and sends it all to the owner", async () => {
    const result = await buildTestTokenTx(input());
    const policy = { type: "sig" as const, keyHash: OWNER };
    const policyId = resolveNativeScriptHash(policy);
    const assetName = stringToHex("EPOCHTEST");
    const unit = policyId + assetName;

    expect(result.policyId).toBe(policyId);
    expect(result.assetName).toBe(assetName);
    expect(result.unit).toBe(unit);
    expect(result.amount).toBe(1_000_000_000n);
    expect(result.script).toEqual(policy);

    const tx = decode(result.built.tx);
    expect([...tx.mint.entries()]).toEqual([[unit, 1_000_000_000n]]);
    expect(tx.nativeScripts).toEqual([policyId]);
    const holding = tx.outputs.filter((o) => o.assets.has(unit));
    expect(holding).toHaveLength(1);
    expect(holding[0]!.address).toBe(WALLET);
    expect(holding[0]!.assets.get(unit)).toBe(1_000_000_000n);
    expect(tx.ttl).toBeUndefined();
    expect(result.built.signers.keyHashes).toContain(OWNER);
  });

  it("honours a custom name and amount", async () => {
    const result = await buildTestTokenTx(input({ name: "FOO", amount: 42n }));
    expect(result.assetName).toBe(stringToHex("FOO"));
    const tx = decode(result.built.tx);
    expect([...tx.mint.entries()]).toEqual([[result.unit, 42n]]);
  });

  it("with beforeSlot, uses the time-locked policy and sets the TTL to that slot", async () => {
    const result = await buildTestTokenTx(input({ beforeSlot: 90_000_000n }));
    const policyId = resolveNativeScriptHash(
      testTokenPolicy(OWNER, 90_000_000n),
    );
    expect(result.policyId).toBe(policyId);
    expect(policyId).not.toBe(resolveNativeScriptHash(testTokenPolicy(OWNER)));
    const tx = decode(result.built.tx);
    expect(tx.nativeScripts).toEqual([policyId]);
    expect(tx.ttl).toBe(90_000_000);
  });

  it.each([
    ["an empty name", { name: "" }, /name/],
    ["a name over 32 bytes", { name: "x".repeat(33) }, /32 bytes/],
    ["a zero amount", { amount: 0n }, /amount/],
    ["a negative amount", { amount: -1n }, /amount/],
    ["an amount over int64", { amount: 2n ** 63n }, /amount/],
    ["a negative beforeSlot", { beforeSlot: -1n }, /beforeSlot/],
  ])("rejects %s", async (_label, over, message) => {
    await expect(buildTestTokenTx(input(over))).rejects.toThrow(message);
  });

  it("rejects an owner address without a payment key", async () => {
    const script = serializeAddressObj(scriptAddress("d2".repeat(28)), 0);
    await expect(
      buildTestTokenTx(input({ ownerAddress: script })),
    ).rejects.toThrow(/payment key/);
  });
});
