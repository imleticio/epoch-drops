// Paste or upload the creator's `address,amount` CSV.
import { type ChangeEvent, useState } from "react";

import { readTextFile } from "../lib/files.js";

interface Props {
  text: string;
  /** Typing in the editor (the caller may debounce its review). */
  onChange: (text: string) => void;
  /** A whole file was loaded (reviewed at once). */
  onLoad: (text: string) => void;
}

export function CsvInput({ text, onChange, onLoad }: Props) {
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
      <label className="row">
        Upload CSV{" "}
        <input type="file" accept=".csv,text/csv" onChange={onFile} />
      </label>
      {error && <p className="error">{error}</p>}
      <textarea
        rows={8}
        spellCheck={false}
        placeholder={"address,amount\naddr_test1...,1000"}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
