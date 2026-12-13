import { existsSync } from "node:fs";
import type { VestingDatum } from "@contracts-library/meshjs";
import {
  type Budget,
  type BuiltTx,
  deserializeAddress,
  guard,
  MeshWallet,
  minCoin,
  mint,
  type NativeScript,
  type NetworkInput,
  output,
  resolveNativeScriptHash,
  scriptAddress,
  serializeAddressObj,
  spend,
  stringToHex,
  TxBuilder,
  type TxPart,
  type UTxO,
  validity,
  YaciProvider,
} from "@meshsdk/core";
import { config as loadDotenv } from "dotenv";
import { beforeAll, describe, expect, it } from "vitest";

import { hasCampaignValidator } from "./blueprint.js";
import { parseCsv } from "./core/csv.js";
import {
  type CampaignDatum,
  campaignDatumToData,
  mintActionToData,
  type SpendAction,
  spendActionToData,
} from "./core/datums.js";
import { buildCampaign, type ClaimProof } from "./core/merkle.js";
import {
  fetchChainParams,
  resolveNetwork,
  waitForTx,
  waitUntil,
} from "./node.js";
import {
  CAMPAIGN_FEE_BPS,
  type CampaignParams,
  type CampaignScript,
  campaignDatumOf,
  campaignFee,
  campaignScript,
  findCampaignUtxo,
  quantityOf,
  VESTING_SCRIPT_HASH,
} from "./tx/campaign.js";
import { type ChainParams, chainTime } from "./tx/chain.js";
import {
  type ClaimTxInput,
  type ClaimTxParts,
  claimTxParts,
  vestingOutputDatum,
} from "./tx/claim.js";
import { type CloseTxInput, closeTxParts } from "./tx/close.js";
import { buildCreateTx, type CreateTxResult } from "./tx/create.js";

// Attacks against a live campaign on a local devnet (Yaci DevKit): tampered
// Claim and Close transactions that the NODE must reject (spec/epoch-drop.md
// threats T6, T7, T10, T13, T15), each leaving the campaign UTxO untouched,
// then an honest Claim and Close built the same way, which it accepts.
//
// Every tampered transaction is the honest builder's parts (claimTxParts /
// closeTxParts) with one part swapped, as in the offline tests of
// tx/spend.test.ts. Mesh's local evaluator would refuse it before submission
// (that is what those offline tests show), so here it is built with
// `evaluator: null` and explicit execution units on every redeemer: the
// builder runs no script, the transaction is marked valid, and the node's own
// phase-2 validation runs the `campaign` validator and rejects it. The
// controls are built through that same unchecked path, so a rejection cannot
// come from the path itself.
//
// Gated like campaign.integration.test.ts: it runs ONLY when a devnet is up
// (INDEXER_URL in ../.env) and the blueprint carries the `campaign`
// validator; otherwise it skips. CARDANO_INIT_REQUIRE_DEVNET turns a skip with
// a live devnet into a failure.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (
  process.env.YACI_ADMIN_URL ?? "http://localhost:10000"
).trim();
const canRun = indexerUrl !== "" && hasCampaignValidator();

const requireDevnet =
  (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasCampaignValidator()) {
  describe("Campaign attacks on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error(
        "Devnet is live but the bundled blueprint has no campaign validator — build the on-chain component first.",
      );
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll `fn` until `ok(result)` or we run out of tries. */
async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 90,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error(
    "timed out waiting for the devnet to reach the expected state",
  );
}

/** Text of a faucet error: Mesh's YaciProvider throws JSON strings. */
function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}

/**
 * Faucet top-up, retried with a growing pause (2 s, 4 s, 6 s, 8 s): Yaci's
 * faucet can refuse a request while it is still submitting another one.
 */
async function topup(
  provider: YaciProvider,
  address: string,
  ada: string,
  attempts = 5,
): Promise<void> {
  let lastError = "no attempt made";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await provider.addressTopup(address, ada);
      return;
    } catch (err) {
      lastError = errorText(err);
      if (attempt < attempts) await wait(2000 * attempt);
    }
  }
  throw new Error(
    `faucet top-up of ${ada} ADA failed after ${attempts} attempts: ${lastError}`,
  );
}

