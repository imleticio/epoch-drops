// Browser file helpers with injectable browser APIs, so they are unit-tested.

/** How long the object URL outlives the click (the download must start first). */
export const REVOKE_DELAY_MS = 1000;

interface DownloadApi {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  createLink(): { href: string; download: string; click(): void };
}

const browserApi = (): DownloadApi => ({
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
  createLink: () => document.createElement("a"),
});

/** Saves `json` as `fileName`; the object URL is revoked after REVOKE_DELAY_MS. */
export function downloadJson(
  fileName: string,
  json: string,
  api: DownloadApi = browserApi(),
): void {
  const url = api.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = api.createLink();
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => api.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export type ReadResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

/** Reads an uploaded file as text, turning a read failure into a message. */
export async function readTextFile(file: {
  name: string;
  text(): Promise<string>;
}): Promise<ReadResult> {
  try {
    return { ok: true, text: await file.text() };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Could not read ${file.name}: ${message}` };
  }
}
