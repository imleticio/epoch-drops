import { useState } from "react";

import { CreateCampaign } from "./components/CreateCampaign.js";
import { type ConnectedWallet, WalletPanel } from "./components/WalletPanel.js";
import { resolveConfig } from "./lib/config.js";
import { resolvePlatformAddress } from "./lib/create.js";

const config = resolveConfig(__APP_ENV__);
const platform = resolvePlatformAddress(__APP_ENV__.PLATFORM_ADDRESS);

export function App() {
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);

  return (
    <main>
      <header>
        <h1>Epoch Drops</h1>
        <p className="muted">Vesting airdrops on Cardano · {config.network}</p>
      </header>
      {config.problems.length > 0 && (
        <ul className="notice">
          {config.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <WalletPanel wallet={wallet} onChange={setWallet} />
      <CreateCampaign
        wallet={wallet}
        provider={config.provider}
        platform={platform}
      />
    </main>
  );
}
