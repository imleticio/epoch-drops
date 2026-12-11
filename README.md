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
  frontend["frontend/<br/>Vite + React"]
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
├── off-chain/            # MeshJS / TypeScript: core in src/core/ (encoding, CSV, Merkle),
│                         #   Create/Claim/Close builders in src/tx/, devnet e2e test
├── devnet/               # Yaci DevKit: local throwaway chain for end-to-end tests
├── blueprint/            # plutus.json, written by the on-chain build
├── spec/                 # Protocol spec and shared golden vectors (test-vectors.json)
├── frontend/             # Vite + React web app (preprod)
└── .github/workflows/    # CI: format, lint, typecheck, unit tests, build
```

## Quick start

Requirements:

- [just](https://just.systems)
- [Aiken](https://aiken-lang.org) v1.1.24
- Node.js 22 or later
- [Yaci DevKit](https://devkit.yaci.xyz), only for the devnet end-to-end
  test: `npm install -g @bloxbean/yaci-devkit`
- A CIP-30 browser wallet such as [Lace](https://www.lace.io), set to
  Cardano Preprod, for the frontend

```bash
cp .env.example .env   # set CARDANO_NETWORK=preprod and DEMETER_API_KEY
just build             # build the blueprint, then the off-chain library
just test              # Aiken tests, off-chain typecheck and unit tests, devnet integration test
just lint              # check formatting and lint: aiken fmt --check and Biome
just fmt               # format the Aiken and off-chain TypeScript sources in place
just frontend          # start the web app against preprod at http://localhost:5173
```

Each component also has its own `Justfile`; list its targets with
`just -f <dir>/Justfile --list`. `just -f devnet/Justfile dev` starts a
persistent local devnet that the off-chain code connects to automatically.

## Frontend

`just frontend` builds the off-chain package, installs the frontend
dependencies and starts the Vite dev server at <http://localhost:5173>. The
app runs on **preprod only**.

What works today:

- Connecting a CIP-30 wallet. Use Lace (or another CIP-30 wallet) set to
  Cardano Preprod; a wallet on mainnet is refused with a message asking you
  to switch.
- Pasting or uploading a CSV of `address,amount`. Invalid rows are reported
  per line (bad address, mainnet address, duplicate, invalid amount) before
  anything is signed.
- A preview of a valid campaign (number of beneficiaries, total, Merkle root,
  rows) and a download of the proofs JSON that beneficiaries need to claim.

The **Create campaign** button is still disabled: submitting from the UI is
pending. Claiming and withdrawing from the UI are not available yet either.

Configuration comes from the root `.env` (a `frontend/.env` overrides it):

- `CARDANO_NETWORK`: must be `preprod`.
- `DEMETER_API_KEY`: the chain provider, used by default.
- `BLOCKFROST_API_KEY`: optional, used only when no Demeter key is set.

Only these three variables reach the browser bundle; anything else in `.env`
(for example a wallet mnemonic) never does. A provider key inside a browser
app is visible to anyone who opens it, so use a key you are willing to
expose, with limits set on the provider's side.

## Testing

- **Threat-named tests.** The spec lists 16 threats (T1–T16). Each one has
  Aiken unit tests named after it (for example
  `t01_create_without_fee_output_fails`, `t16_wrong_end_time_fails`).
- **Golden vectors.** [`spec/test-vectors.json`](spec/test-vectors.json) holds
  the byte-level encodings both sides must agree on: Merkle leaves, nodes,
  roots and proofs; the claim bitmap; the NFT name; and the CBOR of the
  `VestingDatum` and the campaign datum and redeemers. The Aiken tests and
  the TypeScript tests check the same values.
- **Devnet end-to-end.**
  [`off-chain/src/campaign.integration.test.ts`](off-chain/src/campaign.integration.test.ts)
  runs the whole protocol against a local Yaci DevKit devnet, every step a
  real transaction: Create a campaign from a CSV → Claim for one beneficiary
  (the vesting UTxO holds the expected datum) → a second Claim of the same
  index is rejected → after the vesting end, the beneficiary withdraws with
  contracts-library's `claimParts` → after the claim deadline, the owner
  Closes the campaign, burning the NFT. It takes about 3 minutes.

The most reliable way to run the end-to-end test is against a persistent
devnet:

```bash
# terminal 1: start the devnet (writes its connection details to .env)
just -f devnet/Justfile dev

