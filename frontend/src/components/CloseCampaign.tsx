// "Close" screen: campaign JSON (version 2, with the campaign id) or the id
// typed → read the campaign (remaining tokens, deadline, owner) → after the
// claim deadline the owner closes it: the NFT is burned and the unclaimed
// tokens and ADA go back to the owner's wallet.
import {
  CAMPAIGN_FEE_BPS,
  type CloseLookup,
  type CloseWithWalletResult,
  campaignScript,
  chainTime,
  closeWithWallet,
  fetchChainParams,
  lookupClose,
  type ParsedCampaign,
  VESTING_SCRIPT_HASH,
} from "epoch-drops-off-chain";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

import {
  campaignPolicyProblem,
  formatUtc,
  loadCampaignJson,
} from "../lib/claim.js";
import {
  closeBlocker,
  closeErrorText,
  closeState,
  remainingText,
  resolveCloseCampaignId,
} from "../lib/close.js";
import type { ProviderConfig } from "../lib/config.js";
import {
  assetLabel,
  explorerTxUrl,
  type PlatformAddress,
} from "../lib/create.js";
import { readTextFile } from "../lib/files.js";
import { providerOf } from "../lib/provider.js";
import { walletProblem } from "../lib/wallet.js";
import { DotMatrix } from "./DotMatrix.js";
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
  Short,
  StatusChip,
} from "./ui.js";
import type { ConnectedWallet } from "./WalletPanel.js";

const NETWORK = "preprod";
/** How often the deadline countdown refreshes. */
const TICK_MS = 30_000;

interface Props {
  wallet: ConnectedWallet | null;
  provider: ProviderConfig | null;
  platform: PlatformAddress;
  /** Demo mode: Close is not simulated (the screen says so). */
  demo?: boolean;
}

