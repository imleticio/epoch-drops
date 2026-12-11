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
import { useCallback, useEffect, useState } from "react";

import type { ProviderConfig } from "../lib/config.js";
import { explorerTxUrl } from "../lib/create.js";
import { providerOf } from "../lib/provider.js";
import {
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
import type { ConnectedWallet } from "./WalletPanel.js";

const NETWORK = "preprod";

interface Props {
  wallet: ConnectedWallet | null;
  provider: ProviderConfig | null;
}

export function VestingPositions({ wallet, provider }: Props) {
  const [positions, setPositions] = useState<VestingPosition[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [busyRef, setBusyRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WithdrawWithWalletResult | null>(null);

  const blocker = vestingBlocker({
    wallet: wallet !== null,
    provider: provider !== null,
  });

  const refresh = useCallback(async () => {
    setListError(null);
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
  }, [wallet, provider]);

  useEffect(() => {
    setResult(null);
    setError(null);
    void refresh();
  }, [refresh]);

  async function withdraw(position: VestingPosition) {
    if (!wallet || !provider) return;
    setBusyRef(position.ref);
    setError(null);
    setResult(null);
    try {
      const problem = await walletProblem(wallet.api);
      if (problem) throw new Error(problem);
      const chain = providerOf(provider);
      setResult(
        await withdrawWithWallet({
          wallet: wallet.api,
          fetcher: chain,
          fetchChainParams: () => fetchChainParams(chain, NETWORK),
          network: NETWORK,
          utxo: position.utxo.input,
          beneficiary: wallet.address,
        }),
      );
    } catch (err) {
      setError(withdrawErrorText(err));
    } finally {
      setBusyRef(null);
    }
  }

  return (
    <section>
      <h2>2. Vesting positions</h2>
      {blocker ? (
        <p className="muted">{blocker}</p>
      ) : listError ? (
        <p className="error">{listError}</p>
      ) : positions === null ? (
        <p className="muted">Reading this wallet's vesting positions…</p>
      ) : positions.length === 0 ? (
        <p className="notice">{NO_POSITIONS_TEXT}</p>
      ) : (
        <ul className="positions">
          {positions.map((p) => (
            <li key={p.ref}>
              <progress max={100} value={releasedPercent(p)}>
                {releasedPercent(p)}%
              </progress>
              <p>{releasedText(p)}</p>
              <p className="muted">{scheduleText(p)}</p>
              <p className="muted">
                UTxO <code>{p.ref}</code>
              </p>
              <button
                type="button"
                disabled={p.withdrawable === 0n || busyRef !== null}
                onClick={() => withdraw(p)}
              >
                {busyRef === p.ref ? "Withdrawing…" : withdrawButtonText(p)}
              </button>
            </li>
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
          <dt>Withdrawn</dt>
          <dd>
            {withdrawnText(
              result.withdrawn,
              result.remaining,
              result.position.token.assetName,
            )}
          </dd>
        </dl>
      )}
    </section>
  );
}
