import {
  cst,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  pubKeyAddress,
  resolveTxHash,
  serializeAddressObj,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";

import { vestingDatumCbor, vestingDatumFor } from "../core/encoding.js";
import { VESTING_SCRIPT_HASH, vestingAddress } from "./campaign.js";
import type { CampaignWallet } from "./createWithWallet.js";
import {
  listVestings,
  VestingError,
  type VestingFetcher,
  vestingDatumFromCbor,
  withdrawWithWallet,
} from "./vesting.js";
import { STALE_INPUTS_TEXT, WalletSyncError } from "./walletSync.js";

// Offline: a fake fetcher serving fabricated vesting UTxOs and a fixed chain
// time (the latest block), a fake CIP-30 wallet. Mesh's local evaluator runs
// the contracts-library vesting validator on every withdrawal built here.

const NETWORK = "preprod" as const;
const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);
const VESTING = vestingAddress(VESTING_SCRIPT_HASH, NETWORK);

const BEN_PKH = "a1".repeat(28);
const BEN = addr(BEN_PKH);
const OTHER_PKH = "b2".repeat(28);
const REWARD = { policyId: "d2".repeat(28), assetName: "45504f4348" };
const UNIT = REWARD.policyId + REWARD.assetName;

const START = 1_760_000_000_000;
const END = START + 1_000_000;
const TOTAL = 1000n;

const datumFor = (pkh: string) =>
  vestingDatumFor({
    beneficiaryPkh: pkh,
    ...REWARD,
    amount: TOTAL,
    startTime: START,
    endTime: END,
  });

// --- A definite-length CBOR re-encoding, as some indexers serve -------------
type Json =
  | { constructor: number; fields: Json[] }
  | { bytes: string }
  | { int: bigint | number }
  | { list: Json[] };
const head = (major: number, n: bigint): string => {
  const m = major << 5;
  const hex = (v: bigint, bytes: number) =>
    v.toString(16).padStart(bytes * 2, "0");
  if (n < 24n) return hex(BigInt(m) + n, 1);
  if (n < 0x100n) return hex(BigInt(m + 24), 1) + hex(n, 1);
  if (n < 0x10000n) return hex(BigInt(m + 25), 1) + hex(n, 2);
  if (n < 0x100000000n) return hex(BigInt(m + 26), 1) + hex(n, 4);
  return hex(BigInt(m + 27), 1) + hex(n, 8);
};
function definite(j: Json): string {
  if ("fields" in j) {
    return (
      head(6, BigInt(121 + j.constructor)) +
      head(4, BigInt(j.fields.length)) +
      j.fields.map(definite).join("")
    );
  }
  if ("list" in j)
    return head(4, BigInt(j.list.length)) + j.list.map(definite).join("");
  if ("bytes" in j) return head(2, BigInt(j.bytes.length / 2)) + j.bytes;
  return head(0, BigInt(j.int));
}
const reEncoded = (pkh: string) =>
  definite({
    constructor: 0,
    fields: [
      { constructor: 0, fields: [{ bytes: pkh }] },
      { constructor: 0, fields: [{ bytes: pkh }] },
      {
        list: [
          {
            constructor: 0,
            fields: [
              { bytes: REWARD.policyId },
              { bytes: REWARD.assetName },
              { int: TOTAL },
            ],
          },
        ],
      },
      { int: START },
      { int: END },
      { int: END + 30 * 86_400_000 },
    ],
  });

function vestingUtxo(
  txHash: string,
  locked: bigint,
  plutusData: string | undefined,
  extra: Partial<UTxO["output"]> = {},
): UTxO {
  return {
    input: { txHash, outputIndex: 0 },
    output: {
      address: VESTING,
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: UNIT, quantity: locked.toString() },
      ],
      plutusData,
      ...extra,
    },
  };
}

const FULL = vestingUtxo(
  "11".repeat(32),
  TOTAL,
  vestingDatumCbor(datumFor(BEN_PKH)),
);
// Already partially withdrawn: 400 taken, 600 left.
const PARTIAL = vestingUtxo(
  "22".repeat(32),
  600n,
  vestingDatumCbor(datumFor(BEN_PKH)),
);
// Re-encoded inline datum, with the indexer's data_hash of other bytes.
const REENCODED = vestingUtxo("33".repeat(32), TOTAL, reEncoded(BEN_PKH), {
  dataHash: "ee".repeat(32),
});
const OTHERS = vestingUtxo(
  "44".repeat(32),
  TOTAL,
  vestingDatumCbor(datumFor(OTHER_PKH)),
);
const NO_DATUM = vestingUtxo("55".repeat(32), TOTAL, undefined);
const JUNK = vestingUtxo("66".repeat(32), TOTAL, "d87980");

