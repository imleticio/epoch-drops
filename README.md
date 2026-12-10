# Epoch Drops

Reward campaigns with vesting on Cardano.

Epoch Drops lets a protocol (a DEX, a lending market, an NFT project, a DRep, a
stake pool) distribute a native token to many users without the usual
"airdrop and dump": tokens released all at once tend to be sold immediately.
The creator deposits the tokens and a CSV of `address,amount`; the platform
publishes the root of a Merkle tree built from that list, and each user claims
their share with a Merkle proof. Claimed tokens never go straight to a wallet:
they are locked in a **linear vesting** UTxO of IOG's
[contracts-library](https://github.com/input-output-hk/contracts-library) in
the user's name and released over time. The platform charges a **2% fee**,
enforced by the validator when the campaign is created.

The full protocol specification is in [`spec/epoch-drop.md`](spec/epoch-drop.md).

## Team

| Name   | GitHub                                       |
|--------|----------------------------------------------|
| Leonel | [@imleticio](https://github.com/imleticio)   |
| Joel   | [@senkuch4n](https://github.com/senkuch4n)   |

## How it works

| Step | Signed by | What happens |
|---|---|---|
| **Create** | Creator | Spends a seed UTxO, mints a unique campaign NFT, locks the reward tokens at the campaign address with the Merkle root and an empty claim bitmap, and pays the 2% fee to the platform. |
| **Claim** | Anyone (usually the claimant) | Verifies the Merkle proof, marks the leaf as claimed in the bitmap, and moves exactly the allocated amount into a vesting UTxO in the beneficiary's name. |
| **Vesting claim** | Beneficiary | Withdraws what has been released so far, using the contracts-library vesting validator and its `claimParts` builder. |
| **Close** | Creator | After the claim deadline, burns the NFT and recovers the unclaimed tokens. |

One validator, `campaign`, has a `mint` handler (Create, Burn) and a `spend`
handler (Claim, Close), so the NFT policy and the campaign address share one
script hash. Claims are tracked in a fixed-size bitmap (4096 users fit in 512
bytes), so the campaign state never grows. See the spec for the datum,
redeemers, threats and invariants.

## Architecture

```mermaid
flowchart LR
  spec["spec/epoch-drop.md<br/>+ spec/test-vectors.json"]
  validator["on-chain/<br/>campaign validator (Aiken)"]
  blueprint["blueprint/plutus.json<br/>(CIP-57)"]
  core["off-chain/<br/>core + tx builders (MeshJS)"]
  frontend["frontend/<br/>Vite + React (in progress)"]
  vesting["contracts-library<br/>linear vesting validator"]
  providers["Chain provider<br/>Demeter (default) / Blockfrost<br/>Yaci DevKit devnet (local)"]

  spec --> validator
  spec --> core
  validator -- "aiken build" --> blueprint
  blueprint --> core
  core --> frontend
  vesting -- "vesting_hash parameter,<br/>claimParts" --> core
  validator -. "Claim output locked at" .-> vesting
  providers --> core
```

- The on-chain build writes `blueprint/plutus.json`; the off-chain code reads
  scripts only from there.
- The chain connection comes from `.env`. A local devnet writes `INDEXER_URL`
  there; without it, the off-chain code connects to
  [Demeter](https://demeter.run) using `DEMETER_API_KEY`. A Blockfrost key is
  an optional alternative.
- The vesting validator is not in our blueprint: it ships precompiled in
  `@contracts-library/meshjs`, and the campaign validator only receives its
  script hash as a parameter.

## Repository layout

```
epoch-drops/
├── Justfile              # build, test, clean, fmt, lint
├── on-chain/             # Aiken: campaign validator (validators/campaign.ak, lib/epoch_drops/)
├── off-chain/            # MeshJS / TypeScript: pure core in src/core/ (encoding, CSV, Merkle)
├── devnet/               # Yaci DevKit: local throwaway chain for end-to-end tests
├── blueprint/            # plutus.json, written by the on-chain build
├── spec/                 # Protocol spec and shared golden vectors (test-vectors.json)
├── frontend/             # Vite + React app (in progress)
└── .github/workflows/    # CI: format, lint, typecheck, unit tests, build
```

`on-chain/validators/giftcard.ak`, `spec/giftcard.md` and the gift-card code
in `off-chain/` are the template example from the scaffold; they will be
removed (see "Third-party components").

## Quick start

Prerequisites: [just](https://just.systems), [Aiken](https://aiken-lang.org)
v1.1.24, Node.js 22 or later.

```bash
cp .env.example .env   # set CARDANO_NETWORK=preprod and DEMETER_API_KEY
just build             # build the blueprint, then the off-chain library
just test              # Aiken tests, off-chain typecheck and unit tests, devnet integration test
just lint              # aiken fmt --check and Biome
just frontend          # start the frontend against preprod (in progress, not available yet)
```

`just fmt` formats the Aiken and TypeScript sources in place. Each component
also has its own `Justfile`; list its targets with
`just -f <dir>/Justfile --list`. `just -f devnet/Justfile dev` starts a
persistent local devnet that the off-chain code connects to automatically.

## Testing

- **Threat-named tests.** The spec lists 16 threats (T1–T16). Each one gets
  at least one Aiken test that must fail, named after it (for example
  `t01_create_without_fee_output_fails`).
- **Golden vectors.** [`spec/test-vectors.json`](spec/test-vectors.json) holds
  the byte-level encodings both sides must agree on: Merkle leaves, nodes,
  roots and proofs; the claim bitmap; the NFT name; and the `VestingDatum`
  CBOR. The Aiken tests and the TypeScript tests check the same values.
- **Devnet end-to-end** (in progress). Create, Claim, Vesting claim and Close
  against a local Yaci DevKit devnet. CI runs everything except the devnet
  test, which skips itself when no devnet is running.

## Preprod deployment

Not deployed yet. Every value below is **TBD**.

| Item | Value |
|---|---|
| `campaign` script hash (= campaign NFT policy ID) | TBD |
| Campaign script address | TBD |
| Platform fee address | TBD |
| Vesting script hash (contracts-library v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Example campaign transaction | TBD |
| Hosted frontend URL | TBD |

## Limitations and roadmap

- **One claim per block.** A campaign is a single UTxO, so concurrent claims
  contend for it, and a claim that loses the race has to be retried.
- **Cap of 4096 beneficiaries** per campaign.
- **Roadmap:** batch claim (one transaction, many vesting outputs), sharding a
  campaign across several UTxOs, per-epoch vesting steps, pausing a campaign
  through the contracts-library Settings, and a configurable fee.

## Third-party components

Everything below was not written by us. Our work is the Epoch Drops spec, the
`campaign` validator, the off-chain core and transaction builders, the golden
vectors and tests, and the frontend.

| Component | What we use it for | Notes |
|---|---|---|
| [cardano-init](https://github.com/input-output-hk/cardano-init) | Project scaffold: Justfiles, component layout, devnet and off-chain wiring | Generated in the first commit (`chore: scaffold project with cardano-init`). |
| [contracts-library](https://github.com/input-output-hk/contracts-library) | Linear vesting validator and its MeshJS builders; Settings validator | Used as a dependency, pinned to v0.2.0 (`contracts-library-aiken` v0.2.0, `@contracts-library/meshjs` 0.2.0). Pre-release (v0.x) and **not audited**. |
| [Aiken stdlib](https://github.com/aiken-lang/stdlib) | Standard library for the validator | Pinned to v4.0.0. |
| [MeshJS](https://meshjs.dev) | Transaction building, wallet and provider access | `@meshsdk/core` pinned to 2.0.1. |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | `blake2b_256` for Merkle hashes and NFT names off-chain | Pinned to 1.8.2. |
| [Yaci DevKit](https://devkit.yaci.xyz) | Local devnet for end-to-end tests | |
| Gift-card example | Template example shipped by cardano-init (one-shot mint, `redeem` validator gated by a Settings pause flag) | Not part of Epoch Drops; to be removed in issue #10. |