export function CloseCampaign({
  wallet,
  provider,
  platform,
  demo = false,
}: Props) {
  const [idText, setIdText] = useState("");
  const [campaign, setCampaign] = useState<ParsedCampaign | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lookup, setLookup] = useState<CloseLookup | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CloseWithWalletResult | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // The press effect, started on Close (radialSwap.ts).
  const fx = useRef<ActionFx | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const campaignId = resolveCloseCampaignId(campaign, idText, NETWORK);
  const policyId = campaignId.ok ? campaignId.policyId : "";
  const nftName = campaignId.ok ? campaignId.nftName : "";

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const read = await readTextFile(file);
    const loaded = read.ok
      ? loadCampaignJson(read.text)
      : { ok: false as const, error: read.error };
    setCampaign(loaded.ok ? loaded.campaign : null);
    setLoadError(loaded.ok ? null : loaded.error);
    setResult(null);
    setError(null);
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
  // before any chain lookup (lookupClose checks it again).
  const derived = useMemo(() => {
    if (!params) return null;
    try {
      return { policyId: campaignScript(params, NETWORK).policyId };
    } catch (err) {
      return { error: closeErrorText(err) };
    }
  }, [params]);

  const blocker =
    closeBlocker({
      demo,
      wallet: wallet !== null,
      provider: provider !== null,
      platform,
      campaignId,
    }) ??
    (derived === null
      ? null
      : "error" in derived
        ? derived.error
        : campaignPolicyProblem(policyId, derived.policyId));

  // Read the campaign whenever the inputs change (and after a Close).
  useEffect(() => {
    setLookup(null);
    setLookupError(null);
    if (blocker || !wallet || !provider || !params || result) return;
    let active = true;
    const chain = providerOf(provider);
    lookupClose({
      fetchAddressUtxos: (a) => chain.fetchAddressUTxOs(a),
      params,
      network: NETWORK,
      nftName,
      policyId,
      address: wallet.address,
    })
      .then((l) => active && setLookup(l))
      .catch((err) => active && setLookupError(closeErrorText(err)));
    return () => {
      active = false;
    };
  }, [blocker, wallet, provider, params, nftName, policyId, result]);

  const state = lookup ? closeState(lookup, now) : null;
  const found = lookup?.status === "found" ? lookup : null;

  async function close() {
    if (!wallet || !provider || !params || !state?.canClose) {
      return fx.current?.cancel();
    }
    setBusy(true);
    setError(null);
    try {
      const problem = await walletProblem(wallet.api);
      if (problem) throw new Error(problem);
      const chain = providerOf(provider);
      const closed = await closeWithWallet({
        wallet: wallet.api,
        fetchAddressUtxos: (a) => chain.fetchAddressUTxOs(a),
        fetchChainParams: () => fetchChainParams(chain, NETWORK),
        chainTime: () => chainTime(chain),
        params,
        network: NETWORK,
        nftName,
        policyId,
      });
      await revealFx(fx.current, () => setResult(closed));
    } catch (err) {
      fx.current?.cancel();
      setError(closeErrorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card
        index="001"
        title={"Open\nyour campaign"}
        subtitle="The campaign JSON you saved after Create, or its id."
      >
        <label className={field}>
          Campaign JSON
          <input
            type="file"
            accept=".json,application/json"
            onChange={onFile}
          />
        </label>
        {loadError && <p className={danger}>{loadError}</p>}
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
            enter the id Create showed.
          </p>
        )}
        <ResultSwap state={found?.utxoRef ?? ""}>
          {found && (
            <>
              <div
                className={`mt-4 flex items-end justify-between gap-4 ${panel}`}
              >
                <DotMatrix
                  value={found.remaining.toLocaleString("en-US")}
                  caption={`${assetLabel(found.rewardToken.assetName)} left`}
                  size="lg"
                />
                {found.isOwner && <CheckMark />}
              </div>
              <Rows>
                {campaignId.ok && (
                  <Row label="Campaign id (NFT)">
                    <Short value={campaignId.policyId + campaignId.nftName} />
                  </Row>
                )}
                <Row label="Claim deadline">
                  {formatUtc(found.claimDeadline)}
                </Row>
                <Row label="Owner">
                  {found.isOwner ? (
                    "This wallet"
                  ) : (
                    <Short value={found.owner} />
                  )}
                </Row>
                <Row label="Campaign UTxO">
                  <Short value={found.utxoRef} />
                </Row>
              </Rows>
            </>
          )}
        </ResultSwap>
      </Card>

      <Card
        index="002"
        rail
        title={"Close\nthe campaign"}
        subtitle="After the claim deadline: burn the NFT, recover what is left."
      >
        {/* The result replaces this, with the radial transition from the
            Close button (radialSwap.ts). */}
        <div>
          {result ? (
            <>
              <Done>Closed</Done>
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
                <Row label="Returned">
                  {result.returned.toLocaleString("en-US")}{" "}
                  {assetLabel(result.rewardToken.assetName)} tokens
                </Row>
                <Row label="Sent to">
                  <Short value={result.recipient} />
                </Row>
                <Row label="Burned NFT">
                  <Short value={result.unit} />
                </Row>
              </Rows>
            </>
          ) : (
            <>
              <PaintedPanel
                palette="lilac"
                label="Close"
                serial="002"
                tag="Close"
                empty={!found}
                className="mb-4"
              >
                <DotMatrix
                  tone="ink"
                  value={(found?.remaining ?? 0n).toLocaleString("en-US")}
                  caption="tokens to recover"
                  size={found ? "lg" : undefined}
                />
              </PaintedPanel>
              {blocker ? (
                <p className={muted}>{blocker}</p>
              ) : lookupError ? (
                <p className={danger}>{lookupError}</p>
              ) : lookup === null || state === null ? (
                <StatusChip>Reading the campaign…</StatusChip>
              ) : (
                <>
                  <p className={state.canClose ? "" : notice}>
                    {state.message}
                  </p>
                  {found && <p className={muted}>{remainingText(found)}</p>}
                </>
              )}
              <button
                type="button"
                className={`mt-4 ${primary}`}
                disabled={!state?.canClose || busy || result !== null}
                aria-busy={busy}
                onClick={(e) => {
                  fx.current = startActionFx(
                    originOf(e),
                    "Confirm in your wallet…",
                  );
                  void close();
                }}
              >
                {busy ? "Closing…" : "Close campaign"}
              </button>
            </>
          )}
        </div>
        {error && <p className={`mt-4 ${danger}`}>{error}</p>}
      </Card>
    </>
  );
}