const ALL = [OTHERS, NO_DATUM, JUNK, PARTIAL, REENCODED, FULL];
const ref = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;

function fetcher(now: number, utxos: UTxO[] = ALL) {
  const fetched: string[] = [];
  const f: VestingFetcher = {
    fetchAddressUTxOs: async (address: string) => {
      // The indexer's view of the beneficiary's wallet: its confirmed UTxOs.
      if (address === BEN) return WALLET_UTXOS;
      fetched.push(address);
      return utxos;
    },
    get: async (url: string) => {
      if (url !== "blocks/latest") throw new Error(`unexpected GET ${url}`);
      return { time: now / 1000 };
    },
  };
  return { f, fetched };
}

describe("vestingDatumFromCbor", () => {
  it("decodes the library encoding and a re-encoding to the same datum", () => {
    expect(vestingDatumFromCbor(vestingDatumCbor(datumFor(BEN_PKH)))).toEqual(
      datumFor(BEN_PKH),
    );
    expect(vestingDatumFromCbor(reEncoded(BEN_PKH))).toEqual(datumFor(BEN_PKH));
  });

  it("rejects data that is not a VestingDatum", () => {
    expect(() => vestingDatumFromCbor("d87980")).toThrow(
      /^Not a VestingDatum: /,
    );
  });
});

describe("listVestings", () => {
  it("reads the vesting address once and keeps only the wallet's positions", async () => {
    const { f, fetched } = fetcher(START + 250_000);
    const list = await listVestings(f, BEN, { network: NETWORK });
    expect(fetched).toEqual([VESTING]);
    expect(list.map((p) => p.ref)).toEqual(
      [FULL, PARTIAL, REENCODED].map(ref).sort(),
    );
    for (const p of list) {
      expect(p.datum.beneficiary).toEqual({ kind: "key", hash: BEN_PKH });
      expect(p.token).toEqual(REWARD);
      expect(p.unit).toBe(UNIT);
      expect(p.total).toBe(TOTAL);
      expect(p.startTime).toBe(START);
      expect(p.endTime).toBe(END);
      expect(p.recoveryTime).toBe(END + 30 * 86_400_000);
      expect(p.now).toBe(START + 250_000);
    }
  });

  it("returns nothing for a wallet with no position", async () => {
    const { f } = fetcher(START);
    expect(
      await listVestings(f, addr("c3".repeat(28)), { network: NETWORK }),
    ).toEqual([]);
  });

  it("drops the re-encoded datum's mismatching data_hash", async () => {
    const { f } = fetcher(START);
    const list = await listVestings(f, BEN, { network: NETWORK });
    const p = list.find((x) => x.ref === ref(REENCODED));
    expect(p?.utxo.output.dataHash).toBeUndefined();
    expect(p?.utxo.output.plutusData).toBe(REENCODED.output.plutusData);
  });

  const at = async (now: number, u: UTxO) => {
    const { f } = fetcher(now);
    const list = await listVestings(f, BEN, { network: NETWORK });
    const p = list.find((x) => x.ref === ref(u));
    if (!p) throw new Error("position not listed");
    return {
      vested: p.vested,
      withdrawn: p.withdrawn,
      locked: p.locked,
      withdrawable: p.withdrawable,
    };
  };

  it("before start: nothing vested nor withdrawable", async () => {
    expect(await at(START - 60_000, FULL)).toEqual({
      vested: 0n,
      withdrawn: 0n,
      locked: TOTAL,
      withdrawable: 0n,
    });
  });

  it("mid-way: the linear share, floored", async () => {
    expect(await at(START + 250_999, FULL)).toEqual({
      vested: 250n,
      withdrawn: 0n,
      locked: TOTAL,
      withdrawable: 250n,
    });
  });

  it("after end: everything left is withdrawable", async () => {
    expect(await at(END + 1_000, FULL)).toEqual({
      vested: TOTAL,
      withdrawn: 0n,
      locked: TOTAL,
      withdrawable: TOTAL,
    });
  });

  it("already partially withdrawn: only the newly vested part", async () => {
    expect(await at(START + 250_000, PARTIAL)).toEqual({
      vested: 250n,
      withdrawn: 400n,
      locked: 600n,
      withdrawable: 0n,
    });
    expect(await at(START + 500_000, PARTIAL)).toEqual({
      vested: 500n,
      withdrawn: 400n,
      locked: 600n,
      withdrawable: 100n,
    });
    expect(await at(END, PARTIAL)).toEqual({
      vested: TOTAL,
      withdrawn: 400n,
      locked: 600n,
      withdrawable: 600n,
    });
  });

  it("uses the given time instead of the chain's", async () => {
    const { f } = fetcher(START);
    const list = await listVestings(f, BEN, {
      network: NETWORK,
      now: START + 500_000,
    });
    expect(list[0].now).toBe(START + 500_000);
    expect(list[0].vested).toBe(500n);
  });
});

