// Connect a CIP-30 browser wallet with MeshJS's BrowserWallet. Refuses
// wallets that are not on a testnet (the app runs on preprod), re-checks the
// network whenever the window regains focus, and keeps looking for wallets
// that inject window.cardano after first paint.
import { BrowserWallet, type Wallet } from "@meshsdk/core";
import { useEffect, useState } from "react";

import {
  type Connected,
  connectWallet,
  walletProblem,
  watchInstalledWallets,
} from "../lib/wallet.js";

export type ConnectedWallet = Connected<BrowserWallet>;

interface Props {
  wallet: ConnectedWallet | null;
  onChange: (wallet: ConnectedWallet | null) => void;
}

export function WalletPanel({ wallet, onChange }: Props) {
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

  return (
    <section>
      <h2>1. Wallet</h2>
      {wallet ? (
        <p>
          Connected <strong>{wallet.name}</strong>:{" "}
          <code>{wallet.address}</code>{" "}
          <button type="button" onClick={() => onChange(null)}>
            Disconnect
          </button>
        </p>
      ) : installed.length === 0 ? (
        <p className="muted">
          No CIP-30 wallet found. Install one (e.g. Eternl or Lace) and set it
          to preprod.
        </p>
      ) : (
        <div className="row">
          {installed.map((w) => (
            <button
              key={w.id}
              type="button"
              disabled={busy}
              onClick={() => connect(w.id)}
            >
              <img src={w.icon} alt="" width={20} height={20} /> {w.name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
