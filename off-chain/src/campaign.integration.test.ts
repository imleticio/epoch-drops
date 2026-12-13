import { existsSync } from "node:fs";
import { claimParts } from "@contracts-library/meshjs";
import {
  type BuiltTx,
  cst,
  deserializeAddress,
  MeshWallet,
  mint,
  type NativeScript,
  type NetworkInput,
  resolveNativeScriptHash,
  stringToHex,
  TxBuilder,
  type UTxO,
  YaciProvider,
} from "@meshsdk/core";
import { config as loadDotenv } from "dotenv";
import { describe, expect, it } from "vitest";

import { hasCampaignValidator } from "./blueprint.js";
import { parseCsv } from "./core/csv.js";
import { vestingDatumCbor, vestingDatumFor } from "./core/encoding.js";
import { buildCampaign } from "./core/merkle.js";
import {
  fetchChainParams,
  resolveNetwork,
  waitForTx,
  waitUntil,
} from "./node.js";
import {
  CAMPAIGN_FEE_BPS,
  type CampaignParams,
  campaignDatumOf,
  campaignFee,
  findCampaignUtxo,
  quantityOf,
  VESTING_SCRIPT_HASH,
  withInlineDatumOnly,
} from "./tx/campaign.js";
import { chainTime } from "./tx/chain.js";
import { buildClaimTx } from "./tx/claim.js";
import { buildCloseTx } from "./tx/close.js";
import { buildCreateTx } from "./tx/create.js";

