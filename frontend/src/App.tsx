import { useState } from "react";

import { ClaimCampaign } from "./components/ClaimCampaign.js";
import { CreateCampaign } from "./components/CreateCampaign.js";
import { VestingPositions } from "./components/VestingPositions.js";
import { type ConnectedWallet, WalletPanel } from "./components/WalletPanel.js";
import { claimLinkParams } from "./lib/claim.js";
import { resolveConfig } from "./lib/config.js";
import { resolvePlatformAddress } from "./lib/create.js";

const config = resolveConfig(__APP_ENV__);
const createPlatform = resolvePlatformAddress(__APP_ENV__.PLATFORM_ADDRESS);
const claimPlatform = resolvePlatformAddress(
  __APP_ENV__.PLATFORM_ADDRESS,
  "Claim",
);

type View = "create" | "claim" | "vesting";

// A claim link (?campaign=…) opens the Claim view.
const initialView = (): View =>
  claimLinkParams(window.location.search).campaignId ? "claim" : "create";

export function App() {
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [view, setView] = useState<View>(initialView);

  return (
    <main>
      <header>
        <h1>Epoch Drops</h1>
        <p className="muted">Vesting airdrops on Cardano · {config.network}</p>
        <nav className="row" aria-label="Screens">
          <button
            type="button"
            aria-pressed={view === "create"}
            onClick={() => setView("create")}
          >
            Create campaign
          </button>
          <button
            type="button"
            aria-pressed={view === "claim"}
            onClick={() => setView("claim")}
          >
            Claim
          </button>
          <button
            type="button"
            aria-pressed={view === "vesting"}
            onClick={() => setView("vesting")}
          >
            Vesting
          </button>
        </nav>
      </header>
      {config.problems.length > 0 && (
        <ul className="notice">
          {config.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <WalletPanel wallet={wallet} onChange={setWallet} />
      {view === "create" ? (
        <CreateCampaign
          wallet={wallet}
          provider={config.provider}
          platform={createPlatform}
        />
      ) : view === "claim" ? (
        <ClaimCampaign
          wallet={wallet}
          provider={config.provider}
          platform={claimPlatform}
        />
      ) : (
        <VestingPositions wallet={wallet} provider={config.provider} />
      )}
    </main>
  );
}
