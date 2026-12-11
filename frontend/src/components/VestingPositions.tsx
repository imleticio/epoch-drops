// "Vesting" screen: the connected wallet's vesting positions (from campaign
// claims) with released vs total, and a withdraw button per position that
// withdraws what has been released with the contracts-library's claimParts.
import {
  fetchChainParams,
  listVestings,
  type VestingPosition,
  type WithdrawWithWalletResult,
  withdrawWithWallet,
} from "epoch-drops-off-chain";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type { ProviderConfig } from "../lib/config.js";
import { assetLabel, defaultSchedule, explorerTxUrl } from "../lib/create.js";
import {
  DEMO_BUSY_TEXT,
  demoPositions,
  demoWait,
  demoWithdraw,
} from "../lib/demo.js";
import { providerOf } from "../lib/provider.js";
import {
  countdownText,
  listErrorText,
  NO_POSITIONS_TEXT,
  releasedPercent,
  releasedText,
  scheduleText,
  vestingBlocker,
  withdrawButtonText,
  withdrawErrorText,
  withdrawnText,
} from "../lib/vesting.js";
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
  Card,
  Done,
  danger,
  muted,
  notice,
  panel,
  primary,
  Row,
  Rows,
  Short,
  StatusChip,
} from "./ui.js";
import { VestingBlocks } from "./VestingBlocks.js";
import type { ConnectedWallet } from "./WalletPanel.js";

const NETWORK = "preprod";

interface Props {
  wallet: ConnectedWallet | null;
  provider: ProviderConfig | null;
  /** Demo mode: a sample position; Withdraw is simulated. */
  demo?: boolean;
}

