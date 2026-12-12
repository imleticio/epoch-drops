// Vesting positions and their withdrawal (spec/epoch-drop.md "Transactions",
// issue #14). A Claim locks a beneficiary's allocation in a contracts-library
// linear vesting UTxO; withdrawing from it is fully governed by the library's
// vesting validator, so this module only reads the positions and calls the
// library's own `claimParts` builder. The released amount is the library's
// schedule (`requiredRemainder`, mirroring the on-chain `vested_quantity`).
// Browser-safe: the chain is reached only through the injected fetcher,
// `fetchChainParams` and submitter.
import {
  type Credential,
  claimParts,
  requiredRemainder,
  type VestedAsset,
  type VestingDatum,
  vestedQuantity,
  vestingDatumToData,
} from "@contracts-library/meshjs";
import {
  deserializeAddress,
  deserializeDatum,
  type IFetcher,
  type ISubmitter,
  minCoin,
  type NetworkInput,
  output,
  type Protocol,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";

import {
  quantityOf,
  VESTING_SCRIPT_HASH,
  vestingAddress,
  withInlineDatumOnly,
} from "./campaign.js";
import { type ChainParams, chainTime } from "./chain.js";
import type { CampaignWallet } from "./createWithWallet.js";
import {
  confirmedWalletUtxos,
  submitSigned,
  type WalletSyncOptions,
} from "./walletSync.js";

// --- VestingDatum decoder ----------------------------------------------------

type Json =
  | { constructor: bigint | number; fields: Json[] }
  | { bytes: string }
  | { int: bigint | number }
  | { list: Json[] };

const WHAT = "VestingDatum";

function fail(why: string): never {
  throw new Error(`Not a ${WHAT}: ${why}`);
}

function fieldsOf(j: Json, count: number): { index: number; fields: Json[] } {
  // Not `"constructor" in j`: every object inherits a `constructor` property.
  if (!("fields" in j)) fail("expected a constructor");
  if (j.fields.length !== count) {
    fail(`expected ${count} fields, got ${j.fields.length}`);
  }
  return { index: Number(j.constructor), fields: j.fields };
}

function bytesOf(j: Json): string {
  if (!("bytes" in j)) fail("expected bytes");
  return j.bytes.toLowerCase();
}

function intOf(j: Json): bigint {
  if (!("int" in j)) fail("expected an integer");
  return BigInt(j.int);
}

function timeOf(j: Json): number {
  const n = intOf(j);
  if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER)) {
    fail(`time ${n} is not a safe POSIX ms value`);
  }
  return Number(n);
}

function credentialOf(j: Json): Credential {
  const c = fieldsOf(j, 1);
  const hash = bytesOf(c.fields[0]);
  if (c.index === 0) return { kind: "key", hash };
  if (c.index === 1) return { kind: "script", hash };
  return fail(`credential constructor ${c.index}`);
}

function vestedAssetOf(j: Json): VestedAsset {
  const c = fieldsOf(j, 3);
  if (c.index !== 0) fail(`VestedAsset constructor ${c.index}`);
  return {
    policyId: bytesOf(c.fields[0]),
    assetName: bytesOf(c.fields[1]),
    total: intOf(c.fields[2]),
  };
}

/**
 * Decode the contracts-library `VestingDatum` from CBOR hex. Any encoding of
 * the same Data decodes to the same datum (indexers may serve an inline datum
 * re-encoded), and `vestingDatumToData` of the result is the datum as Data.
 */
