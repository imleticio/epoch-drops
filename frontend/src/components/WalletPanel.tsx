// Connect a CIP-30 browser wallet with MeshJS's BrowserWallet. Refuses
// wallets that are not on a testnet (the app runs on preprod), re-checks the
// network whenever the window regains focus, and keeps looking for wallets
// that inject window.cardano after first paint. Rendered as the top bar's
// wallet chip (an identicon of the address, the address and the network) with
// a small menu: the wallets to connect, or the connected address and
// Disconnect.
import { BrowserWallet, type Wallet } from "@meshsdk/core";
import { useEffect, useId, useRef, useState } from "react";

import { demoWallet } from "../lib/demo.js";
import { middleTruncate } from "../lib/format.js";
import {
  type Connected,
  connectWallet,
  walletProblem,
  watchInstalledWallets,
} from "../lib/wallet.js";
import { Identicon } from "./Identicon.js";
import { ResultSwap } from "./ResultSwap.js";
import { danger, muted, small } from "./ui.js";

/** A compact wallet row of the menu: avatar, name, action. */
const row =
  "flex w-full min-w-0 items-center gap-3 rounded-full bg-surface-3/60 p-1.5 pr-2 text-left";

export type ConnectedWallet = Connected<BrowserWallet>;

interface Props {
  wallet: ConnectedWallet | null;
  onChange: (wallet: ConnectedWallet | null) => void;
  /** Demo mode: also offer a fake preprod wallet. */
  demo?: boolean;
}

export function WalletPanel({ wallet, onChange, demo = false }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [installed, setInstalled] = useState<Wallet[]>([]);

  useEffect(
    () =>
      watchInstalledWallets(
        () => BrowserWallet.getInstalledWallets(),
        setInstalled,
        { target: window },
      ),
    [],
  );

  // The user may switch the wallet to mainnet after connecting.
  useEffect(() => {
    if (!wallet) return;
    let active = true;
    const recheck = async () => {
      const problem = await walletProblem(wallet.api);
      if (active && problem) {
        setError(problem);
        onChange(null);
      }
    };
    window.addEventListener("focus", recheck);
    return () => {
      active = false;
      window.removeEventListener("focus", recheck);
    };
  }, [wallet, onChange]);

  async function connect(name: string) {
    setBusy(true);
    setError(null);
    const result = await connectWallet(name, (id) => BrowserWallet.enable(id));
    if (result.ok) {
      onChange(result.wallet);
    } else {
      setError(result.error);
      onChange(null);
    }
    setBusy(false);
  }

  const icon = installed.find((w) => w.id === wallet?.name)?.icon;

  // The menu: closes on Escape, on a click outside, and once connected;
  // opens to show an error.
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: close when the wallet changes
  useEffect(() => setOpen(false), [wallet]);
  useEffect(() => {
    if (error) setOpen(true);
  }, [error]);

  return (
    <div ref={root} className="relative flex items-center gap-2">
      {!wallet && <NetworkBadge />}
      <div ref={trigger}>
        <ResultSwap state={wallet ? "connected" : "disconnected"}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen((o) => !o)}
            className={
              wallet
                ? "h-10 gap-[0.5625rem] bg-surface py-0 pr-3 pl-[0.3125rem] text-xs font-medium"
                : "h-10 bg-fg px-[1.125rem] py-0 text-xs font-semibold text-bg enabled:hover:bg-white"
            }
          >
            {wallet ? (
              <>
                <span className="grid size-[1.875rem] shrink-0 place-items-center rounded-full bg-well ring-1 ring-line ring-inset">
                  <Identicon
                    address={wallet.address}
                    className="size-[1.125rem]"
                  />
                </span>
                <span className="flex flex-col items-start leading-[1.15]">
                  <code className="text-xs" title={wallet.address}>
                    <span className="hidden sm:inline">
                      {middleTruncate(wallet.address, 12, 4)}
                    </span>
                    <span className="sm:hidden">
                      …{wallet.address.slice(-4)}
                    </span>
                  </code>
                  <span className="hidden items-center gap-[0.3125rem] font-mono text-[0.65625rem] tracking-[0.04em] text-green sm:inline-flex">
                    <span
                      className="size-[0.3125rem] rounded-full bg-green"
                      aria-hidden="true"
                    />
                    Preprod
                  </span>
                </span>
                <svg
                  viewBox="0 0 10 10"
                  className="size-2.5 fill-none stroke-muted stroke-[1.6]"
                  aria-hidden="true"
                >
                  <path d="M2 3.5 5 6.5 8 3.5" />
                </svg>
              </>
            ) : (
              "Connect wallet"
            )}
          </button>
        </ResultSwap>
      </div>
      <div
        id={menuId}
        hidden={!open}
        className="absolute top-full right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-panel bg-surface-2 p-3 shadow-[0_16px_48px_rgb(0_0_0/0.5)]"
      >
        {wallet ? (
          <>
            <div className="flex min-w-0 items-center gap-3">
              <Avatar icon={icon} />
              <p className="m-0 min-w-0 flex-1 leading-tight">
                <strong className="block truncate text-sm font-semibold capitalize">
                  {wallet.name}
                </strong>
                <span className="text-xs text-green">Connected · preprod</span>
              </p>
            </div>
            <code className="mt-3 block text-[0.7rem] break-all text-muted">
              {wallet.address}
            </code>
            <button
              type="button"
              className="mt-3 w-full"
              onClick={() => onChange(null)}
            >
              Disconnect
            </button>
          </>
        ) : installed.length === 0 && !demo ? (
          <p className={`m-0 text-sm ${muted}`}>
            No CIP-30 wallet found. Install one (e.g. Eternl or Lace) and set it
            to preprod.
          </p>
        ) : (
          <div className="grid gap-2">
            <p className={`m-0 mb-1 text-xs ${muted}`}>
              Any CIP-30 wallet set to preprod.
            </p>
            {demo && (
              <button
                type="button"
                className={`group ${row}`}
                disabled={busy}
                onClick={() =>
                  // The demo API answers every call the app makes on a wallet.
                  onChange(demoWallet() as unknown as ConnectedWallet)
                }
              >
                <Avatar icon={undefined} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                  Demo wallet
                </span>
                <span className={small}>Use</span>
              </button>
            )}
            {installed.map((w) => (
              <button
                key={w.id}
                type="button"
                className={`group ${row}`}
                disabled={busy}
                onClick={() => connect(w.id)}
              >
                <Avatar icon={w.icon} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {w.name}
                </span>
                <span className={small}>Connect</span>
              </button>
            ))}
          </div>
        )}
        {error && <p className={`mb-0 text-sm ${danger}`}>{error}</p>}
      </div>
    </div>
  );
}

/** The app's network, beside "Connect wallet" (from `sm`). */
function NetworkBadge() {
  return (
    <span className="hidden h-7 items-center gap-1.5 rounded-full bg-green/8 px-2.5 font-mono text-[0.65625rem] tracking-[0.04em] text-green sm:inline-flex">
      <span
        className="size-[0.3125rem] rounded-full bg-green"
        aria-hidden="true"
      />
      Preprod
    </span>
  );
}

function Avatar({ icon }: { icon: string | undefined }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-3">
      {icon && <img src={icon} alt="" width={18} height={18} />}
    </span>
  );
}
