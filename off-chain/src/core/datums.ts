// Plutus Data encodings of the campaign validator's datum and redeemers
// (spec/epoch-drop.md "Datum" and "Redeemers"). Part of the pure core: no I/O,
// no chain access. The layout follows Aiken v1.1 / stdlib v4.0.0 (Plutus V3):
//   CampaignDatum = Constr 0 [owner, [policy, name], merkle_root, total_leaves,
//                             claimed, vesting_start, vesting_end, claim_deadline]
//     (an Aiken tuple `(PolicyId, AssetName)` is a Data *list*, not a Constr)
//   OutputReference = Constr 0 [transaction_id, output_index]
//   MintAction  = Create { seed } -> Constr 0 [OutputReference] | Burn -> Constr 1 []
//   SpendAction = Claim { index, beneficiary, amount, proof } -> Constr 0 [int, bytes, int, [bytes]]
//               | Close -> Constr 1 []
import {
  type Data,
  deserializeDatum,
  mConStr0,
  mConStr1,
  serializeData,
} from "@meshsdk/core";

import {
  bytesToHex,
  hexToBytes,
  nftName,
  setBit,
  testBit,
} from "./encoding.js";

/** Most beneficiaries a campaign may have (spec "MVP limit"). */
export const MAX_TOTAL_LEAVES = 4096;

/** A UTxO reference: the Create seed. */
export interface OutputRef {
  txHash: string;
  outputIndex: number;
}

/** Everything the creator chooses; `claimed` is derived. Byte strings are hex, times POSIX ms. */
export interface CampaignTerms {
  owner: string;
  rewardToken: { policyId: string; assetName: string };
  merkleRoot: string;
  totalLeaves: number;
  vestingStart: number;
  vestingEnd: number;
  claimDeadline: number;
}

/** The campaign UTxO's inline datum, fields in spec order. `claimed` is the hex bitmap. */
export interface CampaignDatum extends CampaignTerms {
  claimed: string;
}

export type MintAction = { kind: "Create"; seed: OutputRef } | { kind: "Burn" };

export type SpendAction =
  | {
      kind: "Claim";
      index: number;
      beneficiary: string;
      amount: bigint;
      proof: string[];
    }
  | { kind: "Close" };

// --- Encoders ---------------------------------------------------------------

export function campaignDatumToData(d: CampaignDatum): Data {
  return mConStr0([
    d.owner,
    [d.rewardToken.policyId, d.rewardToken.assetName],
    d.merkleRoot,
    d.totalLeaves,
    d.claimed,
    d.vestingStart,
    d.vestingEnd,
    d.claimDeadline,
  ]);
}

export function campaignDatumCbor(d: CampaignDatum): string {
  return serializeData(campaignDatumToData(d));
}

/** Throws unless the seed can name an NFT (32-byte tx id, 2-byte output index). */
function assertSeed(seed: OutputRef): void {
  nftName(seed.txHash, seed.outputIndex);
}

export function mintActionToData(a: MintAction): Data {
  if (a.kind === "Burn") return mConStr1([]);
  assertSeed(a.seed);
  return mConStr0([mConStr0([a.seed.txHash, a.seed.outputIndex])]);
}

export function mintActionCbor(a: MintAction): string {
  return serializeData(mintActionToData(a));
}

export function spendActionToData(a: SpendAction): Data {
  if (a.kind === "Close") return mConStr1([]);
  return mConStr0([a.index, a.beneficiary, a.amount, a.proof]);
}

export function spendActionCbor(a: SpendAction): string {
  return serializeData(spendActionToData(a));
}

// --- Decoders (from CBOR hex, e.g. an inline datum or a redeemer) ------------

type Json =
  | { constructor: bigint | number; fields: Json[] }
  | { bytes: string }
  | { int: bigint | number }
  | { list: Json[] };

function fail(what: string, why: string): never {
  throw new Error(`Not a ${what}: ${why}`);
}

function constr(j: Json, what: string): { index: number; fields: Json[] } {
  // Not `"constructor" in j`: every object inherits a `constructor` property.
  if (!("fields" in j)) fail(what, "expected a constructor");
  return { index: Number(j.constructor), fields: j.fields };
}

function fields(j: Json, what: string, index: number, count: number): Json[] {
  const c = constr(j, what);
  if (c.index !== index || c.fields.length !== count) {
    fail(
      what,
      `expected Constr ${index} with ${count} fields, got Constr ${c.index} with ${c.fields.length}`,
    );
  }
  return c.fields;
}

function bytes(j: Json, what: string): string {
  if (!("bytes" in j)) fail(what, "expected bytes");
  return j.bytes.toLowerCase();
}

function bigInt(j: Json, what: string): bigint {
  if (!("int" in j)) fail(what, "expected an integer");
  return BigInt(j.int);
}