// --- withdrawWithWallet -------------------------------------------------------

const WALLET_UTXOS: UTxO[] = [
  {
    input: { txHash: "77".repeat(32), outputIndex: 0 },
    output: {
      address: BEN,
      amount: [{ unit: "lovelace", quantity: "50000000" }],
    },
  },
];

function wallet(
  calls: {
    signed: string[];
    submitted: string[];
  },
  partials: (boolean | undefined)[] = [],
): CampaignWallet {
  return {
    getUtxos: async () => WALLET_UTXOS,
    getChangeAddress: async () => BEN,
    signTx: async (tx, partial) => {
      calls.signed.push(tx);
      partials.push(partial);
      return `signed:${tx}`;
    },
    submitTx: async (tx) => {
      calls.submitted.push(tx);
      return resolveTxHash(tx.slice("signed:".length));
    },
  };
}

const chainParams = async () => ({
  protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
  costModels: [
    DEFAULT_V1_COST_MODEL_LIST,
    DEFAULT_V2_COST_MODEL_LIST,
    DEFAULT_V3_COST_MODEL_LIST,
  ],
});

function decode(txCbor: string) {
  const body = cst.deserializeTx(txCbor).body();
  return {
    inputs: body
      .inputs()
      .values()
      .map((i) => `${i.transactionId().toString()}#${Number(i.index())}`),
    outputs: body.outputs().map((o) => {
      let tokens = 0n;
      for (const [id, q] of o.amount().multiasset() ?? new Map()) {
        if (id.toString() === UNIT) tokens += q;
      }
      return {
        address: o.address().toBech32(),
        tokens,
        datum: o.datum()?.asInlineData()?.toCbor(),
      };
    }),
    signers: (body.requiredSigners()?.values() ?? []).map((s) =>
      s.toCbor().slice(-56),
    ),
  };
}

async function withdraw(
  now: number,
  u: UTxO,
  over: Partial<CampaignWallet> = {},
) {
  const calls = { signed: [] as string[], submitted: [] as string[] };
  const partials: (boolean | undefined)[] = [];
  const { f } = fetcher(now);
  const run = withdrawWithWallet({
    wallet: { ...wallet(calls, partials), ...over },
    fetcher: f,
    fetchChainParams: chainParams,
    walletSync: { sleep: async () => {} },
    network: NETWORK,
    utxo: u.input,
  });
  return { calls, partials, run };
}