/**
 * The error and its whole `cause` chain, with any `details`: Mesh's
 * TxPlanError keeps the node's refusal in `cause`.
 */
function errorChain(e: unknown): string {
  const lines: string[] = [];
  let cur: unknown = e;
  for (let depth = 0; cur !== undefined && cur !== null && depth < 8; depth++) {
    if (cur instanceof Error) {
      const details = (cur as { details?: unknown }).details;
      lines.push(
        `${cur.name}: ${cur.message}${details === undefined ? "" : ` details=${JSON.stringify(details)}`}`,
      );
      cur = cur.cause;
    } else {
      lines.push(typeof cur === "string" ? cur : JSON.stringify(cur));
      cur = undefined;
    }
  }
  return lines.join("\n  caused by: ");
}

/** Run a submit; on failure log its full cause chain, then rethrow. */
async function logged<T>(what: string, submit: () => Promise<T>): Promise<T> {
  try {
    return await submit();
  } catch (e) {
    console.error(`${what} submit failed:\n  ${errorChain(e).slice(0, 2000)}`);
    throw e;
  }
}

interface Party {
  wallet: MeshWallet;
  words: string[];
  address: string;
  pkh: string;
  stakeHash: string;
}

/** `parts` with the part labelled `label` replaced by `by`, or dropped. */
function swap(parts: TxPart[], label: string, by: TxPart | null): TxPart[] {
  if (!parts.some((p) => p.label === label)) {
    throw new Error(`no part labelled "${label}"`);
  }
  return parts.flatMap((p) => (p.label !== label ? [p] : by ? [by] : []));
}

/** The node's phase-2 verdict on a script that fails. */
const SCRIPT_FAILURE =
  /PlutusFailure|ScriptFailure|ValidationTagMismatch|FailedUnexpectedly|script|validat/i;

// The e2e's schedule, relative to the chain clock at Create: every Claim
// attack and the control Claim run before the deadline, Close attacks around it.
const VESTING_MS = 75_000;
const CLAIM_WINDOW_MS = 75_000;
const AMOUNT1 = 1_000n;
const AMOUNT2 = 2_000n;
const SUPPLY = 1_000_000n;

