// Paste or upload the creator's `address,amount` CSV.
import { type ChangeEvent, useState } from "react";

import { readTextFile } from "../lib/files.js";
import { danger, field } from "./ui.js";

interface Props {
  text: string;
  /** Typing in the editor (the caller may debounce its review). */
  onChange: (text: string) => void;
  /** A whole file was loaded (reviewed at once). */
  onLoad: (text: string) => void;
  /** Demo mode: a valid CSV to load with one click. */
  sample?: string;
}

export function CsvInput({ text, onChange, onLoad, sample }: Props) {
  const [error, setError] = useState<string | null>(null);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Reset so choosing the same file again fires onChange again.
    input.value = "";
    if (!file) return;
    const result = await readTextFile(file);
    if (result.ok) {
      setError(null);
      onLoad(result.text);
    } else {
      setError(result.error);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label className={`flex-1 ${field}`}>
          Upload CSV
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
        </label>
        {sample && (
          <button
            type="button"
            className="py-3"
            onClick={(e) => {
              setError(null);
              onLoad(sample);
              // Like a loaded file: leave the editor so it folds away.
              e.currentTarget.blur();
            }}
          >
            Use sample CSV (demo)
          </button>
        )}
      </div>
      {error && <p className={danger}>{error}</p>}
      <textarea
        className="mt-3"
        rows={8}
        spellCheck={false}
        aria-label="Beneficiaries CSV"
        placeholder={"address,amount\naddr_test1...,1000"}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
