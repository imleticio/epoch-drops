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
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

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
import {
  DEMO_BUSY_TEXT,
  DEMO_WALLET_ADDRESS,
  demoCampaign,
  demoClaimResult,
  demoLookup,
  demoWait,
} from "../lib/demo.js";
import { readTextFile } from "../lib/files.js";
import { providerOf } from "../lib/provider.js";
import { walletProblem } from "../lib/wallet.js";
import { DotMatrix } from "./DotMatrix.js";
import { GradientCards, type Step } from "./GradientCards.js";
import { PaintedPanel } from "./Painted.js";
import { ResultSwap } from "./ResultSwap.js";
import {
  type ActionFx,
  originOf,
  revealFx,
  startActionFx,
} from "./radialSwap.js";
import {
  Card,
  CheckMark,
  Done,
  danger,
  field,
  muted,
  notice,
  panel,
  primary,
  Row,
  Rows,
  row,
  Short,
  StatusChip,
  wide,
} from "./ui.js";
import type { ConnectedWallet } from "./WalletPanel.js";

const NETWORK = "preprod";

interface Props {
  wallet: ConnectedWallet | null;
  provider: ProviderConfig | null;
  platform: PlatformAddress;
  /** Demo mode: a sample campaign; lookup and Claim are simulated. */
  demo?: boolean;
}