export function vestingDatumFromCbor(cbor: string): VestingDatum {
  let j: Json;
  try {
    j = deserializeDatum<Json>(cbor);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const c = fieldsOf(j, 6);
  if (c.index !== 0) fail(`constructor ${c.index}`);
  const [beneficiary, locker, vesting, start, end, recovery] = c.fields;
  if (!("list" in vesting)) fail("vesting must be a list");
  return {
    beneficiary: credentialOf(beneficiary),
    locker: credentialOf(locker),
    vesting: vesting.list.map(vestedAssetOf),
    startTime: timeOf(start),
    endTime: timeOf(end),
    recoveryTime: timeOf(recovery),
  };
}

// --- Positions ---------------------------------------------------------------

/** What listVestings reads: a Mesh provider (e.g. BlockfrostProvider) fits. */
export type VestingFetcher = Pick<IFetcher, "fetchAddressUTxOs" | "get">;

export interface ListVestingsOptions {
  network: NetworkInput;
  /** POSIX ms to compute the schedule at; the latest block's time by default. */
  now?: number;
  /** The vesting script hash; VESTING_SCRIPT_HASH by default. */
  vestingHash?: string;
}

/**
 * One vesting UTxO of the beneficiary: a single native token vesting
 * linearly from `startTime` to `endTime` (the positions Claims create).
 */
export interface VestingPosition {
  /** The UTxO, ready for `claimParts` (an inline datum's data hash dropped). */
  utxo: UTxO;
  /** `txHash#outputIndex`. */
  ref: string;
  datum: VestingDatum;
  token: { policyId: string; assetName: string };
  /** policyId ++ assetName. */
  unit: string;
  /** The original total vested over the schedule. */
  total: bigint;
  /** POSIX ms. */
  startTime: number;
  endTime: number;
  recoveryTime: number;
  /** The time the amounts below are computed at, POSIX ms. */
  now: number;
  /** Released by the schedule at `now` (withdrawn or not). */
  vested: bigint;
  /** Already withdrawn: total minus what the UTxO still holds. */
  withdrawn: bigint;
  /** Still held by the UTxO. */
  locked: bigint;
  /** What a withdrawal at `now` takes: `locked` minus the required remainder. */
  withdrawable: bigint;
}

const utxoRef = (u: { txHash: string; outputIndex: number }) =>
  `${u.txHash}#${u.outputIndex}`;

/** The beneficiary's position in `raw`, or undefined when it is not one. */
function positionOf(
  raw: UTxO,
  beneficiaryPkh: string,
  now: number,
): VestingPosition | undefined {
  const utxo = withInlineDatumOnly(raw);
  const cbor = utxo.output.plutusData;
  if (cbor === undefined || cbor === "") return undefined;
  let datum: VestingDatum;
  try {
    datum = vestingDatumFromCbor(cbor);
  } catch {
    return undefined; // Anyone can send anything to the script address.
  }
  if (
    datum.beneficiary.kind !== "key" ||
    datum.beneficiary.hash !== beneficiaryPkh ||
    datum.vesting.length !== 1 ||
    datum.vesting[0].policyId === "" ||
    datum.startTime >= datum.endTime
  ) {
    return undefined;
  }
  const [asset] = datum.vesting;
  const unit = asset.policyId + asset.assetName;
  const locked = quantityOf([utxo], unit);
  const remainder =
    requiredRemainder(datum, now).find((a) => a.policyId + a.assetName === unit)
      ?.total ?? 0n;
  const withdrawable = locked > remainder ? locked - remainder : 0n;
  return {
    utxo,
    ref: utxoRef(utxo.input),
    datum,
    token: { policyId: asset.policyId, assetName: asset.assetName },
    unit,
    total: asset.total,
    startTime: datum.startTime,
    endTime: datum.endTime,
    recoveryTime: datum.recoveryTime,
    now,
    vested: vestedQuantity(asset.total, datum.startTime, datum.endTime, now),
    withdrawn: asset.total > locked ? asset.total - locked : 0n,
    locked,
    withdrawable,
  };
}

/**
 * The vesting UTxOs at the vesting script address whose beneficiary is the
 * payment key of `beneficiaryAddress`, with what has been released and what
 * can be withdrawn now, sorted by output reference.
 */
export async function listVestings(
  fetcher: VestingFetcher,
  beneficiaryAddress: string,
  options: ListVestingsOptions,
): Promise<VestingPosition[]> {
  const pkh = deserializeAddress(beneficiaryAddress).pubKeyHash;
  if (!pkh) {
    throw new Error(`${beneficiaryAddress} has no payment key`);
  }
  const address = vestingAddress(
    options.vestingHash ?? VESTING_SCRIPT_HASH,
    options.network,
  );
  const [utxos, now] = await Promise.all([
    fetcher.fetchAddressUTxOs(address),
    // chainTime only calls `get("blocks/latest")`.
    options.now ?? chainTime(fetcher as IFetcher),
  ]);
  return utxos
    .map((u) => positionOf(u, pkh, now))
    .filter((p): p is VestingPosition => p !== undefined)
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
}

// --- Withdrawal --------------------------------------------------------------

export type VestingErrorCode = "not-found" | "nothing-to-withdraw";

/** A withdrawal refused for a reason the user should read as is. */
export class VestingError extends Error {
  constructor(
    readonly code: VestingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "VestingError";
  }
}

/** The library's own floor for the continuing output's ada. */
const LIBRARY_MIN_UTXO_LOVELACE = 1_500_000n;

/**
 * The ada the continuing output needs (`claimParts`' `minUtxoLovelace`): the
 * library's 1.5 ada floor is too low for a token plus the inline datum. The
 * validator permits extra ada in it (contracts-library vesting spec §7).
 */
function continuingMinLovelace(
  position: VestingPosition,
  protocolParams: Protocol,
): bigint {
  const remaining = position.locked - position.withdrawable;
  if (remaining === 0n) return LIBRARY_MIN_UTXO_LOVELACE;
  const needed = minCoin(
    output({
      address: position.utxo.output.address,
      value: {
        lovelace: LIBRARY_MIN_UTXO_LOVELACE,
        [position.unit]: remaining,
      },
      datum: { type: "inline", data: vestingDatumToData(position.datum) },
    }),
    protocolParams,
  );
  return needed > LIBRARY_MIN_UTXO_LOVELACE
    ? needed
    : LIBRARY_MIN_UTXO_LOVELACE;
}

export interface WithdrawWithWalletInput {
  /** The beneficiary's wallet: it signs, pays the fee and receives the tokens. */
  wallet: CampaignWallet;
  /** Reads the vesting address and the chain time. */
  fetcher: VestingFetcher;
  /** Protocol parameters and cost models, e.g. `() => fetchChainParams(provider, network)`. */
  fetchChainParams: () => Promise<ChainParams>;
  network: NetworkInput;
  /** The vesting UTxO to withdraw from (a listed position's `utxo.input`). */
  utxo: { txHash: string; outputIndex: number };
  /** The beneficiary address; the wallet's change address by default. */
  beneficiary?: string;
  /** Submits in place of the wallet (e.g. the provider). */
  submitter?: ISubmitter;
  /** Indexer re-reads and timeout of the wallet UTxO check (walletSync.ts). */
  walletSync?: WalletSyncOptions;
  /** The vesting script hash; VESTING_SCRIPT_HASH by default. */
  vestingHash?: string;
}

export interface WithdrawWithWalletResult {
  txHash: string;
  unit: string;
  /** Tokens sent to the wallet. */
  withdrawn: bigint;
  /** Tokens left locked in the continuing vesting UTxO (0: none). */
  remaining: bigint;
  /** The position as read before the withdrawal. */
  position: VestingPosition;
}

/**
 * Withdraw what a position has released, with the contracts-library's
 * `claimParts`: re-read the position at the current chain time, build the
 * withdrawal offline (Mesh's evaluator runs the vesting validator), have the
 * wallet sign it and submit it. Nothing is signed when the position is not
 * the wallet's, nothing is withdrawable, or the wallet offers no UTxO
 * confirmed on chain (WalletSyncError). A node rejection for spent inputs is
 * a WalletSyncError("stale-inputs").
 */
export async function withdrawWithWallet(
  input: WithdrawWithWalletInput,
): Promise<WithdrawWithWalletResult> {
  const { wallet } = input;
  const beneficiary = input.beneficiary ?? (await wallet.getChangeAddress());
  const wanted = utxoRef(input.utxo);
  const position = (
    await listVestings(input.fetcher, beneficiary, {
      network: input.network,
      vestingHash: input.vestingHash,
    })
  ).find((p) => p.ref === wanted);
  if (position === undefined) {
    throw new VestingError(
      "not-found",
      `Vesting position ${wanted} is not one of this wallet's (it may have been fully withdrawn already).`,
    );
  }
  if (position.withdrawable === 0n) {
    throw new VestingError(
      "nothing-to-withdraw",
      position.now <= position.startTime
        ? `Nothing to withdraw yet: this position starts vesting at ${new Date(position.startTime).toISOString()}.`
        : "Nothing to withdraw now: everything released so far has already been withdrawn.",
    );
  }

  const changeAddress = await wallet.getChangeAddress();
  const [walletUtxos, chain] = await Promise.all([
    confirmedWalletUtxos({
      ...input.walletSync,
      wallet,
      fetchAddressUtxos: (a) => input.fetcher.fetchAddressUTxOs(a),
      changeAddress,
    }),
    input.fetchChainParams(),
  ]);
  const built = await new TxBuilder({
    network: input.network,
    params: chain.protocolParams,
    costModels: chain.costModels,
  }).build(
    claimParts({
      vestingUtxo: position.utxo,
      datum: position.datum,
      validFrom: position.now,
      minUtxoLovelace: continuingMinLovelace(position, chain.protocolParams),
    }),
    { payer: { changeAddress, utxos: walletUtxos } },
  );
  // Partial sign: the tx spends a script UTxO the wallet has no key for, and
  // a CIP-30 wallet refuses a full sign of it. Mesh's BrowserWallet merges
  // the wallet's witnesses into the tx, so the result is ready to submit.
  const signed = await wallet.signTx(built.tx, true);
  const txHash = await submitSigned(input.submitter ?? wallet, signed);
  return {
    txHash,
    unit: position.unit,
    withdrawn: position.withdrawable,
    remaining: position.locked - position.withdrawable,
    position,
  };
}
