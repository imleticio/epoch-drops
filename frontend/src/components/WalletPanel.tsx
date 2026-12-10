// Connect a CIP-30 browser wallet with MeshJS's BrowserWallet. Refuses
// wallets that are not on a testnet (the app runs on preprod).
import { BrowserWallet } from "@meshsdk/core";
import { useState } from "react";

import { addressNetworkError, walletNetworkError } from "../lib/network.js";

export interface ConnectedWallet {
  name: string;
  address: string;
  api: BrowserWallet;
}

interface Props {
  wallet: ConnectedWallet | null;
  onChange: (wallet: ConnectedWallet | null) => void;
}

export function WalletPanel({ wallet, onChange }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const installed = BrowserWallet.getInstalledWallets();

  async function connect(name: string) {
    setBusy(true);
    setError(null);
    try {
      const api = await BrowserWallet.enable(name);
      const address = await api.getChangeAddress();
      const problem =
        walletNetworkError(await api.getNetworkId()) ??
        addressNetworkError(address);
      if (problem) {
        setError(problem);
        onChange(null);
      } else {
        onChange({ name, address, api });
      }
    } catch (err) {
      setError(`Could not connect ${name}: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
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