export function ClaimCampaign({
  wallet,
  provider,
  platform,
  demo = false,
}: Props) {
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
  // The press effect, started on Claim (radialSwap.ts).
  const fx = useRef<ActionFx | null>(null);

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

  const blocker = demo
    ? claimBlocker({
        wallet: wallet !== null,
        provider: true,
        platform: { ok: true, address: DEMO_WALLET_ADDRESS },
        campaignId,
        campaign: campaign !== null,
      })
    : (claimBlocker({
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
          : campaignPolicyProblem(policyId, derived.policyId)));

  // Look up the wallet's leaf and its on-chain status whenever the inputs change.
  useEffect(() => {
    setLookup(null);
    setLookupError(null);
    if (demo) {
      if (!blocker && campaign) setLookup(demoLookup(campaign, Date.now()));
      return;
    }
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
  }, [demo, blocker, wallet, campaign, provider, params, nftName, policyId]);

  async function claim() {
    if (demo) {
      if (lookup?.status !== "eligible") return fx.current?.cancel();
      setBusy(true);
      setError(null);
      setProgress(DEMO_BUSY_TEXT);
      try {
        await demoWait();
        const claimed = demoClaimResult(lookup, Date.now());
        await revealFx(fx.current, () => setResult(claimed));
      } catch (err) {
        fx.current?.cancel();
        setError(claimErrorText(err));
      } finally {
        setBusy(false);
        setProgress(null);
      }
      return;
    }
    if (!wallet || !campaign || !provider || !params) {
      return fx.current?.cancel();
    }
    setBusy(true);
    setError(null);
    setProgress("Building the claim…");
    try {
      const problem = await walletProblem(wallet.api);
      if (problem) throw new Error(problem);
      const chain = providerOf(provider);
      const claimed = await claimWithWallet({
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
      });
      await revealFx(fx.current, () => setResult(claimed));
    } catch (err) {
      fx.current?.cancel();
      setError(claimErrorText(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <>
      <Card
        index="001"
        title={"Load\nthe campaign"}
        subtitle="The campaign JSON its creator shared."
      >
        <label className={field}>
          Campaign JSON
          <input
            type="file"
            accept=".json,application/json"
            onChange={onFile}
          />
        </label>
        <div className={row}>
          <input
            className={wide}
            type="url"
            aria-label="Campaign JSON URL"
            placeholder="or https://…/campaign.json"
            value={urlText}
            onChange={(e) => setUrlText(e.target.value)}
          />
          <button
            type="button"
            className="px-6 py-3"
            onClick={() => loadUrl(urlText)}
          >
            Load
          </button>
        </div>
        {demo && (
          <button
            type="button"
            onClick={() => {
              setCampaign(demoCampaign());
              setLoadError(null);
              setResult(null);
              setError(null);
            }}
          >
            Load sample campaign (demo)
          </button>
        )}
        {loadError && <p className={danger}>{loadError}</p>}
        <ResultSwap state={campaign?.root ?? ""}>
          {campaign && (
            <>
              <div
                className={`mt-4 flex items-end justify-between gap-4 ${panel}`}
              >
                <DotMatrix
                  value={campaign.total_leaves.toLocaleString("en-US")}
                  caption="beneficiaries"
                  size="lg"
                />
                <CheckMark />
              </div>
              <Rows>
                <Row label="Campaign loaded">
                  {campaign.total_leaves} beneficiaries
                </Row>
                <Row label="Merkle root">
                  <Short value={campaign.root} />
                </Row>
                {campaign.id && (
                  <Row label="Campaign id (NFT, from the JSON)">
                    <Short value={campaign.id.unit} />
                  </Row>
                )}
              </Rows>
            </>
          )}
        </ResultSwap>
        {!campaign?.id && (
          <label className={`mt-4 ${field}`}>
            Campaign id (NFT)
            <input
              className="font-mono text-[0.8rem]"
              spellCheck={false}
              placeholder="policy id ++ asset name (120 hex characters)"
              value={idText}
              onChange={(e) => setIdText(e.target.value)}
            />
          </label>
        )}
        {campaign && !campaign.id && (
          <p className={muted}>
            This campaign JSON has no campaign id (it was saved before Create):
            enter the id the creator shared.
          </p>
        )}
      </Card>

      <Card
        index="002"
        rail
        title={"Claim\nyour tokens"}
        subtitle="They go to a vesting position of this wallet."
      >
        {/* The button is disabled once there is a result: the result replaces it. */}
        {/* The result replaces this, with the radial transition from the
            Claim button (radialSwap.ts). */}
        <div>
          {result ? (
            <>
              <Done>Claimed</Done>
              <Rows>
                <Row label="Transaction">
                  <a
                    href={explorerTxUrl(result.txHash)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Short value={result.txHash} />
                  </a>
                </Row>
                <Row label="Claimed">
                  {result.amount.toLocaleString("en-US")} tokens
                </Row>
                <Row label="Vesting UTxO">
                  <Short
                    value={vestingUtxoText(
                      result.txHash,
                      result.vestingOutputIndex,
                    )}
                  />
                </Row>
                <Row label="Vesting address">
                  <Short value={result.vestingAddress} />
                </Row>
              </Rows>
            </>
          ) : (
            <>
              {!campaign && <ClaimPlaceholder />}
              {blocker ? (
                <p className={muted}>{blocker}</p>
              ) : lookupError ? (
                <p className={danger}>{lookupError}</p>
              ) : lookup === null ? (
                <StatusChip>Looking up this wallet in the campaign…</StatusChip>
              ) : (
                <>
                  {lookup.status !== "not-listed" && (
                    <PaintedPanel
                      palette="violet"
                      label="Claim"
                      serial="002"
                      tag="Claim"
                      className="mb-4"
                    >
                      <DotMatrix
                        tone="ink"
                        value={lookup.leaf.amount.toLocaleString("en-US")}
                        caption={
                          lookup.status === "eligible"
                            ? "tokens to claim"
                            : "tokens claimed"
                        }
                        size="lg"
                      />
                    </PaintedPanel>
                  )}
                  <p className={lookup.status === "eligible" ? "" : notice}>
                    {eligibilityText(lookup)}
                  </p>
                </>
              )}
              <button
                type="button"
                className={`mt-4 ${primary}`}
                disabled={
                  lookup?.status !== "eligible" || busy || result !== null
                }
                aria-busy={busy}
                onClick={(e) => {
                  fx.current = startActionFx(
                    originOf(e),
                    demo ? DEMO_BUSY_TEXT : "Confirm in your wallet…",
                  );
                  void claim();
                }}
              >
                {busy ? "Claiming…" : "Claim"}
              </button>
              {progress && <StatusChip>{progress}</StatusChip>}
            </>
          )}
        </div>
        {error && <p className={`mt-4 ${danger}`}>{error}</p>}
      </Card>
      {!campaign && (
        <GradientCards label="How claiming works" steps={CLAIM_STEPS} />
      )}
    </>
  );
}

/** The steps of a claim, under the main card until a campaign is loaded. */
const CLAIM_STEPS: readonly [Step, Step, Step] = [
  {
    title: "Load the campaign",
    text: "The JSON its creator shared.",
  },
  {
    title: "Check eligibility",
    text: "Connect the wallet on the list.",
  },
  {
    title: "Claim into a vesting position",
    text: "Your tokens then vest linearly.",
  },
];

/** The rail before a campaign is loaded: what a claim will show. */
function ClaimPlaceholder() {
  return (
    <PaintedPanel
      palette="violet"
      label="Claim"
      serial="002"
      tag="Claim"
      empty
      className="mb-4"
    >
      <DotMatrix value="0" caption="tokens to claim" tone="ink" />
    </PaintedPanel>
  );
}
