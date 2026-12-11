// The top bar's epoch pill: the current Cardano preprod epoch, the time to
// the next one and how far this one has run, computed locally
// (lib/epoch.ts) and ticking every second. The details are in its tooltip
// and its accessible name. Painted with the blue → violet mesh and grain,
// under a dark wash so its white text stays readable.
import { useEffect, useState } from "react";

import { epochAt, epochCountdownText } from "../lib/epoch.js";
import { DotMatrix } from "./DotMatrix.js";

const spoken = (text: string) =>
  text.replace("d", " days").replace("h", " hours").replace("m", " minutes");

export function EpochClock({ className = "" }: { className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const clock = epochAt(now);
  const countdown = epochCountdownText(clock.remainingMs);
  const short = countdown.replace(/^0d /, "");
  const percent = Math.floor(clock.progress * 100);
  const details = `Preprod epoch ${clock.epoch}: next epoch in ${spoken(countdown)}, ${percent}% elapsed`;

  return (
    <div
      role="img"
      aria-label={details}
      title={details}
      className={`relative isolate items-center gap-2.5 overflow-hidden rounded-full py-1.5 pr-3.5 pl-3 ${className}`}
    >
      <span
        className="grain mesh-blue absolute inset-0 -z-10"
        aria-hidden="true"
      />
      <span className="mesh-wash absolute inset-0 -z-10" aria-hidden="true" />
      <span className="[&_svg]:h-3.5" aria-hidden="true">
        <DotMatrix value={String(clock.epoch)} size="sm" tone="white" />
      </span>
      <span className="font-mono text-xs text-white/90" aria-hidden="true">
        · {short}
      </span>
      <span
        className="h-1 w-8 overflow-hidden rounded-full bg-white/25"
        aria-hidden="true"
      >
        <span
          className="block h-full rounded-full bg-white"
          style={{ width: `${percent}%` }}
        />
      </span>
    </div>
  );
}
