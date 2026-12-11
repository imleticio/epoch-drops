// "Claim" screen: campaign JSON (with the campaign id, or the id typed for a
// version 1 file) → look up the connected wallet's leaf → claim (retrying on
// contention) → show the vesting UTxO.
import {
  CAMPAIGN_FEE_BPS,
  type ClaimLookup,
  type ClaimWithWalletResult,
  campaignScript,
  chainTime,
  claimWithWallet,
  fetchChainParams,
  lookupClaim,
  type ParsedCampaign,
  VESTING_SCRIPT_HASH,
} from "epoch-drops-off-chain";
import { type ChangeEvent, useEffect, useMemo, useState } from "react";

import {
  campaignPolicyProblem,
  claimBlocker,
  claimErrorText,
  claimLinkParams,
  eligibilityText,
  fetchCampaignJson,
  loadCampaignJson,
  parseJsonUrl,
  resolveCampaignId,
  retryText,
  vestingUtxoText,
} from "../lib/claim.js";
import type { ProviderConfig } from "../lib/config.js";
import { explorerTxUrl, type PlatformAddress } from "../lib/create.js";
import { readTextFile } from "../lib/files.js";
import { providerOf } from "../lib/provider.js";
import { walletProblem } from "../lib/wallet.js";
import type { ConnectedWallet } from "./WalletPanel.js";

const NETWORK = "preprod";

interface Props {
  wallet: ConnectedWallet | null;
  provider: ProviderConfig | null;
  platform: PlatformAddress;
}

