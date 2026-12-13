# Epoch Drops

**Airdrops that can't be dumped on day one: reward campaigns with built-in
vesting on Cardano.**

[![Live app](https://img.shields.io/badge/live%20app-app.epochdrop.arzium.com.ar-2ea44f)](https://app.epochdrop.arzium.com.ar)
[![Cardano preprod](https://img.shields.io/badge/Cardano-preprod-0033ad?logo=cardano&logoColor=white)](#deployment-preprod)
[![Aiken](https://img.shields.io/badge/Aiken-v1.1.24-7b4dff)](https://aiken-lang.org)
[![MeshJS](https://img.shields.io/badge/MeshJS-2.0.1-black)](https://meshjs.dev)
[![contracts-library](https://img.shields.io/badge/IOG%20contracts--library-v0.2.0-orange)](https://github.com/input-output-hk/contracts-library)

Epoch Drops lets a protocol (a DEX, a lending market, an NFT project, a DRep, a
stake pool) distribute a native token to many users without the usual
"airdrop and dump": tokens released all at once tend to be sold immediately.
The creator deposits the tokens and a CSV of `address,amount`; the platform
publishes the root of a Merkle tree built from that list, and each user claims
their share with a Merkle proof. Claimed tokens never go straight to a wallet:
they are locked in a **linear vesting** UTxO of IOG's
[contracts-library](https://github.com/input-output-hk/contracts-library) in
the user's name and released over time. The platform charges a **0.5% fee**,
enforced by the validator when the campaign is created.

The full protocol specification is in [`spec/epoch-drop.md`](spec/epoch-drop.md).

[![Epoch Drops — 90-second pitch](https://i.ytimg.com/vi/l7ZB5BK_0kk/maxresdefault.jpg)](https://youtu.be/l7ZB5BK_0kk)

▶ [Watch the 90-second pitch video](https://youtu.be/l7ZB5BK_0kk)

## Try it

- **Web app (preprod):** <https://app.epochdrop.arzium.com.ar>
- **Landing page:** <https://epochdrop.arzium.com.ar>
- **Pitch video (90 s):** [https://youtu.be/l7ZB5BK_0kk](https://youtu.be/l7ZB5BK_0kk)
- **Pitch deck (15 slides):** [`docs/pitch.pdf`](docs/pitch.pdf): the
  problem, the solution, how it works, the product, security, evidence, tools,
  business model, market, roadmap and team (HTML sources in
  [`docs/pitch-deck/`](docs/pitch-deck/), speaker notes in
  [`docs/pitch-deck/notes.md`](docs/pitch-deck/notes.md)).
- **Technical document (75 pp):**
  [`docs/epoch-drops-whitepaper.pdf`](docs/epoch-drops-whitepaper.pdf):
  protocol, on-chain and off-chain code, testing, security, deployment and
  profitability (LaTeX sources in [`docs/whitepaper/`](docs/whitepaper/),
  rebuild with `just -f docs/whitepaper/Justfile publish`).
- **Step-by-step demo script:** [`docs/demo.md`](docs/demo.md).
- **What you need:** [Lace](https://www.lace.io) (or another CIP-30 wallet)
  set to Cardano Preprod, and some tADA from the
  [testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

## At a glance: criteria and evidence

| Criterion | What Epoch Drops does | Where to check |
|---|---|---|
| **Technical execution** | One Aiken validator, `campaign`, with a `mint` handler (Create, Burn) and a `spend` handler (Claim, Close). Claims are tracked in a fixed-size bitmap, and a Claim with the deepest proof (4096 leaves, 12 siblings) fits the execution budget. Off-chain core and transaction builders in MeshJS/TypeScript, plus a React frontend. | [`on-chain/validators/campaign.ak`](on-chain/validators/campaign.ak), [`on-chain/lib/epoch_drops/`](on-chain/lib/epoch_drops/), budget test [`claim_budget.test.ak`](on-chain/lib/epoch_drops/claim_budget.test.ak), [`off-chain/src/`](off-chain/src/), [`frontend/`](frontend/) |
| **Innovation** | Merkle-tree airdrop where every claim lands in a linear vesting UTxO in the beneficiary's name, so tokens cannot be dumped on day one. A 512-byte bitmap holds 4096 beneficiaries in one campaign UTxO whose state never grows. The 0.5% platform fee is enforced on-chain at Create. | [How it works](#how-it-works), [`spec/epoch-drop.md`](spec/epoch-drop.md) |
| **Completion** | The full lifecycle ran on preprod: test-token mint, Create, Claim, two vesting Withdraws (partial and final) and Close, the last five from the web app with Lace. The web app is live at <https://app.epochdrop.arzium.com.ar>. A devnet end-to-end test runs Create → Claim → rejected double Claim → Withdraw → Close as real transactions. | [Evidence](#evidence) (transaction links), [`off-chain/src/campaign.integration.test.ts`](off-chain/src/campaign.integration.test.ts), [`docs/demo.md`](docs/demo.md) |
| **Security** | The spec lists 16 threats (T1–T16); each has Aiken tests that must fail, named after it. `aiken check` runs 116 checks (58 of them named `tNN_…`). Six attacks (T6, T7, T10 ×2, T13, T15) are also submitted as real transactions on a devnet and rejected by the node. Golden vectors are checked byte for byte by both the Aiken and the TypeScript tests. | [Attacks the contract refuses](#attacks-the-contract-refuses), [Attacks rejected by the node](#attacks-rejected-by-the-node-devnet), [spec threats](spec/epoch-drop.md#threats-and-tests), [`spec/test-vectors.json`](spec/test-vectors.json) |
| **Tools** | Scaffolded with [cardano-init](https://github.com/input-output-hk/cardano-init) (Aiken + MeshJS + Yaci DevKit). Vesting comes from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library) v0.2.0: the campaign validator takes its script hash as a parameter, and withdrawals use its `claimParts` builder. | [Third-party components](#third-party-components), [`on-chain/aiken.toml`](on-chain/aiken.toml), [`off-chain/src/tx/claim.ts`](off-chain/src/tx/claim.ts), [`off-chain/src/tx/vesting.ts`](off-chain/src/tx/vesting.ts) |
| **Business** | Revenue from a 0.5% fee on every campaign, paid in the reward token at Create. | [`docs/pitch.pdf`](docs/pitch.pdf), [`docs/pitch.md`](docs/pitch.md), [`docs/epoch-drops-whitepaper.pdf`](docs/epoch-drops-whitepaper.pdf) (section 10, Business Model and Profitability) |

## Evidence

**Verified on Cardano preprod from the web app:**

| Step | Transaction |
|---|---|
| Mint test reward token | [`9d08affeeb1faeffb49b800b9dfcfab87243b2cadad668ad3727024391b3c939`](https://preprod.cardanoscan.io/transaction/9d08affeeb1faeffb49b800b9dfcfab87243b2cadad668ad3727024391b3c939) |
| Create campaign (0.5% fee paid on-chain to the platform) | [`7055a67e5a80c658d7f06de7cb1cb5d9d31b9f64d5126d6939d921e6ee416043`](https://preprod.cardanoscan.io/transaction/7055a67e5a80c658d7f06de7cb1cb5d9d31b9f64d5126d6939d921e6ee416043) |
| Claim into contracts-library vesting | [`193576791fa8fa230fa1f367880e08cc8ee912df00b19c414ddc48c2d9d6c812`](https://preprod.cardanoscan.io/transaction/193576791fa8fa230fa1f367880e08cc8ee912df00b19c414ddc48c2d9d6c812) |
| Partial withdraw (56 of 100 released) | [`ed69ddddafa59d3ce9ce245af28a3a6eae80075fc8061279be2929bcc9ddb655`](https://preprod.cardanoscan.io/transaction/ed69ddddafa59d3ce9ce245af28a3a6eae80075fc8061279be2929bcc9ddb655) |
| Final withdraw | [`b65786ac701367f8c41648bf85d5fae461449c91d161a8988e7e498d8d34d1d8`](https://preprod.cardanoscan.io/transaction/b65786ac701367f8c41648bf85d5fae461449c91d161a8988e7e498d8d34d1d8) |
| Close campaign (NFT burned, unclaimed tokens back) | [`9173c82a901c0987114ed7895724206efcb588d117adee9cda2eba66f2da00c5`](https://preprod.cardanoscan.io/transaction/9173c82a901c0987114ed7895724206efcb588d117adee9cda2eba66f2da00c5) |

The test token was minted with the `mint-test-token` command; the other five
steps were signed in the web app with Lace. The script hash, policy ID,
addresses and the details of each transaction are under
[Deployment (preprod)](#deployment-preprod).

### Attacks rejected by the node (devnet)

| Threat | Attack | Result |
|---|---|---|
| T15 | Claim whose vesting output carries the submitter's stake credential | rejected (PlutusV3 script failure) |
| T13 | Claim whose campaign continuation carries an extra foreign token | rejected |
| T7 | Claim that sends the tokens to the beneficiary's wallet instead of vesting | rejected |
| T6 | Claim for more than the leaf amount | rejected |
| T10 | Close by the owner before the deadline | rejected |
| T10 | Close by a non-owner after the deadline | rejected |
| control | Honest Claim and honest Close built the same way | accepted |

The tampered transactions are built without local script evaluation, so the
node's phase-2 validation is what judges them, and each rejection leaves the
campaign UTxO unchanged. Measured on a Yaci devnet: 8 tests passed in 166 s
([`off-chain/src/attacks.integration.test.ts`](off-chain/src/attacks.integration.test.ts)).
To run it, start a persistent devnet (see [Testing](#testing)), then
`cd off-chain && CARDANO_INIT_REQUIRE_DEVNET=1 npx vitest run src/attacks.integration.test.ts`.

Other evidence:

- **Threat model:** 16 threats (T1–T16) in
  [`spec/epoch-drop.md`](spec/epoch-drop.md), each with tests named after it
  (see [Attacks the contract refuses](#attacks-the-contract-refuses)).
- **Golden vectors** shared by the Aiken and the TypeScript tests:
  [`spec/test-vectors.json`](spec/test-vectors.json).
- **Devnet end-to-end test** of the whole protocol:
  [`off-chain/src/campaign.integration.test.ts`](off-chain/src/campaign.integration.test.ts).
- **Test counts** (`just test`): `aiken check` runs 116 checks; the
  off-chain suite passes 292 tests, plus 9 devnet tests that are skipped
  when no devnet is running; the frontend suite runs 245 tests and the
  landing page 66.

## Team

| Name   | GitHub                                       |
|--------|----------------------------------------------|
| Leonel | [@imleticio](https://github.com/imleticio)   |
| Joel   | [@senkuch4n](https://github.com/senkuch4n)   |

## How it works

Streaming tools are built around per-recipient streams; Epoch Drops
commits up to 4,096 allocations to one Merkle root in a single campaign UTxO,
and every claim lands in contracts-library linear vesting — an airdrop that
can't be dumped on day one.

| Step | Signed by | What happens |
|---|---|---|
| **Create** | Creator | Spends a seed UTxO, mints a unique campaign NFT, locks the reward tokens at the campaign address with the Merkle root and an empty claim bitmap, and pays the 0.5% fee to the platform. |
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
├── Justfile              # build, test, clean, fmt, lint, frontend, landing
├── on-chain/             # Aiken: campaign validator (validators/campaign.ak, lib/epoch_drops/)
├── off-chain/            # MeshJS / TypeScript: core in src/core/ (encoding, CSV, Merkle),
│                         #   Create/Claim/Close and vesting withdraw in src/tx/,
│                         #   test-token CLI, devnet e2e test
├── devnet/               # Yaci DevKit: local throwaway chain for end-to-end tests
├── blueprint/            # plutus.json, written by the on-chain build
├── spec/                 # Protocol spec and shared golden vectors (test-vectors.json)
├── frontend/             # Vite + React web app: Create, Claim, Vesting, Close (preprod)
├── landing/              # Astro + Tailwind CSS product landing page (static)
├── docs/                 # Pitch, demo script and the technical document
│                         #   (epoch-drops-whitepaper.pdf, LaTeX sources in whitepaper/)
└── .github/workflows/    # CI workflow: format, lint, typecheck, unit tests, build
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
cp .env.example .env   # set CARDANO_NETWORK=preprod, DEMETER_API_KEY and PLATFORM_ADDRESS
just build             # build the blueprint, the off-chain library, the frontend and the landing page
just test              # Aiken tests, off-chain, frontend and landing typecheck and tests, devnet integration test
just lint              # check formatting and lint: aiken fmt --check, Biome on off-chain, frontend and landing
just fmt               # format the Aiken, off-chain, frontend and landing sources in place
just frontend          # start the web app against preprod at http://localhost:5173
just landing           # start the landing page at http://localhost:4321
```

Each component also has its own `Justfile`; list its targets with
`just -f <dir>/Justfile --list`. `just -f devnet/Justfile dev` starts a
persistent local devnet that the off-chain code connects to automatically.

## Frontend

`just frontend` builds the off-chain package, installs the frontend
dependencies and starts the Vite dev server at <http://localhost:5173>. The
app runs on **preprod only**.

Connect a CIP-30 wallet first. Use Lace (or another CIP-30 wallet) set to
Cardano Preprod ("Cardano Preproducción" in a Spanish-language Lace); a
wallet on mainnet is refused with a message asking you to switch. The top
bar switches between four views:

- **Create campaign.** Paste or upload a CSV of `address,amount`. Invalid
  rows are reported per line (bad address, mainnet address, duplicate,
  invalid amount) before anything is signed. A valid list shows a preview
  (number of beneficiaries, total, Merkle root, rows). Then choose the
  reward token from the wallet, set the vesting start, vesting end and claim
  deadline, check the 0.5% fee line, and sign. The result shows the
  transaction, the campaign address and the campaign id (the NFT), and a
  **Download campaign JSON** button: that file holds every proof and the
  campaign id, and is what the creator shares with beneficiaries.
- **Claim.** Load the campaign JSON (pick the file, or paste a URL and click
  **Load**). The app looks up the connected wallet in the list and checks on
  chain whether its leaf was already claimed: it shows the amount and the
  vesting window, "This wallet is not in the campaign.", or "Already
  claimed". Claiming moves the tokens into a vesting UTxO in the wallet's
  name; the claimer pays the fees and min ADA. If another claim spends the
  campaign UTxO first, the app retries up to 3 times and shows "Retrying…"
  (sign again when the wallet asks).
- **Vesting.** Lists the connected wallet's vesting positions from campaign
  claims, with how much has been released, withdrawn and is still locked.
  **Withdraw** takes what has been released so far, using the
  contracts-library's `claimParts`.
- **Close.** After the claim deadline, the campaign owner loads the campaign
  JSON (or types the campaign id) and closes it: the NFT is burned and the
  unclaimed tokens go back to the owner's wallet.

Configuration comes from the root `.env` (a `frontend/.env` overrides it):

- `CARDANO_NETWORK`: must be `preprod`.
- `DEMETER_API_KEY`: the chain provider, used by default.
- `BLOCKFROST_API_KEY`: optional, used only when no Demeter key is set.
- `PLATFORM_ADDRESS`: **required**, a preprod `addr_test1…` address that
  receives the 0.5% fee. It is a campaign parameter, so it fixes the campaign
  script: Create and Claim are disabled without it, and Claim refuses a
  campaign created with a different platform address. It is public, not a
  secret.

Only these four variables reach the browser bundle; anything else in `.env`
(for example a wallet mnemonic) never does. A provider key inside a browser
app is visible to anyone who opens it, so use a key you are willing to
expose, with limits set on the provider's side.

## Landing page

`landing/` is the product landing page: a static Astro + Tailwind CSS site
that uses the web app's design tokens. `just landing` installs its
dependencies and starts the dev server at <http://localhost:4321>;
`just -f landing/Justfile build` writes the static site to `landing/dist/`.
It needs Node.js 22.23.4 or later (Astro's minimum).

The landing page is live at <https://epochdrop.arzium.com.ar>. Its **Launch
app** buttons link to `PUBLIC_APP_URL` (set it in the environment or in
`landing/.env`); the hosted build sets it to the web app,
<https://app.epochdrop.arzium.com.ar>. While it is blank they link to the
local web app (<http://localhost:5173>) in dev, and to the
[Frontend](#frontend) section of this README in a build.

## Try it on preprod

A step-by-step script, with what each screen shows, is in
[`docs/demo.md`](docs/demo.md). In short:

1. **Get a reward token.** With `MNEMONIC` (a preprod wallet holding tADA
   from the [testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet)),
   `DEMETER_API_KEY` and `CARDANO_NETWORK=preprod` in `.env`, mint a test
   token to that wallet:

   ```bash
   just -f off-chain/Justfile mint-test-token                              # 1,000,000,000 EPOCHTEST
   just -f off-chain/Justfile mint-test-token --name FOO --amount 1000000  # custom name and amount
   ```

   It prints the policy id, the asset unit and the transaction hash, and
   refuses to run on mainnet. Use the same seed as your Lace wallet, or send
   the tokens to it afterwards.
2. **Create.** Run `just frontend`, open **Create campaign**, connect Lace,
   upload a CSV with your beneficiaries, choose the token, set the dates and
   sign.
3. **Share.** Download the campaign JSON and send it to the beneficiaries.
4. **Claim.** Each beneficiary opens **Claim**, loads the JSON, connects
   their wallet and claims; their tokens land in a vesting UTxO.
5. **Withdraw.** As tokens are released, the beneficiary opens **Vesting**
   and withdraws what is available.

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
- **Devnet attacks.**
  [`off-chain/src/attacks.integration.test.ts`](off-chain/src/attacks.integration.test.ts)
  submits tampered Claim and Close transactions and checks that the node
  rejects them (see [Evidence](#evidence)); run it the same way as the
  end-to-end test below.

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

The CI workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
runs `aiken fmt --check` and `aiken check`, Biome, the typecheck and the
unit tests of the off-chain package, the frontend and the landing page, and
`just build`; it does not run the devnet tests. GitHub Actions is currently
disabled for this repository, so run the same checks locally with
`just lint` and `just test`.

### Attacks the contract refuses

Each row is a threat from the spec's
[Threats and tests](spec/epoch-drop.md#threats-and-tests) table, with the
Aiken tests that build the attack and expect the validator to reject it.
Tests live in `on-chain/lib/epoch_drops/` ([`campaign.test.ak`](on-chain/lib/epoch_drops/campaign.test.ak),
[`claim.test.ak`](on-chain/lib/epoch_drops/claim.test.ak),
[`close.test.ak`](on-chain/lib/epoch_drops/close.test.ak),
[`encoding.test.ak`](on-chain/lib/epoch_drops/encoding.test.ak)) and in
[`on-chain/validators/campaign.ak`](on-chain/validators/campaign.ak). Some
threats are also attacked with real transactions on a devnet: T5 in
[`campaign.integration.test.ts`](off-chain/src/campaign.integration.test.ts),
and T6, T7, T10, T13 and T15 in
[`attacks.integration.test.ts`](off-chain/src/attacks.integration.test.ts)
(see [Attacks rejected by the node](#attacks-rejected-by-the-node-devnet)).

| Threat | Attack | Why it fails | Tests |
|---|---|---|---|
| T1 | Create without paying the fee, or underpaying | Create requires an output to the platform address with at least `ceil(total × fee_bps / 10000)` | `campaign.test.ak`: `t01_create_without_fee_output_fails`, `t01_create_with_underpaid_fee_fails`, `t01_fee_paid_to_another_address_fails` |
| T2 | Create two campaigns paying one fee (double satisfaction) | Exactly one token is minted under the policy per transaction | `campaign.test.ak`: `t02_minting_a_second_token_fails`, `t02_minting_two_nfts_fails`, `t02_two_campaign_outputs_fail` |
| T3 | Invalid initial datum: dirty bitmap, reversed dates, past deadline, ADA as reward token | Create validates the datum | `campaign.test.ak`: `t03_dirty_bitmap_fails`, `t03_bitmap_of_wrong_length_fails`, `t03_reversed_vesting_dates_fail`, `t03_short_merkle_root_fails`, `t03_zero_leaves_fails`, `t03_more_than_max_leaves_fails`, `t03_ada_as_reward_token_fails`, `t03_campaign_nft_as_reward_token_fails`, `t03_deadline_already_reached_fails`, `t03_empty_campaign_fails` |
| T4 | Forged Merkle proof, or a proof of the wrong length | The proof must have exactly `ceil(log2(total_leaves))` siblings and reach `merkle_root` | `claim.test.ak`: `t04_forged_proof_fails`, `t04_proof_too_long_fails`, `t04_proof_too_short_fails`; `encoding.test.ak`: `t04_forged_amount_does_not_reach_root`, `t04_forged_beneficiary_does_not_reach_root` |
| T5 | Claim the same leaf twice: same index, an alias index from last-node duplication, or a negative index | The bit is already set; `0 ≤ index < total_leaves`; the leaf hash commits to the index | `claim.test.ak`: `t05_same_index_twice_fails`, `t05_alias_index_of_duplicated_leaf_fails`, `t05_alias_index_rejected_by_bound_fails`, `t05_negative_index_fails`; `encoding.test.ak`: `t05_setting_a_claimed_index_again_fails`, `t05_alias_index_needs_the_index_in_the_leaf`. **Devnet:** a second Claim of the same index is refused by the builder, and a replay forged past that check is rejected by the node ([`campaign.integration.test.ts`](off-chain/src/campaign.integration.test.ts)) |
| T6 | Claim more than allocated, or a zero amount | The amount is part of the leaf, must be positive, and the campaign decreases by exactly that amount | `claim.test.ak`: `t06_more_than_allocated_fails`, `t06_zero_amount_fails`. **Devnet:** rejected by the node |
| T7 | Skip vesting, or vest in someone else's name | An output to the vesting script with an exact `VestingDatum` is required | `claim.test.ak`: `t07_no_vesting_output_fails`, `t07_vesting_for_someone_else_fails`. **Devnet:** rejected by the node |
| T8 | Two claims sharing one vesting output (double satisfaction) | Exactly one campaign input per transaction | `claim.test.ak`: `t08_two_campaign_inputs_fail` |
| T9 | Claim after the deadline | Upper validity bound `≤ claim_deadline` | `claim.test.ak`: `t09_claim_after_deadline_fails` |
| T10 | Close before the deadline, or without the owner's signature | Owner signature and lower bound `> claim_deadline` | `close.test.ak`: `t10_close_before_deadline_fails`, `t10_close_with_lower_bound_at_deadline_fails`, `t10_close_without_owner_signature_fails`; `validators/campaign.ak`: `spend_close_without_owner_signature_fails`. **Devnet:** both rejected by the node |
| T11 | Steal the NFT, or change `merkle_root` or another datum field | The continuation keeps the NFT and an identical datum except one bit | `claim.test.ak`: `t11_nft_removed_fails`, `t11_merkle_root_changed_fails`, `t11_claim_deadline_changed_fails`, `t11_another_bit_set_fails` |
| T12 | Lock the campaign by growing its datum without bound | Fixed-size bitmap and `total_leaves ≤ 4096` | `claim.test.ak`: `t12_bitmap_grows_fails`; also `campaign.test.ak`: `t03_more_than_max_leaves_fails` |
| T13 | Inflate outputs with foreign tokens or a reference script (Claim continuation, Claim vesting output, Create output) | Each output may hold only ADA and the expected tokens, and no reference script | `claim.test.ak`: `t13_foreign_token_on_continuation_fails`, `t13_reference_script_on_continuation_fails`, `t13_foreign_token_on_vesting_output_fails`, `t13_reference_script_on_vesting_output_fails`; `campaign.test.ak`: `t13_foreign_token_in_campaign_output_fails`, `t13_reference_script_on_campaign_output_fails`. **Devnet:** foreign token on the continuation rejected by the node |
| T14 | Create, Claim or Close with an infinite validity bound | Create and Claim need a finite upper bound; Close needs a finite lower bound | `campaign.test.ak`: `t14_create_with_infinite_upper_bound_fails`; `claim.test.ak`: `t14_infinite_upper_bound_fails`; `close.test.ak`: `t14_close_with_infinite_lower_bound_fails` |
| T15 | Send the vesting output or the continuation to an address with the submitter's stake credential, to collect staking rewards | The vesting output has no stake credential; the continuation keeps the input's full address | `claim.test.ak`: `t15_vesting_output_with_stake_credential_fails`, `t15_continuation_at_another_stake_credential_fails`. **Devnet:** stake credential on the vesting output rejected by the node |
| T16 | Create a vesting UTxO with a malformed schedule or a wrong locker | Exact `VestingDatum`: start, end, recovery = end + 30 days, locker = beneficiary | `claim.test.ak`: `t16_wrong_start_time_fails`, `t16_wrong_end_time_fails`, `t16_recovery_not_after_end_fails`, `t16_recovery_other_than_30_days_fails`, `t16_locker_other_than_beneficiary_fails` |

## Deployment (preprod)

The `campaign` validator applied to its final parameters: `platform` below,
`fee_bps = 50` and `vesting_hash` = the contracts-library linear vesting
script. Every campaign created with these parameters gets this script hash
and address. The campaign NFT policy ID is the same value as the script hash
(one validator with `mint` and `spend` handlers). To recompute the values
offline from the built blueprint:

```bash
just -f off-chain/Justfile deploy-info --platform <addr_test1…>   # or set PLATFORM_ADDRESS
```

| Item | Value |
|---|---|
| `campaign` script hash = campaign NFT policy ID | `e87a1ac5bff63619796e83faa14e58cdf4fd43f5efbafcdd9d1320e6` |
| Campaign script address | [`addr_test1wr585xk9hlmrvxted6pl4g2wtrxlfl2r7hhm4lxan5fjpesh7svzu`](https://preprod.cardanoscan.io/address/addr_test1wr585xk9hlmrvxted6pl4g2wtrxlfl2r7hhm4lxan5fjpesh7svzu) |
| Vesting script hash (contracts-library v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Vesting script address | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cardanoscan.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |
| Platform fee address | [`addr_test1qrsymkftlqnekwm9490kfge46hj72dv3efutfxsazr0tqcpn0h4t7qv6s6huge5dcm9yxhk4vgwvqg8k3uffk5uxyyaqalfpqu`](https://preprod.cardanoscan.io/address/addr_test1qrsymkftlqnekwm9490kfge46hj72dv3efutfxsazr0tqcpn0h4t7qv6s6huge5dcm9yxhk4vgwvqg8k3uffk5uxyyaqalfpqu) |
| Platform fee | 0.5% (`fee_bps = 50`), paid in the reward token at Create |

The demo transactions are listed under [Evidence](#evidence). The demo mint created 1,000,000,000 EPOCHTEST, a test token, with
`mint-test-token`. The demo Create locked 1,500 EPOCHTEST for 2 beneficiaries
at the campaign address, minted the campaign NFT under policy `e87a1ac5…`, and paid the 0.5% fee (8 EPOCHTEST,
`ceil(7.5)`) to the platform address. The demo Claim moved one beneficiary's
500 EPOCHTEST into a vesting UTxO at the vesting script address (no stake
credential, inline `VestingDatum`) and left 1,000 EPOCHTEST plus the NFT in
the campaign continuation at the same campaign address.

The demo Withdraw and Close come from two separate short test campaigns of 100
EPOCHTEST each, not the Create above. For the Withdraw, a Claim
([`bbd0153a…`](https://preprod.cardanoscan.io/transaction/bbd0153a8a887ab602647d78fe49b26143cbd32809a172ab58d94841fed7d752))
on campaign NFT `e0d843bf…` moved its 100 EPOCHTEST into vesting with a
10-minute window; the partial Withdraw then took the 56 EPOCHTEST released so
far to the beneficiary's wallet and left the remaining 44 locked in a vesting
continuation at the same vesting script address (no stake credential, inline
datum), accepted by the contracts-library vesting validator. The final Withdraw
then spent that vesting continuation (`ed69dddd…#0`) and sent the last 44
EPOCHTEST to the beneficiary, with no new continuation since nothing remained
locked. The Close targeted
a different campaign, created in
[`fe7905b6…`](https://preprod.cardanoscan.io/transaction/fe7905b6fa76943d321c4ba1c19ab255084098ecdb845088c0106591cdf0ead6)
(NFT `ae430575…`), whose 100 EPOCHTEST nobody claimed: after its claim deadline
it burned that NFT (-1 under policy `e87a1ac5…`) and returned the 100 to the
owner. The Create, Claim, both Withdraws and the Close were signed in the web
app with Lace.

### Deploying to Netlify

The landing page and the web app are two Netlify sites built from this same
repository, each with its own base directory and its own `netlify.toml`:

| Site | Base directory | Domain |
|---|---|---|
| Landing page | `landing/` | `epochdrop.arzium.com.ar` |
| Web app | `frontend/` | `app.epochdrop.arzium.com.ar` |

The build command, publish directory, Node.js version and public variables
(`PUBLIC_APP_URL` for the landing page; `CARDANO_NETWORK` and
`PLATFORM_ADDRESS` for the web app) come from those files. The web app build
also builds `off-chain/` first, which bundles the committed
`blueprint/plutus.json`, so no Aiken toolchain is needed.

The only variable to set by hand is `DEMETER_API_KEY`, on the web app site
(Site configuration → Environment variables). It ends up in the browser
bundle, where anyone can read it, so use a dedicated key with limits set on
the provider's side.

DNS records for `arzium.com.ar`:

```text
epochdrop      CNAME  <landing site>.netlify.app
app.epochdrop  CNAME  <app site>.netlify.app
```

Then add each domain as the custom domain of its site in Netlify.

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
vectors and tests, the frontend, the landing page, and the pitch deck,
pitch and whitepaper under [`docs/`](docs/).

| Component | What we use it for | Notes |
|---|---|---|
| [cardano-init](https://github.com/input-output-hk/cardano-init) | Project scaffold: Justfiles, component layout, devnet and off-chain wiring | Generated in the first commit (`chore: scaffold project with cardano-init`). |
| [contracts-library](https://github.com/input-output-hk/contracts-library) | Linear vesting validator and its MeshJS builders | Used as a dependency, pinned to v0.2.0 (`contracts-library-aiken` v0.2.0, `@contracts-library/meshjs` 0.2.0). Pre-release (v0.x) and **not audited**. |
| [Aiken stdlib](https://github.com/aiken-lang/stdlib) | Standard library for the validator | Pinned to v4.0.0. |
| [MeshJS](https://meshjs.dev) | Transaction building, wallet and provider access | `@meshsdk/core` pinned to 2.0.1. |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | `blake2b_256` for Merkle hashes and NFT names off-chain | Pinned to 1.8.2. |
| [Yaci DevKit](https://devkit.yaci.xyz) | Local devnet for end-to-end tests | |
| [React](https://react.dev) | UI library of the web app | `react` and `react-dom` pinned to 19.3.1 ([`frontend/package.json`](frontend/package.json)). |
| [Vite](https://vite.dev) | Dev server and bundler of the web app | `vite` 8.4.2, `@vitejs/plugin-react` 6.3.1, `vite-plugin-node-polyfills` 0.28.0 ([`frontend/package.json`](frontend/package.json)). |
| [Tailwind CSS](https://tailwindcss.com) | Styling of the web app and the landing page | `tailwindcss` and `@tailwindcss/vite` pinned to 4.3.5 ([`frontend/package.json`](frontend/package.json), [`landing/package.json`](landing/package.json)). |
| [Astro](https://astro.build) | Static site framework of the landing page | `astro` 7.5.1, `@astrojs/check` 0.9.12 ([`landing/package.json`](landing/package.json)). |
| [Inter](https://github.com/rsms/inter) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) | Fonts of the pitch deck | Bundled in [`docs/pitch-deck/assets/fonts/`](docs/pitch-deck/assets/fonts/); SIL Open Font License. |
| Dev tooling | Lint/format, type checking, tests, scripts and PDF export | [Biome](https://biomejs.dev) 2.6.6, TypeScript (5.9.3 in frontend and landing, ^5.0.0 in off-chain), [Vitest](https://vitest.dev) (5.1.2 in frontend and landing, ^2.0.0 in off-chain), `tsx` ^4.0.0 and `dotenv` ^16.4.0 (off-chain CLI), `@types/*`; [Playwright](https://playwright.dev) for [`docs/pitch-deck/export.mjs`](docs/pitch-deck/export.mjs) (not a pinned dependency). |
