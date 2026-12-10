// Paste or upload the creator's `address,amount` CSV.
import type { ChangeEvent } from "react";

interface Props {
  text: string;
  onChange: (text: string) => void;
}

export function CsvInput({ text, onChange }: Props) {
  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) onChange(await file.text());
  }

  return (
    <div>
      <label className="row">
        Upload CSV{" "}
        <input type="file" accept=".csv,text/csv" onChange={onFile} />
      </label>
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
