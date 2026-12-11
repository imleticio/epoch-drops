// The parameterised `campaign` validator (spec/epoch-drop.md "Validators"):
// one script with a `mint` and a `spend` handler, so the NFT policy id is the
// script hash, which is also the payment credential of the campaign address.
// Pure: no provider, wallet or I/O.
import {
  applyParamsToScript,
  type Data,
  deserializeAddress,
  mPubKeyAddress,
  mScriptAddress,
  type NetworkInput,
  networkConfig,
  type PlutusScript,
  resolveScriptHash,
  scriptAddress,
  serializeAddressObj,
  serializePlutusScript,
  type UTxO,
} from "@meshsdk/core";

import { requireCampaignCompiledCode } from "../blueprint.js";
import { LANGUAGE_VERSION } from "../contract.js";
import { type CampaignDatum, campaignDatumFromCbor } from "../core/datums.js";

/** The platform fee in basis points: 0.5% (spec "Parameters"). */
export const CAMPAIGN_FEE_BPS = 50;

/**
 * Script hash of the contracts-library v0.2.0 linear vesting validator
 * (spec "Parameters"; identical in v0.1.0).
 */
export const VESTING_SCRIPT_HASH =
  "22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1";

/** The `campaign` validator parameters, in blueprint order. */
export interface CampaignParams {
  /** Bech32 address that receives the creation fee (`platform`). */
  platform: string;
  /** Fee in basis points (`fee_bps`); `CAMPAIGN_FEE_BPS` in production. */
  feeBps: number;
  /** Linear vesting script hash (`vesting_hash`); `VESTING_SCRIPT_HASH`. */
  vestingHash: string;
}

/** The applied script and what derives from it on one network. */
export interface CampaignScript {
  script: PlutusScript;
  /** Policy id of the campaign NFTs = the script hash. */
  policyId: string;
  /** Campaign address: payment credential `Script(policyId)`, no stake part. */
  address: string;
}

/** `ceil(total * fee_bps / 10000)`, as the validator computes it (T1). */
export function campaignFee(total: bigint, feeBps: number): bigint {
  if (!Number.isSafeInteger(feeBps) || feeBps < 0) {
    throw new Error(`fee_bps must be a non-negative integer, got ${feeBps}`);
  }
  if (total < 0n) throw new Error(`total must not be negative, got ${total}`);
  return (total * BigInt(feeBps) + 9999n) / 10000n;
}

/**
 * The Plutus Data of a bech32 address, as an Aiken `Address`:
 * `Constr 0 [payment credential, Option<staking credential>]`. Only key or
 * script payment credentials with an optional inline stake credential; pointer
 * addresses are rejected.
 */
export function addressToData(address: string): Data {
  const a = deserializeAddress(address);
  const stake = a.stakeCredentialHash || a.stakeScriptCredentialHash;
  const stakeIsScript = !a.stakeCredentialHash && !!a.stakeScriptCredentialHash;
  const stakeArg = stake === "" ? undefined : stake;
  if (a.pubKeyHash)
    return mPubKeyAddress(a.pubKeyHash, stakeArg, stakeIsScript);
  if (a.scriptHash)
    return mScriptAddress(a.scriptHash, stakeArg, stakeIsScript);
  throw new Error(`Address ${address} has no payment credential`);
}

function assertHash(hex: string, what: string): void {
  if (!/^[0-9a-f]{56}$/.test(hex)) {
    throw new Error(`${what} must be a 28-byte hex hash, got "${hex}"`);
  }
}

/**
 * Apply `(platform, fee_bps, vesting_hash)` to the bundled `campaign`
 * validator. Throws if the blueprint lacks it (build the on-chain component).
 */
export function campaignScript(
  params: CampaignParams,
  network: NetworkInput,
): CampaignScript {
  campaignFee(0n, params.feeBps);
  assertHash(params.vestingHash, "vesting_hash");
  const code = applyParamsToScript(requireCampaignCompiledCode(), [
    addressToData(params.platform),
    params.feeBps,
    params.vestingHash,
  ]);
  const script: PlutusScript = { code, version: LANGUAGE_VERSION };
  const { networkId } = networkConfig(network);
  return {
    script,
    policyId: resolveScriptHash(code, LANGUAGE_VERSION),
    address: serializePlutusScript(script, undefined, networkId).address,
  };
}

/**
 * The vesting address a Claim pays: payment credential `Script(vestingHash)`
 * and no stake credential (T15).
 */
export function vestingAddress(
  vestingHash: string,
  network: NetworkInput,
): string {
  assertHash(vestingHash, "vesting_hash");
  const { networkId } = networkConfig(network);
  return serializeAddressObj(scriptAddress(vestingHash), networkId);
}

const utxoRef = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;

/** Total quantity of `unit` held by `utxos`. */
export function quantityOf(utxos: readonly UTxO[], unit: string): bigint {
  let sum = 0n;
  for (const u of utxos) {
    for (const a of u.output.amount) {
      if (a.unit === unit) sum += BigInt(a.quantity);
    }
  }
  return sum;
}

/**
 * The UTxO with an inline datum described by its `plutusData` alone. A
 * Blockfrost-compatible indexer serves an inline datum as both `inline_datum`
 * and `data_hash`, and some (Yaci Store) serve bytes that are a re-encoding of
 * the ones `data_hash` hashes, so Mesh refuses the UTxO ("its dataHash ... is
 * not the hash of its plutusData"). For an inline datum the hash is redundant:
 * the ledger hands the script the decoded datum, which any encoding of the
 * same Data gives, and the transaction never carries the datum bytes. UTxOs
 * without `plutusData` are returned unchanged.
 */
export function withInlineDatumOnly(utxo: UTxO): UTxO {
  const { plutusData, dataHash, ...rest } = utxo.output;
  if (plutusData === undefined || plutusData === "" || dataHash === undefined)
    return utxo;
  return { input: utxo.input, output: { ...rest, plutusData } };
}

/**
 * The live campaign UTxO: the one at a `Script(policyId)` address that holds
 * the campaign NFT `policyId ++ nftName`. Anyone can send UTxOs (even with a
 * copy of the datum) to the campaign address, so every UTxO without the NFT
 * is ignored (spec "Proof distribution").
 */
export function findCampaignUtxo(
  utxos: readonly UTxO[],
  policyId: string,
  nftName: string,
): UTxO {
  const unit = policyId + nftName;
  const holders = utxos.filter(
    (u) =>
      quantityOf([u], unit) === 1n &&
      deserializeAddress(u.output.address).scriptHash === policyId,
  );
  const refs = new Set(holders.map(utxoRef));
  if (refs.size === 0) {
    throw new Error(`No UTxO holds the campaign NFT ${unit}`);
  }
  if (refs.size > 1) {
    throw new Error(
      `Several UTxOs claim to hold the campaign NFT ${unit}: ${[...refs].join(", ")}`,
    );
  }
  return withInlineDatumOnly(holders[0]);
}

/** The inline `CampaignDatum` of a campaign UTxO. */
export function campaignDatumOf(utxo: UTxO): CampaignDatum {
  const cbor = utxo.output.plutusData;
  if (cbor === undefined || cbor === "") {
    throw new Error(`Campaign UTxO ${utxoRef(utxo)} has no inline datum`);
  }
  return campaignDatumFromCbor(cbor);
}
