// Every outbound link on the page. The hosted web app has no public URL yet
// (README: "Hosted frontend URL | TBD"), so "Launch app" reads PUBLIC_APP_URL
// and otherwise falls back to the local app in dev, or to the README section
// that explains how to run it.

export const GITHUB_URL = "https://github.com/imleticio/epoch-drops";
export const SPEC_URL = `${GITHUB_URL}/blob/main/spec/epoch-drop.md`;
export const DOCS_URL = `${GITHUB_URL}#readme`;
export const APP_FALLBACK_URL = `${GITHUB_URL}#frontend`;
/** Where `just frontend` serves the web app. */
export const DEV_APP_URL = "http://localhost:5173";
export const CONTRACTS_LIBRARY_URL =
  "https://github.com/input-output-hk/contracts-library";
/** The studio that built Epoch Drops. */
export const ARZIUM_URL = "https://arzium.com.ar";

/** The "Launch app" target: PUBLIC_APP_URL, else a fallback (blank = unset). */
export function resolveAppUrl(value: string | undefined, dev: boolean): string {
  const url = value?.trim();
  if (url) return url;
  return dev ? DEV_APP_URL : APP_FALLBACK_URL;
}

/** A preprod transaction on Cardanoscan. */
export function txUrl(hash: string): string {
  return `https://preprod.cardanoscan.io/transaction/${hash}`;
}

/** A hash shortened to its first and last 8 characters. */
export function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…${hash.slice(-8)}`;
}

export const APP_URL = resolveAppUrl(
  import.meta.env.PUBLIC_APP_URL,
  import.meta.env.DEV,
);
