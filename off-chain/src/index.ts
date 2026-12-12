// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { buildCreateTx, parseCsv } from "epoch-drops-off-chain";
//
// Node-only helpers (reading configuration from the environment, building a
// wallet from it) live behind the "epoch-drops-off-chain/node" subpath so they
// never reach a browser bundle.
export * from "./blueprint.js";
export * from "./contract.js";
// Pure core (no network, wallet or I/O): protocol encodings, CSV parsing and
// the campaign Merkle tree / proofs file.
export * from "./core/csv.js";
export * from "./core/datums.js";
export * from "./core/encoding.js";
export * from "./core/merkle.js";
// Transaction builders (use cases): data in, unsigned transaction out, no
// provider calls.
export * from "./tx/campaign.js";
export * from "./tx/chain.js";
export * from "./tx/claim.js";
// Wallet use cases (claimWithWallet, closeWithWallet, createWithWallet):
// build, sign with a CIP-30 wallet and submit.
export * from "./tx/claimWithWallet.js";
export * from "./tx/close.js";
export * from "./tx/closeWithWallet.js";
export * from "./tx/create.js";
export * from "./tx/createWithWallet.js";
export * from "./tx/deploy.js";
// Vesting positions (listVestings) and their withdrawal with the
// contracts-library's claimParts (withdrawWithWallet).
export * from "./tx/vesting.js";
// Guard against a wallet that lags the chain (stale or phantom UTxOs):
// WalletSyncError ("wallet-not-synced", "stale-inputs") and its checks.
export * from "./tx/walletSync.js";