// End-to-end test of the campaign protocol against a real local devnet (Yaci
// DevKit), every step a real submission: Create a campaign of 2 beneficiaries
// from a CSV → Claim for beneficiary 1 (submitted by a third party) → the
// vesting UTxO holds the expected VestingDatum → a second Claim of the same
// index is rejected → after vesting_end beneficiary 1 withdraws with the
// contracts-library's own `claimParts` → after claim_deadline the owner
// Closes, burning the NFT and recovering the unclaimed amount.
//
// Gated on the devnet: it runs ONLY when a devnet is up
// (INDEXER_URL, written to ../.env by `just -f devnet/Justfile dev`) and the
// on-chain blueprint carries the `campaign` validator; otherwise it skips, so
// `just test` stays green with no devnet. CARDANO_INIT_REQUIRE_DEVNET turns a
// skip with a live devnet into a failure.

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
  describe("Campaign protocol on a Yaci devnet", () => {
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

interface Party {
  wallet: MeshWallet;
  words: string[];
  address: string;
  pkh: string;
}

// Short schedule, relative to the chain clock at Create.
const VESTING_MS = 75_000;
const CLAIM_WINDOW_MS = 75_000;
const AMOUNT1 = 1_000n;
const AMOUNT2 = 2_000n;
const SUPPLY = 1_000_000n;

(canRun ? describe : describe.skip)(
  "Campaign protocol on a Yaci devnet",
  () => {
    it("creates, claims, vests, withdraws and closes a campaign", async () => {
      const provider = new YaciProvider(indexerUrl, adminUrl);

      const newParty = async (): Promise<Party> => {
        const brewed = MeshWallet.brew();
        const words = Array.isArray(brewed)
          ? brewed
          : String(brewed).split(" ");
        const wallet = new MeshWallet({
          networkId: 0,
          fetcher: provider,
          submitter: provider,
          key: { type: "mnemonic", words },
        });
        await wallet.init();
        const address = await wallet.getChangeAddress();
        return {
          wallet,
          words,
          address,
          pkh: deserializeAddress(address).pubKeyHash,
        };
      };

      // Yaci's topup amount is in ADA. A small UTxO doubles as collateral.
      const fund = async (party: Party, ada: string[]) => {
        for (const amount of ada) await topup(provider, party.address, amount);
        await poll(
          () => provider.fetchAddressUTxOs(party.address),
          (utxos) => utxos.length >= ada.length,
        );
      };

      const owner = await newParty();
      const platform = await newParty(); // fee recipient, also the claim submitter
      const ben1 = await newParty();
      const ben2 = await newParty();
      await fund(owner, ["10", "10000"]);
      await fund(platform, ["10", "1000"]);
      await fund(ben1, ["10", "100"]);
      await fund(ben2, ["10"]);

      const network: NetworkInput = await resolveNetwork(
        {
          network: "preview",
          networkId: 0,
          provider: { kind: "yaci", url: indexerUrl, adminUrl },
          mnemonic: owner.words,
        },
        provider,
      );
      const chain = await fetchChainParams(provider, network);
      // Direct indexer reads, not the wallet's cached view: after a provider-less
      // build's submit the shared cache is not cleared.
      const utxosOf = (address: string) => provider.fetchAddressUTxOs(address);
      const signAndSubmit = async (built: BuiltTx, signer: Party) => {
        await built.sign({ signers: signer.wallet });
        await built.submit({ submitter: provider });
        return built.txHash;
      };

      // 1. A test reward token: a native `sig owner` policy, minted to the owner.
      const policy: NativeScript = { type: "sig", keyHash: owner.pkh };
      const rewardToken = {
        policyId: resolveNativeScriptHash(policy),
        assetName: stringToHex("EPOCH"),
      };
      const rewardUnit = rewardToken.policyId + rewardToken.assetName;
      const minted = await new TxBuilder({ network, provider }).build(
        [
          mint.native({
            script: policy,
            assets: { [rewardToken.assetName]: SUPPLY },
          }),
        ],
        { payer: owner.wallet },
      );
      await minted.sign();
      await minted.submit();
      await waitForTx(provider, minted.txHash, owner.address);
      expect(quantityOf(await utxosOf(owner.address), rewardUnit)).toBe(SUPPLY);

      // 2. Create from a CSV of the 2 beneficiaries.
      const csv = `address,amount\n${ben1.address},${AMOUNT1}\n${ben2.address},${AMOUNT2}\n`;
      const campaign = buildCampaign(parseCsv(csv));
      expect(campaign.total).toBe(AMOUNT1 + AMOUNT2);
      const params: CampaignParams = {
        platform: platform.address,
        feeBps: CAMPAIGN_FEE_BPS,
        vestingHash: VESTING_SCRIPT_HASH,
      };

      const t0 = await chainTime(provider);
      const vestingStart = t0;
      const vestingEnd = t0 + VESTING_MS;
      const claimDeadline = vestingEnd + CLAIM_WINDOW_MS;

      const ownerUtxos = await utxosOf(owner.address);
      const seed = ownerUtxos.find((u) => quantityOf([u], rewardUnit) === 0n);
      if (seed === undefined)
        throw new Error("owner has no plain-ADA seed UTxO");
      const create = await buildCreateTx({
        walletUtxos: ownerUtxos,
        changeAddress: owner.address,
        seed: seed.input,
        campaign,
        owner: owner.pkh,
        rewardToken,
        vestingStart,
        vestingEnd,
        claimDeadline,
        validUntil: claimDeadline - 1,
        params,
        network,
        ...chain,
      });
      await waitForTx(
        provider,
        await signAndSubmit(create.built, owner),
        create.address,
      );

      const fee = campaignFee(campaign.total, CAMPAIGN_FEE_BPS);
      expect(fee).toBe((campaign.total * 50n + 9999n) / 10000n); // ceil(total * 0.5%)
      const created = findCampaignUtxo(
        await utxosOf(create.address),
        create.policyId,
        create.nftName,
      );
      expect(created.input.txHash).toBe(create.built.txHash);
      expect(quantityOf([created], create.unit)).toBe(1n);
      expect(quantityOf([created], rewardUnit)).toBe(campaign.total);
      expect(campaignDatumOf(created)).toEqual(create.datum);
      await poll(
        async () => quantityOf(await utxosOf(platform.address), rewardUnit),
        (q) => q === fee,
      );

      // 3. Claim for beneficiary 1, submitted by a third party (the platform).
      const leaf1 = campaign.proofForAddress(ben1.address);
      if (leaf1 === undefined) throw new Error("beneficiary 1 is not listed");
      expect(leaf1.index).toBe(0);
      expect(leaf1.amount).toBe(AMOUNT1);
      const claimNow = await chainTime(provider);
      const claim = await buildClaimTx({
        campaignUtxos: await utxosOf(create.address),
        nftName: create.nftName,
        claim: leaf1,
        walletUtxos: await utxosOf(platform.address),
        changeAddress: platform.address,
        validUntil: claimDeadline,
        now: claimNow,
        params,
        network,
        ...chain,
      });
      await waitForTx(
        provider,
        await signAndSubmit(claim.built, platform),
        create.address,
      );

      const continued = findCampaignUtxo(
        await utxosOf(create.address),
        create.policyId,
        create.nftName,
      );
      expect(continued.input.txHash).toBe(claim.built.txHash);
      expect(quantityOf([continued], rewardUnit)).toBe(
        campaign.total - AMOUNT1,
      );
      const afterClaim = campaignDatumOf(continued);
      expect(afterClaim).toEqual(claim.nextDatum);
      expect(afterClaim.claimed.slice(0, 2)).toBe("80"); // bit 0, MSB first

      const served = await poll(
        async () =>
          (await utxosOf(claim.vestingAddress)).find(
            (u) => u.input.txHash === claim.built.txHash,
          ),
        (u): u is UTxO => u !== undefined,
      );
      if (served === undefined) throw new Error("no vesting UTxO");
      // The indexer may serve the inline datum re-encoded against its
      // data_hash (see withInlineDatumOnly); claimParts spends it as given.
      const vestingUtxo = withInlineDatumOnly(served);
      expect(deserializeAddress(claim.vestingAddress).scriptHash).toBe(
        VESTING_SCRIPT_HASH,
      );
      expect(quantityOf([vestingUtxo], rewardUnit)).toBe(AMOUNT1);
      const expectedVesting = vestingDatumFor({
        beneficiaryPkh: ben1.pkh,
        policyId: rewardToken.policyId,
        assetName: rewardToken.assetName,
        amount: AMOUNT1,
        startTime: vestingStart,
        endTime: vestingEnd,
      });
      // Compared as Data: the indexer's encoding of it may differ.
      expect(cst.parseDatumCbor(vestingUtxo.output.plutusData ?? "")).toEqual(
        cst.parseDatumCbor(vestingDatumCbor(expectedVesting)),
      );

      // 5. A second Claim of the same index fails. Run before the withdrawal so
      // it is still inside the claim window and only the bitmap can stop it.
      // The builder refuses it off-chain...
      await expect(
        buildClaimTx({
          campaignUtxos: await utxosOf(create.address),
          nftName: create.nftName,
          claim: leaf1,
          walletUtxos: await utxosOf(platform.address),
          changeAddress: platform.address,
          validUntil: claimDeadline,
          now: await chainTime(provider),
          params,
          network,
          ...chain,
        }),
      ).rejects.toThrow(/already claimed/);
      // ...and the chain rejects a replay forged past that check: the live
      // campaign UTxO presented with its pre-claim datum (bit 0 clear), so the
      // local evaluation passes but the node runs the validator on the real
      // datum, where bit 0 is set.
      const forged = await buildClaimTx({
        campaignUtxos: [
          {
            ...continued,
            output: { ...continued.output, plutusData: create.datumCbor },
          },
        ],
        nftName: create.nftName,
        claim: leaf1,
        walletUtxos: await utxosOf(platform.address),
        changeAddress: platform.address,
        validUntil: claimDeadline,
        now: await chainTime(provider),
        params,
        network,
        ...chain,
      });
      await expect(signAndSubmit(forged.built, platform)).rejects.toThrow();
      expect(
        findCampaignUtxo(
          await utxosOf(create.address),
          create.policyId,
          create.nftName,
        ).input.txHash,
      ).toBe(claim.built.txHash);

      // 4. After vesting_end, beneficiary 1 withdraws everything with the
      // contracts-library's own claimParts.
      await waitUntil(provider, vestingEnd + 1_000);
      const before1 = quantityOf(await utxosOf(ben1.address), rewardUnit);
      const withdraw = await new TxBuilder({ network, provider }).build(
        claimParts({
          vestingUtxo,
          datum: claim.vestingDatum,
          validFrom: await chainTime(provider),
        }),
        { payer: ben1.wallet },
      );
      await withdraw.sign();
      await withdraw.submit();
      await waitForTx(provider, withdraw.txHash, ben1.address);
      expect(
        quantityOf(await utxosOf(ben1.address), rewardUnit) - before1,
      ).toBe(AMOUNT1);
      expect(
        (await utxosOf(claim.vestingAddress)).some(
          (u) =>
            u.input.txHash === vestingUtxo.input.txHash &&
            u.input.outputIndex === vestingUtxo.input.outputIndex,
        ),
      ).toBe(false);

      // 6. After claim_deadline the owner closes: the NFT is burned and the
      // unclaimed amount 2 returns to the owner.
      await waitUntil(provider, claimDeadline + 1_000);
      const ownerBefore = quantityOf(await utxosOf(owner.address), rewardUnit);
      const closeFrom = await chainTime(provider);
      const close = await buildCloseTx({
        campaignUtxos: await utxosOf(create.address),
        nftName: create.nftName,
        walletUtxos: await utxosOf(owner.address),
        changeAddress: owner.address,
        validFrom: closeFrom,
        now: closeFrom,
        params,
        network,
        ...chain,
      });
      await waitForTx(
        provider,
        await signAndSubmit(close.built, owner),
        owner.address,
      );
      expect(quantityOf(await utxosOf(create.address), create.unit)).toBe(0n);
      expect(quantityOf(await utxosOf(owner.address), create.unit)).toBe(0n);
      expect(
        quantityOf(await utxosOf(owner.address), rewardUnit) - ownerBefore,
      ).toBe(AMOUNT2);
    }, 900_000);
  },
);