export function ClaimCampaign({ wallet, provider, platform }: Props) {
  const link = useMemo(() => claimLinkParams(window.location.search), []);
  const [idText, setIdText] = useState(link.campaignId);
  const [urlText, setUrlText] = useState(link.jsonUrl);
  const [campaign, setCampaign] = useState<ParsedCampaign | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lookup, setLookup] = useState<ClaimLookup | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ClaimWithWalletResult | null>(null);

  const campaignId = resolveCampaignId(campaign, idText, NETWORK);
  const policyId = campaignId.ok ? campaignId.policyId : "";
  const nftName = campaignId.ok ? campaignId.nftName : "";

  function load(text: string) {
    const loaded = loadCampaignJson(text);
    setCampaign(loaded.ok ? loaded.campaign : null);
    setLoadError(loaded.ok ? null : loaded.error);
    setResult(null);
    setError(null);
  }

  async function loadUrl(raw: string) {
    const url = parseJsonUrl(raw);
    if (!url.ok) {
      setLoadError(url.error);
      return;
    }
    const fetched = await fetchCampaignJson(url.url);
    if (fetched.ok) load(fetched.text);
    else setLoadError(fetched.error);
  }

  // A claim link with ?json= loads the proofs file at once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on mount
  useEffect(() => {
    if (link.jsonUrl) void loadUrl(link.jsonUrl);
  }, [link]);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const read = await readTextFile(file);
    if (read.ok) load(read.text);
    else setLoadError(read.error);
  }

  const params = useMemo(
    () =>
      platform.ok
        ? {
            platform: platform.address,
            feeBps: CAMPAIGN_FEE_BPS,
            vestingHash: VESTING_SCRIPT_HASH,
          }
        : null,
    [platform],
  );

  // The platform's campaign policy, to reject an id from another platform
  // before any chain lookup (lookupClaim checks it again).
  const derived = useMemo(() => {
    if (!params) return null;
    try {
      return { policyId: campaignScript(params, NETWORK).policyId };
    } catch (err) {
      return { error: claimErrorText(err) };
    }
  }, [params]);

  const blocker =
    claimBlocker({
      wallet: wallet !== null,
      provider: provider !== null,
      platform,
      campaignId,
      campaign: campaign !== null,
    }) ??
    (derived === null
      ? null
      : "error" in derived
        ? derived.error
        : campaignPolicyProblem(policyId, derived.policyId));

  // Look up the wallet's leaf and its on-chain status whenever the inputs change.
  useEffect(() => {
    setLookup(null);
    setLookupError(null);
    if (blocker || !wallet || !campaign || !provider || !params) return;
    let active = true;
    const chain = providerOf(provider);
    lookupClaim({
      fetchAddressUtxos: (a) => chain.fetchAddressUTxOs(a),
      params,
      network: NETWORK,
      nftName,
      policyId,
      campaign,
      claimer: wallet.address,
    })
      .then((l) => active && setLookup(l))
      .catch((err) => active && setLookupError(claimErrorText(err)));
    return () => {
      active = false;
    };
  }, [blocker, wallet, campaign, provider, params, nftName, policyId]);

  async function claim() {
    if (!wallet || !campaign || !provider || !params) return;
    setBusy(true);
    setError(null);
    setProgress("Building the claim…");
    try {
      const problem = await walletProblem(wallet.api);
      if (problem) throw new Error(problem);
      const chain = providerOf(provider);
      setResult(
        await claimWithWallet({
          wallet: wallet.api,
          fetchAddressUtxos: (a) => chain.fetchAddressUTxOs(a),
          fetchChainParams: () => fetchChainParams(chain, NETWORK),
          chainTime: () => chainTime(chain),
          params,
          network: NETWORK,
          nftName,
          policyId,
          campaign,
          claimer: wallet.address,
          onRetry: (retry) => setProgress(retryText(retry)),
        }),
      );
    } catch (err) {
      setError(claimErrorText(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <section>
      <h2>2. Campaign</h2>
      <label className="row">
        Campaign JSON{" "}
        <input type="file" accept=".json,application/json" onChange={onFile} />
      </label>
      <div className="row">
        <input
          className="wide"
          type="url"
          placeholder="or https://…/campaign.json"
          value={urlText}
          onChange={(e) => setUrlText(e.target.value)}
        />
        <button type="button" onClick={() => loadUrl(urlText)}>
          Load
        </button>
      </div>
      {loadError && <p className="error">{loadError}</p>}
      {campaign && (
        <p className="muted">
          Campaign loaded: {campaign.total_leaves} beneficiaries, root{" "}
          <code>{campaign.root}</code>
        </p>
      )}
      {campaign?.id ? (
        <p className="muted">
          Campaign id (NFT, from the JSON): <code>{campaign.id.unit}</code>
        </p>
      ) : (
        <label className="row">
          Campaign id (NFT){" "}
          <input
            className="wide"
            spellCheck={false}
            placeholder="policy id ++ asset name (120 hex characters)"
            value={idText}
            onChange={(e) => setIdText(e.target.value)}
          />
        </label>
      )}
      {campaign && !campaign.id && (
        <p className="muted">
          This campaign JSON has no campaign id (it was saved before Create):
          enter the id the creator shared.
        </p>
      )}

      <h2>3. Claim</h2>
      {blocker ? (
        <p className="muted">{blocker}</p>
      ) : lookupError ? (
        <p className="error">{lookupError}</p>
      ) : lookup === null ? (
        <p className="muted">Looking up this wallet in the campaign…</p>
      ) : (
        <p className={lookup.status === "eligible" ? "" : "notice"}>
          {eligibilityText(lookup)}
        </p>
      )}
      <button
        type="button"
        disabled={lookup?.status !== "eligible" || busy || result !== null}
        onClick={claim}
      >
        {busy ? "Claiming…" : "Claim"}
      </button>
      {progress && <p className="muted">{progress}</p>}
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
          <dt>Claimed</dt>
          <dd>{result.amount.toLocaleString("en-US")} tokens</dd>
          <dt>Vesting UTxO</dt>
          <dd>
            <code>
              {vestingUtxoText(result.txHash, result.vestingOutputIndex)}
            </code>
          </dd>
          <dt>Vesting address</dt>
          <dd>
            <code>{result.vestingAddress}</code>
          </dd>
        </dl>
      )}
    </section>
  );
}
