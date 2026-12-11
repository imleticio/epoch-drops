// "How it works" under the Create screen's main card: the three steps of a
// campaign as a compact strip of step cards (GradientCards).
import { GradientCards, type Step } from "./GradientCards.js";

const STEPS: readonly [Step, Step, Step] = [
  {
    title: "Upload beneficiaries",
    text: "A CSV of addresses and amounts.",
  },
  {
    title: "Lock with vesting",
    text: "Unlocks linearly between two dates.",
  },
  {
    title: "Holders claim each epoch",
    text: "Claim, then withdraw as it vests.",
  },
];

export function HowItWorks() {
  return <GradientCards label="How it works" steps={STEPS} />;
}
