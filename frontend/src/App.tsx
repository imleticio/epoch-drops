import { useState } from "react";

import { ClaimCampaign } from "./components/ClaimCampaign.js";
import { CloseCampaign } from "./components/CloseCampaign.js";
import { CreateCampaign } from "./components/CreateCampaign.js";
import { DotGrid } from "./components/DotGrid.js";
import { EpochClock } from "./components/EpochClock.js";
import { EpochEdge } from "./components/EpochEdge.js";
import { ResultSwap } from "./components/ResultSwap.js";
import { Tabs } from "./components/Tabs.js";
import { Logo } from "./components/ui.js";
import { VestingPositions } from "./components/VestingPositions.js";
import { type ConnectedWallet, WalletPanel } from "./components/WalletPanel.js";
import { claimLinkParams } from "./lib/claim.js";
import { resolveConfig } from "./lib/config.js";
import { resolvePlatformAddress } from "./lib/create.js";
import { isDemo } from "./lib/demo.js";

const config = resolveConfig(__APP_ENV__);
// `?demo`: Create, Claim and Withdraw are simulated (src/lib/demo.ts).
const demo = isDemo(window.location.search);
const createPlatform = resolvePlatformAddress(__APP_ENV__.PLATFORM_ADDRESS);
const claimPlatform = resolvePlatformAddress(
  __APP_ENV__.PLATFORM_ADDRESS,
  "Claim",
);
const closePlatform = resolvePlatformAddress(
  __APP_ENV__.PLATFORM_ADDRESS,
  "Close",
);

const DEMO_TITLE =
  "Demo mode: every action is simulated with sample data. Nothing is signed or submitted.";

type View = "create" | "claim" | "vesting" | "close";

const TABS = [
  { id: "create", label: "Create campaign" },
  { id: "claim", label: "Claim" },
  { id: "vesting", label: "Vesting" },
  { id: "close", label: "Close" },
] as const satisfies readonly { id: View; label: string }[];

// A claim link (?campaign=…) opens the Claim view.
const initialView = (): View =>
  claimLinkParams(window.location.search).campaignId ? "claim" : "create";

// A sticky top bar (brand and demo tag, screens, epoch, wallet) whose bottom
// edge is the epoch line, a slim notice only when the config has problems,
// over a centred content grid: each screen's main card on the left and
// its action card in a sticky rail on the right (one column below `desk`).
export function App() {
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [view, setView] = useState<View>(initialView);
  const problems = config.problems.join(" ");

  return (
    <>
      <DotGrid />
      <header className="sticky top-0 z-30 bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-(--page-max) flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:px-6 desk:h-16 desk:flex-nowrap desk:py-0">
          <h1 className="m-0 flex items-center gap-2.5 text-base font-semibold tracking-[-0.02em]">
            <Logo />
            Epoch Drops
          </h1>
          {demo && (
            <span
              title={DEMO_TITLE}
              className="-ml-2 rounded-md bg-violet/12 px-[0.4375rem] py-0.5 font-mono text-[0.6875rem] tracking-[0.06em] whitespace-nowrap text-violet uppercase"
            >
              Demo<span className="sr-only">. {DEMO_TITLE}</span>
            </span>
          )}
          <div className="order-last w-full desk:order-none desk:mx-auto desk:w-auto">
            <Tabs tabs={TABS} value={view} onChange={setView} label="Screens" />
          </div>
          <div className="ml-auto flex items-center gap-3.5 desk:ml-0">
            <EpochClock className="hidden sm:block" />
            <WalletPanel wallet={wallet} onChange={setWallet} demo={demo} />
          </div>
        </div>
        <EpochEdge />
      </header>
      <main className="mx-auto max-w-(--page-max) px-4 pt-4 pb-10 sm:px-6">
        {problems && (
          <div className="mb-4 rounded-panel bg-well px-4 py-2 text-xs desk:rounded-full">
            <span
              className="block min-w-0 truncate text-amber"
              title={problems}
            >
              {problems}
            </span>
          </div>
        )}
        {/* The old screen's cards dissolve as a frozen copy: never
            re-rendered. Main card left, action card in the rail. */}
        <ResultSwap
          state={view}
          cards
          className="grid gap-x-6 desk:grid-cols-[minmax(0,1fr)_var(--rail)] desk:grid-rows-[auto_1fr] desk:items-start"
        >
          {view === "create" ? (
            <CreateCampaign
              wallet={wallet}
              provider={config.provider}
              platform={createPlatform}
              demo={demo}
            />
          ) : view === "claim" ? (
            <ClaimCampaign
              wallet={wallet}
              provider={config.provider}
              platform={claimPlatform}
              demo={demo}
            />
          ) : view === "vesting" ? (
            <VestingPositions
              wallet={wallet}
              provider={config.provider}
              demo={demo}
            />
          ) : (
            <CloseCampaign
              wallet={wallet}
              provider={config.provider}
              platform={closePlatform}
              demo={demo}
            />
          )}
        </ResultSwap>
      </main>
    </>
  );
}
