// "Create campaign" screen: CSV → validation / preview (main column) →
// terms → submit (the action rail). A valid CSV folds into a one-line
// summary once the editor loses focus; "Edit CSV" opens it again. The terms
// form shows from the start (submit disabled until the CSV is valid) and keeps
// its inputs across CSV changes; "How it works" sits under the main card.
import { useEffect, useMemo, useRef, useState } from "react";

import type { ProviderConfig } from "../lib/config.js";
import type { PlatformAddress } from "../lib/create.js";
import { debounce } from "../lib/debounce.js";
import { DEMO_CSV } from "../lib/demo.js";
import { reviewCsvInput } from "../lib/review.js";
import { CampaignPreview } from "./CampaignPreview.js";
import { CreateForm, defaultTerms, type Terms } from "./CreateForm.js";
import { CsvInput } from "./CsvInput.js";
import { HowItWorks } from "./HowItWorks.js";
import { IssueList } from "./IssueList.js";
import { ResultSwap } from "./ResultSwap.js";
import { Card, muted, StatusChip } from "./ui.js";
import type { ConnectedWallet } from "./WalletPanel.js";

/** Quiet period before re-validating typed CSV text (up to 4096 rows). */
const REVIEW_DELAY_MS = 250;

interface Props {
  wallet: ConnectedWallet | null;
  provider: ProviderConfig | null;
  platform: PlatformAddress;
  /** Demo mode: Create is simulated. */
  demo?: boolean;
}

export function CreateCampaign({
  wallet,
  provider,
  platform,
  demo = false,
}: Props) {
  const [text, setText] = useState("");
  const [terms, setTerms] = useState<Terms>(() => defaultTerms(Date.now()));
  const [reviewed, setReviewed] = useState("");
  const scheduleReview = useMemo(
    () => debounce(setReviewed, REVIEW_DELAY_MS),
    [],
  );
  useEffect(() => scheduleReview.cancel, [scheduleReview]);
  const review = useMemo(() => reviewCsvInput(reviewed), [reviewed]);
  const pending = text !== reviewed;

  // The CSV editor folds away once the CSV is valid and not being edited.
  const editor = useRef<HTMLFieldSetElement>(null);
  const [focused, setFocused] = useState(false);
  const [editing, setEditing] = useState(false);
  const valid = !pending && review?.ok === true;
  const folded = valid && !focused && !editing;
  useEffect(() => {
    if (editing) editor.current?.querySelector("textarea")?.focus();
  }, [editing]);

  function onType(next: string) {
    setText(next);
    scheduleReview.call(next);
  }

  function onLoad(next: string) {
    scheduleReview.cancel();
    setText(next);
    setReviewed(next);
  }

  return (
    <>
      <Card
        index="001"
        title={"Who gets\nthe drop"}
        subtitle="The beneficiaries and their amounts, as CSV."
      >
        {folded && review?.ok && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel bg-surface-2 py-2 pr-2 pl-5 text-sm">
            <span>
              <strong>{review.campaign.total_leaves}</strong> beneficiaries
            </span>
            <span className="text-faint" aria-hidden="true">
              ·
            </span>
            <span>
              <strong>{review.campaign.total.toLocaleString("en-US")}</strong>{" "}
              tokens
            </span>
            <button
              type="button"
              className="ml-auto"
              onClick={() => setEditing(true)}
            >
              Edit CSV
            </button>
          </div>
        )}
        <fieldset
          ref={editor}
          aria-label="Beneficiaries CSV editor"
          className="m-0 min-w-0 border-0 p-0"
          hidden={folded}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setFocused(false);
              setEditing(false);
            }
          }}
        >
          <CsvInput
            text={text}
            onChange={onType}
            onLoad={onLoad}
            sample={demo ? DEMO_CSV : undefined}
          />
        </fieldset>
        {/* Plays when a valid preview appears (or goes), not while re-checking. */}
        <ResultSwap state={review?.ok ? "preview" : "input"}>
          {pending ? (
            <StatusChip>Checking…</StatusChip>
          ) : review === null ? (
            <p className={muted}>
              Paste or upload a CSV of <code>address,amount</code> rows (preprod
              addresses) to preview the campaign.
            </p>
          ) : review.ok ? (
            <CampaignPreview rows={review.rows} campaign={review.campaign} />
          ) : (
            <IssueList issues={review.issues} />
          )}
        </ResultSwap>
      </Card>

      <Card
        index="002"
        rail
        title={"Set the terms\nand create"}
        subtitle="Reward token, vesting dates and claim deadline."
      >
        {/* A new campaign remounts the form (its result and errors reset);
            the terms live here, so they survive. */}
        <CreateForm
          key={valid && review?.ok ? review.campaign.root : "none"}
          wallet={wallet}
          campaign={valid && review?.ok ? review.campaign : null}
          provider={provider}
          platform={platform}
          terms={terms}
          onTerms={(patch) => setTerms((t) => ({ ...t, ...patch }))}
          emptyText={`Enter a valid CSV first.${!demo && !platform.ok ? ` ${platform.error}` : ""}`}
          demo={demo}
        />
      </Card>

      <HowItWorks />
    </>
  );
}