describe("withdrawWithWallet", () => {
  it("mid-way: withdraws the vested share with claimParts and re-locks the rest", async () => {
    const { calls, partials, run } = await withdraw(START + 250_000, FULL);
    const result = await run;
    expect(calls.signed).toHaveLength(1);
    // The withdrawal spends the vesting script UTxO, which the wallet holds
    // no key for: a CIP-30 wallet refuses a full sign (ProofGeneration error).
    expect(partials).toEqual([true]);
    expect(calls.submitted).toEqual([`signed:${calls.signed[0]}`]);
    expect(result.txHash).toBe(resolveTxHash(calls.signed[0]));
    expect(result.withdrawn).toBe(250n);
    expect(result.remaining).toBe(750n);
    expect(result.unit).toBe(UNIT);
    const tx = decode(calls.signed[0]);
    expect(tx.inputs).toContain(ref(FULL));
    expect(tx.signers).toEqual([BEN_PKH]);
    const toScript = tx.outputs.filter((o) => o.address === VESTING);
    expect(toScript).toHaveLength(1);
    expect(toScript[0].tokens).toBe(750n);
    expect(toScript[0].datum).toBe(vestingDatumCbor(datumFor(BEN_PKH)));
    expect(
      tx.outputs
        .filter((o) => o.address === BEN)
        .reduce((s, o) => s + o.tokens, 0n),
    ).toBe(250n);
  });

  it("after end: withdraws everything, no continuing output", async () => {
    const { calls, run } = await withdraw(END + 1_000, FULL);
    const result = await run;
    expect(result.withdrawn).toBe(TOTAL);
    expect(result.remaining).toBe(0n);
    const tx = decode(calls.signed[0]);
    expect(tx.outputs.filter((o) => o.address === VESTING)).toEqual([]);
  });

  it("already partially withdrawn: takes only the newly vested part", async () => {
    const { calls, run } = await withdraw(START + 500_000, PARTIAL);
    const result = await run;
    expect(result.withdrawn).toBe(100n);
    expect(result.remaining).toBe(500n);
    const tx = decode(calls.signed[0]);
    expect(tx.outputs.find((o) => o.address === VESTING)?.tokens).toBe(500n);
  });

  it("spends a position whose inline datum the indexer re-encoded", async () => {
    const { run } = await withdraw(START + 250_000, REENCODED);
    expect((await run).withdrawn).toBe(250n);
  });

  it("signs nothing when nothing is withdrawable yet", async () => {
    const { calls, run } = await withdraw(START - 60_000, FULL);
    const err = await run.catch((e) => e);
    expect(err).toBeInstanceOf(VestingError);
    expect(err.code).toBe("nothing-to-withdraw");
    expect(err.message).toBe(
      "Nothing to withdraw yet: this position starts vesting at 2025-10-09T08:53:20.000Z.",
    );
    expect(calls).toEqual({ signed: [], submitted: [] });
  });

  it("signs nothing when everything vested was already withdrawn", async () => {
    const { calls, run } = await withdraw(START + 250_000, PARTIAL);
    const err = await run.catch((e) => e);
    expect(err).toBeInstanceOf(VestingError);
    expect(err.code).toBe("nothing-to-withdraw");
    expect(err.message).toBe(
      "Nothing to withdraw now: everything released so far has already been withdrawn.",
    );
    expect(calls).toEqual({ signed: [], submitted: [] });
  });

  it("says wallet-not-synced without signing when the wallet offers only phantom UTxOs", async () => {
    const phantom: UTxO = {
      ...WALLET_UTXOS[0],
      input: { txHash: "99".repeat(32), outputIndex: 1 },
    };
    const { calls, run } = await withdraw(START + 250_000, FULL, {
      getUtxos: async () => [phantom],
    });
    const err = await run.catch((e) => e);
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("wallet-not-synced");
    expect(calls).toEqual({ signed: [], submitted: [] });
  });

  it("turns the node's BadInputsUTxO into stale-inputs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const submitted: string[] = [];
    const { run } = await withdraw(START + 250_000, FULL, {
      submitTx: async (tx) => {
        submitted.push(tx);
        throw new Error(
          `ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (NonEmptySet (fromList [TxIn (TxId {unTxId = SafeHash "38341c${"ab".repeat(29)}"}) (TxIx {unTxIx = 2})]))))`,
        );
      },
    });
    const err = await run.catch((e) => e);
    warn.mockRestore();
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("stale-inputs");
    expect(err.message).toBe(STALE_INPUTS_TEXT);
    expect(submitted).toHaveLength(1);
  });

  it("refuses another beneficiary's position without signing", async () => {
    const { calls, run } = await withdraw(END, OTHERS);
    const err = await run.catch((e) => e);
    expect(err).toBeInstanceOf(VestingError);
    expect(err.code).toBe("not-found");
    expect(err.message).toBe(
      `Vesting position ${ref(OTHERS)} is not one of this wallet's (it may have been fully withdrawn already).`,
    );
    expect(calls).toEqual({ signed: [], submitted: [] });
  });
});