(canRun ? describe : describe.skip)("Campaign attacks on a Yaci devnet", () => {
  const provider = new YaciProvider(indexerUrl, adminUrl);
  const utxosOf = (address: string) => provider.fetchAddressUTxOs(address);

  let network: NetworkInput;
  let chain: ChainParams;
  let params: CampaignParams;
  let script: CampaignScript;
  let budget: Budget;
  let owner: Party;
  let attacker: Party; // claim submitter; holds a foreign token
  let ben1: Party;
  let ben2: Party;
  let rewardUnit: string;
  let foreignUnit: string;
  let create: CreateTxResult;
  let leaf1: ClaimProof;
  let claimDeadline: number;
  /** The campaign UTxO every attack must leave in place. */
  let live: UTxO;

  const newParty = async (): Promise<Party> => {
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    const a = deserializeAddress(address);
    return {
      wallet,
      words,
      address,
      pkh: a.pubKeyHash,
      stakeHash: a.stakeCredentialHash,
    };
  };

  // Yaci's topup amount is in ADA. A small UTxO doubles as collateral.
  const fund = async (party: Party, ada: string[]) => {
    for (const amount of ada) await topup(provider, party.address, amount);
    await poll(
      () => utxosOf(party.address),
      (utxos) => utxos.length >= ada.length,
    );
  };

  /** Mint `name` under a native `sig(party)` policy, to the party. */
  const mintToken = async (party: Party, name: string): Promise<string> => {
    const policy: NativeScript = { type: "sig", keyHash: party.pkh };
    const assetName = stringToHex(name);
    const minted = await new TxBuilder({ network, provider }).build(
      [mint.native({ script: policy, assets: { [assetName]: SUPPLY } })],
      { payer: party.wallet },
    );
    await minted.sign();
    await logged(`mint ${name}`, () => minted.submit());
    await waitForTx(provider, minted.txHash, party.address);
    return resolveNativeScriptHash(policy) + assetName;
  };

  /** The live campaign UTxO, read from the indexer. */
  const campaignNow = async () =>
    findCampaignUtxo(
      await utxosOf(create.address),
      create.policyId,
      create.nftName,
    );

  const refOf = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;

  /** The honest Claim of leaf 1, submitted by the attacker. */
  const honestClaim = async (): Promise<ClaimTxParts> => {
    const input: ClaimTxInput = {
      campaignUtxos: await utxosOf(create.address),
      nftName: create.nftName,
      claim: leaf1,
      walletUtxos: await utxosOf(attacker.address),
      changeAddress: attacker.address,
      validUntil: claimDeadline,
      now: await chainTime(provider),
      params,
      network,
      ...chain,
    };
    return claimTxParts(input);
  };

  /** The Close parts, whatever the clock says (the time checks are bypassed). */
  const honestClose = async (payer: Party): Promise<TxPart[]> => {
    const input: CloseTxInput = {
      campaignUtxos: await utxosOf(create.address),
      nftName: create.nftName,
      walletUtxos: await utxosOf(payer.address),
      changeAddress: payer.address,
      validFrom: claimDeadline + 1,
      now: claimDeadline + 1,
      params,
      network,
      ...chain,
    };
    const { parts, campaignUtxo } = closeTxParts(input);
    return swap(
      swap(parts, "campaign", campaignSpend(campaignUtxo, { kind: "Close" })),
      "burn",
      mint.plutus({
        script: script.script,
        redeemer: { data: mintActionToData({ kind: "Burn" }), exUnits: budget },
        assets: { [create.nftName]: -1n },
        label: "burn",
      }),
    );
  };

  /** The campaign spend with explicit execution units (no local evaluation). */
  const campaignSpend = (utxo: UTxO, redeemer: SpendAction) =>
    spend.plutus({
      utxo,
      script: script.script,
      redeemer: { data: spendActionToData(redeemer), exUnits: budget },
      label: "campaign",
    });

  const claimRedeemer = (amount: bigint): SpendAction => ({
    kind: "Claim",
    index: leaf1.index,
    beneficiary: leaf1.pkh,
    amount,
    proof: [...leaf1.proof],
  });

  /** A continuation of `utxo` with `next`, `rewardLeft` and `extra` tokens. */
  const continuationOut = (
    utxo: UTxO,
    next: CampaignDatum,
    rewardLeft: bigint,
    extra: Record<string, bigint> = {},
  ) => {
    const value: Record<string, bigint> = { [create.unit]: 1n, ...extra };
    if (rewardLeft > 0n) value[rewardUnit] = rewardLeft;
    const make = (lovelace: bigint) =>
      output({
        address: utxo.output.address,
        value: { ...value, lovelace },
        datum: { type: "inline", data: campaignDatumToData(next) },
        label: "continuation",
      });
    const held = quantityOf([utxo], "lovelace");
    const min = minCoin(make(held), chain.protocolParams);
    // ADA may only grow; bigints, so no Math.max.
    if (min > held) return make(min);
    return make(held);
  };

  const vestingOut = (address: string, amount: bigint, datum: VestingDatum) =>
    output({
      address,
      value: { [rewardUnit]: amount },
      datum: { type: "inline", data: vestingOutputDatum(datum) },
      label: "vesting",
    });

  /** Build without running any script: the node is the only judge. */
  const buildUnchecked = async (parts: TxPart[], payer: Party) =>
    new TxBuilder({
      network,
      params: chain.protocolParams,
      costModels: chain.costModels,
      evaluator: null,
    }).build(parts, {
      payer: {
        changeAddress: payer.address,
        utxos: await utxosOf(payer.address),
      },
    });

  /** Sign and hand the transaction straight to the node; its error as is. */
  const submitRaw = async (built: BuiltTx, signer: Party) => {
    await built.sign({ signers: signer.wallet });
    const signed = built.signedTx;
    if (signed === undefined)
      throw new Error("transaction is not fully signed");
    return provider.submitTx(signed);
  };

  /** The node rejects `parts` for a script failure; the campaign stays put. */
  const nodeRejects = async (parts: TxPart[], signer: Party) => {
    const built = await buildUnchecked(parts, signer);
    let reason = "";
    try {
      await submitRaw(built, signer);
    } catch (e) {
      reason = errorChain(e);
    }
    console.info(`node verdict: ${reason.slice(0, 2000)}`);
    expect(reason).toMatch(SCRIPT_FAILURE);
    expect(refOf(await campaignNow())).toBe(refOf(live));
  };

  beforeAll(async () => {
    owner = await newParty();
    attacker = await newParty();
    ben1 = await newParty();
    ben2 = await newParty();
    const platform = await newParty(); // receives the creation fee
    // Funded as in campaign.integration.test.ts (owner, platform).
    await fund(owner, ["10", "10000"]);
    await fund(platform, ["10", "1000"]);
    await fund(attacker, ["10", "1000"]);

    network = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: owner.words,
      },
      provider,
    );
    chain = await fetchChainParams(provider, network);
    // Generous explicit units: up to 3 redeemers fit in the per-tx maximum.
    const maxMem = Number(chain.protocolParams.maxTxExMem);
    const maxSteps = Number(chain.protocolParams.maxTxExSteps);
    budget =
      maxMem > 0 && maxSteps > 0
        ? { mem: Math.floor(maxMem / 3), steps: Math.floor(maxSteps / 3) }
        : { mem: 4_000_000, steps: 1_500_000_000 };

    // The attacker's token first, so that, as in the e2e, the owner's mint
    // is indexed right before its UTxOs are read for Create.
    foreignUnit = await mintToken(attacker, "JUNK");
    rewardUnit = await mintToken(owner, "EPOCH");
    expect(quantityOf(await utxosOf(owner.address), rewardUnit)).toBe(SUPPLY);

    const csv = `address,amount\n${ben1.address},${AMOUNT1}\n${ben2.address},${AMOUNT2}\n`;
    const campaign = buildCampaign(parseCsv(csv));
    params = {
      platform: platform.address,
      feeBps: CAMPAIGN_FEE_BPS,
      vestingHash: VESTING_SCRIPT_HASH,
    };
    script = campaignScript(params, network);

    const t0 = await chainTime(provider);
    const vestingEnd = t0 + VESTING_MS;
    claimDeadline = vestingEnd + CLAIM_WINDOW_MS;
    const ownerUtxos = await utxosOf(owner.address);
    const seed = ownerUtxos.find((u) => quantityOf([u], rewardUnit) === 0n);
    if (seed === undefined) throw new Error("owner has no plain-ADA seed UTxO");
    create = await buildCreateTx({
      walletUtxos: ownerUtxos,
      changeAddress: owner.address,
      seed: seed.input,
      campaign,
      owner: owner.pkh,
      rewardToken: {
        policyId: rewardUnit.slice(0, 56),
        assetName: rewardUnit.slice(56),
      },
      vestingStart: t0,
      vestingEnd,
      claimDeadline,
      validUntil: claimDeadline - 1,
      params,
      network,
      ...chain,
    });
    await create.built.sign({ signers: owner.wallet });
    await logged("create", () => create.built.submit({ submitter: provider }));
    await waitForTx(provider, create.built.txHash, create.address);
    live = await campaignNow();
    expect(live.input.txHash).toBe(create.built.txHash);

    const leaf = campaign.proofForAddress(ben1.address);
    if (leaf === undefined) throw new Error("beneficiary 1 is not listed");
    leaf1 = leaf;
  }, 300_000);

  it("t15 rejects a Claim whose vesting output carries the submitter's stake credential", async () => {
    const h = await honestClaim();
    const staked = serializeAddressObj(
      scriptAddress(VESTING_SCRIPT_HASH, attacker.stakeHash),
      0,
    );
    const parts = swap(
      swap(
        h.parts,
        "campaign",
        campaignSpend(h.campaignUtxo, claimRedeemer(leaf1.amount)),
      ),
      "vesting",
      vestingOut(staked, leaf1.amount, h.vestingDatum),
    );
    await nodeRejects(parts, attacker);
  }, 60_000);

  it("t13 rejects a Claim whose continuation carries an extra foreign token", async () => {
    const h = await honestClaim();
    const left = quantityOf([h.campaignUtxo], rewardUnit) - leaf1.amount;
    const parts = swap(
      swap(
        h.parts,
        "campaign",
        campaignSpend(h.campaignUtxo, claimRedeemer(leaf1.amount)),
      ),
      "continuation",
      continuationOut(h.campaignUtxo, h.nextDatum, left, { [foreignUnit]: 1n }),
    );
    await nodeRejects(parts, attacker);
  }, 60_000);

  it("t07 rejects a Claim that sends the tokens to the beneficiary's wallet", async () => {
    const h = await honestClaim();
    const parts = swap(
      swap(
        h.parts,
        "campaign",
        campaignSpend(h.campaignUtxo, claimRedeemer(leaf1.amount)),
      ),
      "vesting",
      vestingOut(ben1.address, leaf1.amount, h.vestingDatum),
    );
    await nodeRejects(parts, attacker);
  }, 60_000);

  it("t06 rejects a Claim for more than the leaf amount", async () => {
    const h = await honestClaim();
    const more = leaf1.amount + 1n;
    const left = quantityOf([h.campaignUtxo], rewardUnit) - more;
    const vd = h.vestingDatum;
    const parts = swap(
      swap(
        swap(
          h.parts,
          "campaign",
          campaignSpend(h.campaignUtxo, claimRedeemer(more)),
        ),
        "continuation",
        continuationOut(h.campaignUtxo, h.nextDatum, left),
      ),
      "vesting",
      vestingOut(h.vestingAddress, more, {
        ...vd,
        vesting: [{ ...vd.vesting[0], total: more }],
      }),
    );
    await nodeRejects(parts, attacker);
  }, 60_000);

  it("t10 rejects a Close by the owner before the deadline", async () => {
    const now = await chainTime(provider);
    expect(now).toBeLessThan(claimDeadline);
    const parts = swap(
      await honestClose(owner),
      "validity",
      validity({ from: now, label: "validity" }),
    );
    await nodeRejects(parts, owner);
  }, 60_000);

  it("control: the honest Claim, built the same unchecked way, is accepted", async () => {
    const h = await honestClaim();
    const parts = swap(
      h.parts,
      "campaign",
      campaignSpend(h.campaignUtxo, claimRedeemer(leaf1.amount)),
    );
    const built = await buildUnchecked(parts, attacker);
    await logged("control claim", () => submitRaw(built, attacker));
    await waitForTx(provider, built.txHash, create.address);
    live = await campaignNow();
    expect(live.input.txHash).toBe(built.txHash);
    expect(campaignDatumOf(live)).toEqual(h.nextDatum);
    const vested = await poll(
      async () =>
        quantityOf(
          (await utxosOf(h.vestingAddress)).filter(
            (u) => u.input.txHash === built.txHash,
          ),
          rewardUnit,
        ),
      (q) => q > 0n,
    );
    expect(vested).toBe(leaf1.amount);
  }, 120_000);

  it("t10 rejects a Close by a non-owner after the deadline", async () => {
    await waitUntil(provider, claimDeadline + 1_000);
    const from = await chainTime(provider);
    const parts = swap(
      swap(
        await honestClose(attacker),
        "owner",
        guard.pubKey({ keyHash: attacker.pkh, label: "owner" }),
      ),
      "validity",
      validity({ from, label: "validity" }),
    );
    await nodeRejects(parts, attacker);
  }, 180_000);

  it("control: the owner's Close after the deadline is accepted", async () => {
    const from = await chainTime(provider);
    expect(from).toBeGreaterThan(claimDeadline);
    const parts = swap(
      await honestClose(owner),
      "validity",
      validity({ from, label: "validity" }),
    );
    const built = await buildUnchecked(parts, owner);
    await logged("control close", () => submitRaw(built, owner));
    await waitForTx(provider, built.txHash, owner.address);
    expect(quantityOf(await utxosOf(create.address), create.unit)).toBe(0n);
    // Everything but the claimed leaf and the creation fee is back.
    const fee = campaignFee(AMOUNT1 + AMOUNT2, CAMPAIGN_FEE_BPS);
    expect(quantityOf(await utxosOf(owner.address), rewardUnit)).toBe(
      SUPPLY - AMOUNT1 - fee,
    );
  }, 120_000);
});