# terminal 2: run the test once the devnet is up
just build
cd off-chain && CARDANO_INIT_REQUIRE_DEVNET=1 npx vitest run src/campaign.integration.test.ts

# afterwards: stop the devnet and clear its details from .env
just -f devnet/Justfile clean
```

`CARDANO_INIT_REQUIRE_DEVNET=1` makes the test fail instead of skipping if
the blueprint has no campaign validator. `just test-integration` (also part
of `just test`) starts a throwaway devnet, runs the off-chain suite against
it and tears it down, but it waits at most 150 seconds for the devnet, which
a first run may not be enough for. Either way, the devnet node needs port
3001 to be free.

CI runs format and lint checks, `aiken check`, the off-chain typecheck and
unit tests, and `just build`. It does not run the devnet end-to-end test.

## Deployment (preprod)

The `campaign` validator applied to its final parameters: `platform` below,
`fee_bps = 200` and `vesting_hash` = the contracts-library linear vesting
script. Every campaign created with these parameters gets this script hash
and address. The campaign NFT policy ID is the same value as the script hash
(one validator with `mint` and `spend` handlers). To recompute the values
offline from the built blueprint:

```bash
just -f off-chain/Justfile deploy-info --platform <addr_test1…>   # or set PLATFORM_ADDRESS
```

| Item | Value |
|---|---|
| `campaign` script hash | `df3cad70db35b8cd9d22f9c7750073739d5c98adaafb787b377e0bbb` |
| Campaign NFT policy ID (= script hash) | `df3cad70db35b8cd9d22f9c7750073739d5c98adaafb787b377e0bbb` |
| Campaign script address | [`addr_test1wr0nettsmv6m3nvaytuuwagqwdee6hyc4k40k7rmxalqhwcxd5kys`](https://preprod.cardanoscan.io/address/addr_test1wr0nettsmv6m3nvaytuuwagqwdee6hyc4k40k7rmxalqhwcxd5kys) |
| Vesting script hash (contracts-library v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Vesting script address | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cardanoscan.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |
| Platform fee address | [`addr_test1qq9nz9rlj4gk5u987q2l8myfzz0yxecmkuvkzx4z2wdwerrhv8e40kct93mkh85vtmyv52ufefpfq3pw7tgsd6he7sfq23v3pt`](https://preprod.cardanoscan.io/address/addr_test1qq9nz9rlj4gk5u987q2l8myfzz0yxecmkuvkzx4z2wdwerrhv8e40kct93mkh85vtmyv52ufefpfq3pw7tgsd6he7sfq23v3pt) |
| Platform fee | 2% (`fee_bps = 200`), paid in the reward token at Create |
| Demo Create tx | pending |
| Demo Claim tx | pending |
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
| [contracts-library](https://github.com/input-output-hk/contracts-library) | Linear vesting validator and its MeshJS builders | Used as a dependency, pinned to v0.2.0 (`contracts-library-aiken` v0.2.0, `@contracts-library/meshjs` 0.2.0). Pre-release (v0.x) and **not audited**. |
| [Aiken stdlib](https://github.com/aiken-lang/stdlib) | Standard library for the validator | Pinned to v4.0.0. |
| [MeshJS](https://meshjs.dev) | Transaction building, wallet and provider access | `@meshsdk/core` pinned to 2.0.1. |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | `blake2b_256` for Merkle hashes and NFT names off-chain | Pinned to 1.8.2. |
| [Yaci DevKit](https://devkit.yaci.xyz) | Local devnet for end-to-end tests | |
