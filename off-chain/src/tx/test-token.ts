// A test reward token for preprod/devnet: mint `amount` units of `name` under
// a native-script policy `sig(owner)` (optionally all[sig(owner),
// before(slot)], so the supply is fixed once that slot passes) and send them
// all to the owner. Like the campaign builders it receives every input as data
// and builds with a provider-less TxBuilder, so it never reads the chain.
import {
  type BuiltTx,
  deserializeAddress,
  mint,
  type NativeScript,
  type NetworkInput,
  output,
  type Protocol,
  resolveNativeScriptHash,
  stringToHex,
  TxBuilder,
  type TxPart,
  type UTxO,
  validity,
} from "@meshsdk/core";

export const TEST_TOKEN_DEFAULT_NAME = "EPOCHTEST";
export const TEST_TOKEN_DEFAULT_AMOUNT = 1_000_000_000n;

const INT64_MAX = 2n ** 63n - 1n;

export interface TestTokenTxInput {
  /** The owner's UTxOs, paying the fee and the minimum ADA. */
  walletUtxos: readonly UTxO[];
  /** The owner's address: receives the tokens and the change, and its
   *  payment key hash is the policy's signer. */
  ownerAddress: string;
  /** UTF-8 asset name, at most 32 bytes. Default "EPOCHTEST". */
  name?: string;
  /** Units to mint, 1..2^63-1. Default 1,000,000,000. */
  amount?: bigint;
  /** Optional time lock: the policy only mints before this slot. */
  beforeSlot?: bigint;
  network: NetworkInput;
  protocolParams: Protocol;
  /** Cost models by Plutus language, V1 first. */
  costModels: number[][];
}

export interface TestTokenTxResult {
  /** The balanced, unsigned transaction (the owner's key must sign it). */
  built: BuiltTx;
  script: NativeScript;
  policyId: string;
  /** Asset name, hex. */
  assetName: string;
  /** policy id ++ asset name. */
  unit: string;
  amount: bigint;
}

/** The test token's policy: `sig(owner)`, time-locked when `beforeSlot` is given. */
export function testTokenPolicy(
  ownerPkh: string,
  beforeSlot?: bigint,
): NativeScript {
  const sig: NativeScript = { type: "sig", keyHash: ownerPkh };
  if (beforeSlot === undefined) return sig;
  return {
    type: "all",
    scripts: [sig, { type: "before", slot: beforeSlot.toString() }],
  };
}

/** Build the unsigned test-token mint transaction offline. */
export async function buildTestTokenTx(
  input: TestTokenTxInput,
): Promise<TestTokenTxResult> {
  const name = input.name ?? TEST_TOKEN_DEFAULT_NAME;
  const amount = input.amount ?? TEST_TOKEN_DEFAULT_AMOUNT;
  const { beforeSlot } = input;

  if (name.length === 0) throw new Error("Token name must not be empty");
  if (new TextEncoder().encode(name).length > 32) {
    throw new Error(`Token name "${name}" is longer than 32 bytes`);
  }
  if (amount <= 0n || amount > INT64_MAX) {
    throw new Error(`Token amount must be in 1..${INT64_MAX}, got ${amount}`);
  }
  if (beforeSlot !== undefined && beforeSlot <= 0n) {
    throw new Error(`beforeSlot must be a positive slot, got ${beforeSlot}`);
  }

  let ownerPkh = "";
  try {
    ownerPkh = deserializeAddress(input.ownerAddress).pubKeyHash;
  } catch {
    // reported below
  }
  if (!/^[0-9a-f]{56}$/.test(ownerPkh)) {
    throw new Error(
      `Owner address ${input.ownerAddress} has no payment key hash`,
    );
  }

  const script = testTokenPolicy(ownerPkh, beforeSlot);
  const policyId = resolveNativeScriptHash(script);
  const assetName = stringToHex(name);
  const unit = policyId + assetName;

  const parts: TxPart[] = [
    mint.native({ script, assets: { [assetName]: amount } }),
    // No lovelace: the builder adds the minimum ADA.
    output({
      address: input.ownerAddress,
      value: { [unit]: amount },
      label: "test-token",
    }),
  ];
  // A `before` lock needs the tx to expire no later than that slot.
  if (beforeSlot !== undefined) {
    parts.push(validity({ invalidHereafter: beforeSlot }));
  }

  const builder = new TxBuilder({
    network: input.network,
    params: input.protocolParams,
    costModels: input.costModels,
  });
  const built = await builder.build(parts, {
    payer: { changeAddress: input.ownerAddress, utxos: input.walletUtxos },
  });
  return { built, script, policyId, assetName, unit, amount };
}