export function VestingPositions({ wallet, provider, demo = false }: Props) {
  const [positions, setPositions] = useState<VestingPosition[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [busyRef, setBusyRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WithdrawWithWalletResult | null>(null);
  // The press effect, started on Withdraw (radialSwap.ts).
  const fx = useRef<ActionFx | null>(null);

  const blocker = vestingBlocker({
    wallet: wallet !== null,
    provider: demo || provider !== null,
  });

  const refresh = useCallback(async () => {
    setListError(null);
    if (demo) {
      setPositions(wallet ? demoPositions(Date.now()) : null);
      return;
    }
    if (!wallet || !provider) {
      setPositions(null);
      return;
    }
    try {
      setPositions(
        await listVestings(providerOf(provider), wallet.address, {
          network: NETWORK,
        }),
      );
    } catch (err) {
      setPositions(null);
      setListError(listErrorText(err));
    }
  }, [wallet, provider, demo]);

  useEffect(() => {
    setResult(null);
    setError(null);
    void refresh();
  }, [refresh]);

  async function withdraw(position: VestingPosition) {
    if (demo) {
      setBusyRef(position.ref);
      setError(null);
      setResult(null);
      try {
        await demoWait();
        const next = demoWithdraw(position);
        await revealFx(fx.current, () => {
          setResult(next.result);
          setPositions(
            (list) =>
              list?.map((p) => (p.ref === position.ref ? next.position : p)) ??
              null,
          );
        });
      } catch (err) {
        fx.current?.cancel();
        setError(withdrawErrorText(err));
      } finally {
        setBusyRef(null);
      }
      return;
    }
    if (!wallet || !provider) return fx.current?.cancel();
    setBusyRef(position.ref);
    setError(null);
    setResult(null);
    try {
      const problem = await walletProblem(wallet.api);
      if (problem) throw new Error(problem);
      const chain = providerOf(provider);
      const withdrawn = await withdrawWithWallet({
        wallet: wallet.api,
        fetcher: chain,
        fetchChainParams: () => fetchChainParams(chain, NETWORK),
        network: NETWORK,
        utxo: position.utxo.input,
        beneficiary: wallet.address,
      });
      await revealFx(fx.current, () => setResult(withdrawn));
    } catch (err) {
      fx.current?.cancel();
      setError(withdrawErrorText(err));
    } finally {
      setBusyRef(null);
    }
  }

  // The rail's totals over every listed position.
  const available = (positions ?? []).reduce((n, p) => n + p.withdrawable, 0n);
  const locked = (positions ?? []).reduce((n, p) => n + p.locked, 0n);
  const units = new Set((positions ?? []).map((p) => p.unit));
  const unitLabel =
    positions?.length && units.size === 1
      ? assetLabel(positions[0].token.assetName)
      : "tokens";

  return (
    <>
      <Card
        index="001"
        title={"Your vesting\npositions"}
        subtitle="Withdraw what the schedule has released."
      >
        {blocker ? (
          <p className={muted}>{blocker}</p>
        ) : listError ? (
          <p className={danger}>{listError}</p>
        ) : positions === null ? (
          <StatusChip>Reading this wallet's vesting positions…</StatusChip>
        ) : positions.length === 0 ? (
          <p className={notice}>{NO_POSITIONS_TEXT}</p>
        ) : null}
        {(blocker || positions?.length === 0) && <VestingExplainer />}
        {!blocker && !listError && positions && positions.length > 0 && (
          <ul className="mb-4 grid gap-4">
            {positions.map((p) => (
              <PositionCard
                key={p.ref}
                position={p}
                busy={busyRef === p.ref}
                busyText={demo ? DEMO_BUSY_TEXT : "Confirm in your wallet…"}
                disabled={busyRef !== null}
                onWithdraw={(e) => {
                  fx.current = startActionFx(
                    originOf(e),
                    demo ? DEMO_BUSY_TEXT : "Confirm in your wallet…",
                  );
                  void withdraw(p);
                }}
              />
            ))}
          </ul>
        )}
        {!blocker && (
          <button
            type="button"
            disabled={busyRef !== null}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        )}
        {error && <p className={`mt-4 ${danger}`}>{error}</p>}
        <div>
          {result && (
            <>
              <Done>Withdrawal submitted</Done>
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
                <Row label="Withdrawn">
                  {withdrawnText(
                    result.withdrawn,
                    result.remaining,
                    result.position.token.assetName,
                  )}
                </Row>
              </Rows>
            </>
          )}
        </div>
      </Card>
      <Card
        index="002"
        rail
        title="Vesting summary"
        subtitle="Across this wallet's positions."
      >
        {positions && positions.length > 0 ? (
          <>
            {/* The screen's key figure: painted. */}
            <PaintedPanel
              palette="lime"
              label="Available"
              serial="003"
              tag="Withdraw"
            >
              <DotMatrix
                value={fmt(available)}
                caption="available now"
                tone="ink"
              />
            </PaintedPanel>
            <Rows>
              <Row label="Still locked">
                {fmt(locked)} {unitLabel}
              </Row>
              <Row label="Positions">{positions.length}</Row>
            </Rows>
            <p className={`text-sm ${muted}`}>
              Withdraw from each position in the list.
            </p>
          </>
        ) : (
          <p className={`text-sm ${muted}`}>
            {blocker ??
              listError ??
              (positions === null
                ? "Reading this wallet's vesting positions…"
                : NO_POSITIONS_TEXT)}
          </p>
        )}
      </Card>
    </>
  );
}

const fmt = (n: bigint) => n.toLocaleString("en-US");

interface PositionProps {
  position: VestingPosition;
  /** This position's withdrawal is being signed and submitted. */
  busy: boolean;
  /** The status shown while `busy`. */
  busyText: string;
  /** Some withdrawal is in flight. */
  disabled: boolean;
  onWithdraw: (event: MouseEvent<HTMLButtonElement>) => void;
}

/** One vesting position: hero numbers, the block grid, its data, withdraw. */
function PositionCard({
  position: p,
  busy,
  busyText,
  disabled,
  onWithdraw,
}: PositionProps) {
  const percent = releasedPercent(p);
  const countdown = countdownText(p);
  const token = assetLabel(p.token.assetName);
  return (
    <li className={panel}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <DotMatrix value={`${percent}%`} caption="released" size="lg" />
        {countdown && (
          <DotMatrix
            value={countdown}
            label={countdown
              .replace("d", " days")
              .replace("h", " hours")
              .replace("m", " minutes")}
            caption="until fully vested"
          />
        )}
      </div>
      <VestingBlocks position={p} />
      <progress max={100} value={percent} aria-label={releasedText(p)}>
        {percent}%
      </progress>
      <dl className="mt-3 divide-y divide-line">
        <Row label="Released">
          {fmt(p.vested)} of {fmt(p.total)} {token}
        </Row>
        <Row label="Withdrawn">
          {fmt(p.withdrawn)} {token}
        </Row>
        <Row label="Still locked">
          {fmt(p.locked)} {token}
        </Row>
        <Row label="UTxO">
          <code>{p.ref}</code>
        </Row>
      </dl>
      <p className={`mt-2 mb-5 text-sm ${muted}`}>{scheduleText(p)}</p>
      <button
        type="button"
        className={primary}
        disabled={p.withdrawable === 0n || disabled}
        aria-busy={busy}
        onClick={onWithdraw}
      >
        {busy ? "Withdrawing…" : withdrawButtonText(p)}
      </button>
      {busy && <StatusChip>{busyText}</StatusChip>}
    </li>
  );
}

/** No positions to show: how one vests, on the default 30-day schedule. */
function VestingExplainer() {
  const [example] = useState(() => defaultSchedule(Date.now()));
  return (
    <div className="my-4 rounded-panel bg-surface-2 p-4 sm:p-5">
      <p className="m-0 mb-3 text-xs text-muted">How a position vests</p>
      <SchedulePreview schedule={example} />
      <p className="mt-3 mb-0 text-xs text-muted">
        Claimed tokens unlock linearly from the start to the end of the
        schedule; withdraw what has been released at any time.
      </p>
    </div>
  );
}