function safeInt(j: Json, what: string): number {
  const n = bigInt(j, what);
  if (
    n > BigInt(Number.MAX_SAFE_INTEGER) ||
    n < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    fail(what, `integer ${n} is not a safe number`);
  }
  return Number(n);
}

function list(j: Json, what: string): Json[] {
  if (!("list" in j)) fail(what, "expected a list");
  return j.list;
}

export function campaignDatumFromCbor(cbor: string): CampaignDatum {
  const what = "CampaignDatum";
  const f = fields(deserializeDatum<Json>(cbor), what, 0, 8);
  const token = list(f[1], what);
  if (token.length !== 2) fail(what, "reward_token must be a 2-element tuple");
  return {
    owner: bytes(f[0], what),
    rewardToken: {
      policyId: bytes(token[0], what),
      assetName: bytes(token[1], what),
    },
    merkleRoot: bytes(f[2], what),
    totalLeaves: safeInt(f[3], what),
    claimed: bytes(f[4], what),
    vestingStart: safeInt(f[5], what),
    vestingEnd: safeInt(f[6], what),
    claimDeadline: safeInt(f[7], what),
  };
}

export function mintActionFromCbor(cbor: string): MintAction {
  const what = "MintAction";
  const j = deserializeDatum<Json>(cbor);
  switch (constr(j, what).index) {
    case 0: {
      const ref = fields(fields(j, what, 0, 1)[0], "OutputReference", 0, 2);
      return {
        kind: "Create",
        seed: {
          txHash: bytes(ref[0], what),
          outputIndex: safeInt(ref[1], what),
        },
      };
    }
    case 1:
      fields(j, what, 1, 0);
      return { kind: "Burn" };
    default:
      return fail(what, `unknown constructor ${constr(j, what).index}`);
  }
}

export function spendActionFromCbor(cbor: string): SpendAction {
  const what = "SpendAction";
  const j = deserializeDatum<Json>(cbor);
  switch (constr(j, what).index) {
    case 0: {
      const f = fields(j, what, 0, 4);
      return {
        kind: "Claim",
        index: safeInt(f[0], what),
        beneficiary: bytes(f[1], what),
        amount: bigInt(f[2], what),
        proof: list(f[3], what).map((p) => bytes(p, what)),
      };
    }
    case 1:
      fields(j, what, 1, 0);
      return { kind: "Close" };
    default:
      return fail(what, `unknown constructor ${constr(j, what).index}`);
  }
}

// --- Datum rules (spec "mint — Create" and "spend — Claim") -------------------

function byteLength(hex: string): number {
  return hexToBytes(hex).length;
}

function assertBytes(hex: string, size: number, what: string): void {
  const n = byteLength(hex);
  if (n !== size) throw new Error(`${what} must be ${size} bytes, got ${n}`);
}

/**
 * The datum a Create must lock: the creator's terms plus an all-zero bitmap of
 * `ceil(total_leaves / 8)` bytes. Throws on any rule Create enforces on the
 * datum (t03): `0 < total_leaves <= 4096`, 32-byte `merkle_root`,
 * `vesting_start < vesting_end`, reward token not ADA.
 */
export function initialCampaignDatum(terms: CampaignTerms): CampaignDatum {
  const n = terms.totalLeaves;
  if (!Number.isInteger(n) || n < 1 || n > MAX_TOTAL_LEAVES) {
    throw new Error(
      `total_leaves must be an integer in 1..${MAX_TOTAL_LEAVES}, got ${n}`,
    );
  }
  assertBytes(terms.owner, 28, "owner");
  if (terms.rewardToken.policyId === "")
    throw new Error("reward_token must not be ADA");
  assertBytes(terms.rewardToken.policyId, 28, "reward_token policy id");
  assertBytes(terms.merkleRoot, 32, "merkle_root");
  if (!(terms.vestingStart < terms.vestingEnd)) {
    throw new Error(
      `vesting_start (${terms.vestingStart}) must be before vesting_end (${terms.vestingEnd})`,
    );
  }
  return { ...terms, claimed: bytesToHex(new Uint8Array(Math.ceil(n / 8))) };
}

/**
 * The Claim continuation datum: identical to `datum` except that bit `index`
 * of `claimed` becomes 1 (t11). Throws if `index` is outside
 * `0..total_leaves-1` or has already claimed (t05).
 */
export function claimedDatum(
  datum: CampaignDatum,
  index: number,
): CampaignDatum {
  const n = datum.totalLeaves;
  const bm = hexToBytes(datum.claimed);
  const size = Math.ceil(n / 8);
  if (bm.length !== size) {
    throw new Error(
      `claimed bitmap must be ${size} bytes for ${n} leaves, got ${bm.length}`,
    );
  }
  if (!Number.isInteger(index) || index < 0 || index >= n) {
    throw new Error(`index ${index} is out of range 0..${n - 1}`);
  }
  if (testBit(bm, index)) throw new Error(`index ${index} has already claimed`);
  return { ...datum, claimed: bytesToHex(setBit(bm, index)) };
}
