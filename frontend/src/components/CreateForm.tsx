// Campaign terms: reward token from the wallet, vesting dates, claim
// deadline, the schedule and fee preview, then sign and submit the Create.
// Shown before the CSV is valid too (submit disabled, the schedule preview
// live); the terms themselves are kept by the caller across CSV changes.
import type { UTxO } from "@meshsdk/core";
import {
  type CreateWithWalletResult,
  createCampaignWithWallet,
  fetchChainParams,
  type MerkleCampaign,
} from "epoch-drops-off-chain";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ProviderConfig } from "../lib/config.js";
import {
  createErrorText,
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
import {
  DEMO_BUSY_TEXT,
  demoCreateResult,
  demoWait,
  withDemoToken,
} from "../lib/demo.js";
import { downloadJson } from "../lib/files.js";
import { providerOf } from "../lib/provider.js";
import { campaignDownload } from "../lib/review.js";
import { walletProblem } from "../lib/wallet.js";
import { DotMatrix } from "./DotMatrix.js";
import { PaintedPanel } from "./Painted.js";
import {
  type ActionFx,
  originOf,
  revealFx,
  startActionFx,
} from "./radialSwap.js";
import { SchedulePreview } from "./SchedulePreview.js";
import {
  Done,
  danger,
  muted,
  primary,
  Row,
  Rows,
  Short,
  StatusChip,
} from "./ui.js";
import type { ConnectedWallet } from "./WalletPanel.js";

const NETWORK = "preprod";

/** The form's inputs, as the date-time and select values. */
export interface Terms {
  start: string;
  end: string;
  deadline: string;
  tokenUnit: string;
}

/** Start now, 30-day vesting, claims close 7 days after; no token yet. */
export function defaultTerms(now: number): Terms {
  const s = defaultSchedule(now);
  return {
    start: toDateTimeLocal(s.vestingStart),
    end: toDateTimeLocal(s.vestingEnd),
    deadline: toDateTimeLocal(s.claimDeadline),
    tokenUnit: "",
  };
}

interface Props {
  wallet: ConnectedWallet | null;
  /** Null until the CSV is valid: the form shows, submit stays disabled. */
  campaign: MerkleCampaign | null;
  provider: ProviderConfig | null;
  platform: PlatformAddress;
  terms: Terms;
  onTerms: (patch: Partial<Terms>) => void;
  /** Shown instead of the checks while there is no campaign. */
  emptyText: string;
  /** Demo mode: no provider or platform needed; Create is simulated. */
  demo?: boolean;
}

/** The rail's denser fields: smaller caption gap and controls. */
const compactField = "flex min-w-0 flex-col gap-1.5 text-[0.8rem] text-muted";
const compactInput = "px-3 py-2 text-sm";

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

export function CreateForm({
  wallet,
  campaign,
  provider,
  platform,
  terms,
  onTerms,
  emptyText,
  demo = false,
}: Props) {
  const { start, end, deadline, tokenUnit } = terms;
  const [utxos, setUtxos] = useState<UTxO[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreateWithWalletResult | null>(null);
  // The press effect, started on Create (radialSwap.ts).
  const fx = useRef<ActionFx | null>(null);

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

  const tokens = useMemo(
    () => (demo ? withDemoToken(walletTokens(utxos)) : walletTokens(utxos)),
    [utxos, demo],
  );
  const token = tokens.find((t) => t.unit === tokenUnit) ?? null;
  const schedule = {
    vestingStart: fromDateTimeLocal(start),
    vestingEnd: fromDateTimeLocal(end),
    claimDeadline: fromDateTimeLocal(deadline),
  };
  const errors = campaign
    ? validateCreateForm({
        total: campaign.total,
        token,
        ...schedule,
        now: Date.now(),
      })
    : [];
  const { needed } = feePreview(campaign?.total ?? 0n);

  const blocker = !wallet
    ? "Connect a preprod wallet first."
    : demo
      ? null
      : !platform.ok
        ? platform.error
        : !provider
          ? "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to submit."
          : null;
  const canCreate =
    campaign !== null && !blocker && errors.length === 0 && !busy && !result;

  async function create() {
    if (!campaign) return fx.current?.cancel();
    if (demo) {
      if (!wallet || !token) return fx.current?.cancel();
      setBusy(true);
      setError(null);
      try {
        await demoWait();
        const created = demoCreateResult(campaign, Date.now());
        await revealFx(fx.current, () => setResult(created));
      } catch (err) {
        fx.current?.cancel();
        setError(messageOf(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!wallet || !platform.ok || !provider || !token) {
      return fx.current?.cancel();
    }
    setBusy(true);
    setError(null);
    try {
      const problem = await walletProblem(wallet.api);
      if (problem) throw new Error(problem);
      const chainProvider = providerOf(provider);
      const created = await createCampaignWithWallet({
        wallet: wallet.api,
        fetchChainParams: () => fetchChainParams(chainProvider, NETWORK),
        fetchAddressUtxos: (a) => chainProvider.fetchAddressUTxOs(a),
        campaign,
        rewardToken: { policyId: token.policyId, assetName: token.assetName },
        ...schedule,
        platform: platform.address,
        network: NETWORK,
      });
      await revealFx(fx.current, () => setResult(created));
    } catch (err) {
      fx.current?.cancel();
      setError(createErrorText(err));
    } finally {
      setBusy(false);
    }
  }

  // After Create: the version 2 file, with the campaign id, for beneficiaries.
  function download(created: CreateWithWalletResult) {
    if (!campaign) return;
    const { fileName, json } = campaignDownload(campaign, {
      policyId: created.policyId,
      nftName: created.nftName,
      unit: created.unit,
      txHash: created.txHash,
      network: NETWORK,
    });
    downloadJson(fileName, json);
  }

  // The result replaces the whole form (the rail card keeps its place), with
  // the radial transition from the Create button (radialSwap.ts).
  return (
    <div>
      {result ? (
        <>
          <Done>Campaign created</Done>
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
            <Row label="Campaign address">
              <Short value={result.campaignAddress} />
            </Row>
            <Row label="Campaign id (NFT)">
              <Short value={result.unit} />
            </Row>
          </Rows>
          <button type="button" onClick={() => download(result)}>
            Download campaign JSON (share with beneficiaries)
          </button>
        </>
      ) : (
        <div>
          {/* Compact for the rail: the action stays in the first viewport and
              the whole card fits the sticky rail; the schedule chart comes
              last. */}
          <div className="grid gap-2 sm:grid-cols-3 desk:grid-cols-1">
            <label className={`sm:col-span-3 desk:col-span-1 ${compactField}`}>
              Reward token
              <select
                className={compactInput}
                value={tokenUnit}
                onChange={(e) => onTerms({ tokenUnit: e.target.value })}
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
            <label className={compactField}>
              Vesting start
              <input
                className={compactInput}
                type="datetime-local"
                value={start}
                onChange={(e) => onTerms({ start: e.target.value })}
              />
            </label>
            <label className={compactField}>
              Vesting end
              <input
                className={compactInput}
                type="datetime-local"
                value={end}
                onChange={(e) => onTerms({ end: e.target.value })}
              />
            </label>
            <label className={compactField}>
              Claim deadline
              <input
                className={compactInput}
                type="datetime-local"
                value={deadline}
                onChange={(e) => onTerms({ deadline: e.target.value })}
              />
            </label>
          </div>
          {/* The screen's key figure: painted. */}
          <PaintedPanel
            palette="lilac"
            label="Needed"
            serial="001"
            tag="Create"
            empty={!campaign}
            className="mt-3"
          >
            <DotMatrix
              value={needed.toLocaleString("en-US")}
              caption="tokens needed"
              tone="ink"
            />
          </PaintedPanel>
          <p className={`mt-2 mb-2.5 text-xs ${muted}`}>
            {campaign
              ? `${feePreviewText(campaign.total)} (the wallet needs ${needed.toLocaleString("en-US")})`
              : "Add the beneficiaries to see the fee."}
          </p>
          {campaign && errors.length > 0 && (
            <ul className={`${danger} my-3 list-disc pl-5 text-sm`}>
              {errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className={primary}
            disabled={!canCreate}
            aria-busy={busy}
            onClick={(e) => {
              fx.current = startActionFx(
                originOf(e),
                demo ? DEMO_BUSY_TEXT : "Confirm in your wallet…",
              );
              void create();
            }}
          >
            {busy ? "Signing and submitting…" : "Create campaign"}
          </button>
          {busy && (
            <StatusChip>
              {demo ? DEMO_BUSY_TEXT : "Confirm in your wallet…"}
            </StatusChip>
          )}
          {campaign ? (
            blocker && <p className={`mt-3 text-sm ${muted}`}>{blocker}</p>
          ) : (
            <p className={`mt-3 text-sm ${muted}`}>{emptyText}</p>
          )}
          {error && <p className={`mt-3 text-sm ${danger}`}>{error}</p>}
          <div className="mt-3 rounded-panel bg-surface-2 px-4 py-3">
            <SchedulePreview schedule={schedule} rows={5} />
          </div>
        </div>
      )}
    </div>
  );
}
