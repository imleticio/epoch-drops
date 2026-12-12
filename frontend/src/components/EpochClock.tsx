// The top bar's epoch text, "Epoch 330 · 1h 06m left": the current Cardano
// preprod epoch and the time left until the next one, computed locally
// (lib/epoch.ts) and ticking every second. The progress itself is the
// header's epoch line (EpochEdge); the full sentence is in the tooltip and
// read by assistive tech.
import {
  epochAt,
  epochDurationText,
  epochEndText,
  epochPercent,
  epochSpokenText,
} from "../lib/epoch.js";
import { useNow } from "./EpochEdge.js";

export function EpochClock({ className = "" }: { className?: string }) {
  const clock = epochAt(useNow());
  const details = `Cardano preprod epoch ${clock.epoch}, ${epochPercent(clock.progress)}% elapsed, next epoch in ${epochSpokenText(clock.remainingMs)} (${epochEndText(clock.end)})`;

  return (
    <p
      title={details}
      className={`m-0 font-mono text-xs whitespace-nowrap text-muted ${className}`}
    >
      <span aria-hidden="true">
        Epoch <span className="text-fg">{clock.epoch}</span>
        <span className="mx-2 text-faint">·</span>
        <span className="text-fg">{epochDurationText(clock.remainingMs)}</span>{" "}
        left
      </span>
      <span className="sr-only">{details}</span>
    </p>
  );
}
