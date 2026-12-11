// Campaign terms after a valid preview: reward token from the wallet, vesting
// dates, claim deadline, the fee preview, then sign and submit the Create.
import type { UTxO } from "@meshsdk/core";
import {
  type CreateWithWalletResult,
  createCampaignWithWallet,
  fetchChainParams,
  type MerkleCampaign,
} from "epoch-drops-off-chain";
import { useEffect, useMemo, useState } from "react";

import type { ProviderConfig } from "../lib/config.js";
import {
  defaultSchedule,
  explorerTxUrl,
  feePreview,
  feePreviewText,
  fromDateTimeLocal,
  type PlatformAddress,
  toDateTimeLocal,
  validateCreateForm,
  walletTokens,
} from "../lib/create.js";
import { downloadJson } from "../lib/files.js";
import { providerOf } from "../lib/provider.js";
import { campaignDownload } from "../lib/review.js";
import { walletProblem } from "../lib/wallet.js";
import type { ConnectedWallet } from "./WalletPanel.js";

const NETWORK = "preprod";

interface Props {
  wallet: ConnectedWallet | null;
  campaign: MerkleCampaign;
  provider: ProviderConfig | null;
  platform: PlatformAddress;
}

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

export function CreateForm({ wallet, campaign, provider, platform }: Props) {
  const initial = useMemo(() => defaultSchedule(Date.now()), []);
  const [start, setStart] = useState(toDateTimeLocal(initial.vestingStart));
  const [end, setEnd] = useState(toDateTimeLocal(initial.vestingEnd));
  const [deadline, setDeadline] = useState(
    toDateTimeLocal(initial.claimDeadline),
  );
  const [utxos, setUtxos] = useState<UTxO[]>([]);
  const [tokenUnit, setTokenUnit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreateWithWalletResult | null>(null);

  useEffect(() => {
    setUtxos([]);
    if (!wallet) return;
    let active = true;
    wallet.api
      .getUtxos()
      .then((u) => active && setUtxos(u))
      .catch(
        (err) =>
          active && setError(`Could not read the wallet: ${messageOf(err)}`),
      );
    return () => {
      active = false;
    };
  }, [wallet]);

  const tokens = useMemo(() => walletTokens(utxos), [utxos]);
  const token = tokens.find((t) => t.unit === tokenUnit) ?? null;
  const schedule = {
    vestingStart: fromDateTimeLocal(start),
    vestingEnd: fromDateTimeLocal(end),
    claimDeadline: fromDateTimeLocal(deadline),
  };
  const errors = validateCreateForm({
    total: campaign.total,
    token,
    ...schedule,
    now: Date.now(),
  });
  const { needed } = feePreview(campaign.total);

  const blocker = !wallet
    ? "Connect a preprod wallet first."
    : !platform.ok
      ? platform.error
      : !provider
        ? "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to submit."
        : null;
  const canCreate = !blocker && errors.length === 0 && !busy && !result;

  async function create() {
    if (!wallet || !platform.ok || !provider || !token) return;
    setBusy(true);
    setError(null);
    try {
      const problem = await walletProblem(wallet.api);
      if (problem) throw new Error(problem);
      const chainProvider = providerOf(provider);
      setResult(
        await createCampaignWithWallet({
          wallet: wallet.api,
          fetchChainParams: () => fetchChainParams(chainProvider, NETWORK),
          campaign,
          rewardToken: { policyId: token.policyId, assetName: token.assetName },
          ...schedule,
          platform: platform.address,
          network: NETWORK,
        }),
      );
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  // After Create: the version 2 file, with the campaign id, for beneficiaries.
  function download(created: CreateWithWalletResult) {
    const { fileName, json } = campaignDownload(campaign, {
      policyId: created.policyId,
      nftName: created.nftName,
      unit: created.unit,
      txHash: created.txHash,
      network: NETWORK,
    });
    downloadJson(fileName, json);
  }

  return (
    <div>
      <label>
        Reward token{" "}
        <select
          value={tokenUnit}
          onChange={(e) => setTokenUnit(e.target.value)}
          disabled={!wallet}
        >
          <option value="">
            {wallet
              ? tokens.length === 0
                ? "The wallet holds no native tokens"
                : "Choose a token…"
              : "Connect a wallet"}
          </option>
          {tokens.map((t) => (
            <option key={t.unit} value={t.unit}>
              {t.label} — {t.quantity.toLocaleString("en-US")}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label>
          Vesting start{" "}
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          Vesting end{" "}
          <input
            type="datetime-local"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label>
          Claim deadline{" "}
          <input
            type="datetime-local"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </label>
      </div>
      <p>
        {feePreviewText(campaign.total)} (the wallet needs{" "}
        {needed.toLocaleString("en-US")})
      </p>
      {errors.length > 0 && (
        <ul className="error">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      <button type="button" disabled={!canCreate} onClick={create}>
        {busy ? "Signing and submitting…" : "Create campaign"}
      </button>
      {blocker && <p className="muted">{blocker}</p>}
      {error && <p className="error">{error}</p>}
      {result && (
        <dl className="summary">
          <dt>Transaction</dt>
          <dd>
            <a
              href={explorerTxUrl(result.txHash)}
              target="_blank"
              rel="noreferrer"
            >
              <code>{result.txHash}</code>
            </a>
          </dd>
          <dt>Campaign address</dt>
          <dd>
            <code>{result.campaignAddress}</code>
          </dd>
          <dt>Campaign id (NFT)</dt>
          <dd>
            <code>{result.unit}</code>
          </dd>
          <dt>Proofs</dt>
          <dd>
            <button type="button" onClick={() => download(result)}>
              Download campaign JSON (share with beneficiaries)
            </button>
          </dd>
        </dl>
      )}
    </div>
  );
}
