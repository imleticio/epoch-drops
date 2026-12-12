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
the user's name and released over time. The platform charges a **0.5% fee**,
enforced by the validator when the campaign is created.

The full protocol specification is in [`spec/epoch-drop.md`](spec/epoch-drop.md).

## Try it

- **Web app:** <https://app.epochdrop.arzium.com.ar>
- **Landing page:** <https://epochdrop.arzium.com.ar>
- **Demo video:** TBD
- **What you need:** [Lace](https://www.lace.io) (or another CIP-30 wallet)
  set to Cardano Preprod, and some tADA from the
  [testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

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
  [`spec/epoch-drop.md`](spec/epoch-drop.md), each with tests named after it.
- **Golden vectors** shared by the Aiken and the TypeScript tests:
  [`spec/test-vectors.json`](spec/test-vectors.json).
- **Devnet end-to-end test** of the whole protocol:
  [`off-chain/src/campaign.integration.test.ts`](off-chain/src/campaign.integration.test.ts).
- **Test counts:** `aiken check` runs 116 checks; the off-chain suite runs
  258 tests (plus the devnet end-to-end test, skipped when no devnet is
  running); the frontend suite runs 219 tests.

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
├── frontend/             # Vite + React web app: Create, Claim, Vesting (preprod)
├── landing/              # Astro + Tailwind CSS product landing page (static)
├── docs/                 # Pitch and demo script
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

CI runs `aiken fmt --check` and `aiken check`, Biome, the typecheck and the
unit tests of the off-chain package, the frontend and the landing page, and
`just build`.
It does not run the devnet end-to-end test.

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
vectors and tests, and the frontend.

| Component | What we use it for | Notes |
|---|---|---|
| [cardano-init](https://github.com/input-output-hk/cardano-init) | Project scaffold: Justfiles, component layout, devnet and off-chain wiring | Generated in the first commit (`chore: scaffold project with cardano-init`). |
| [contracts-library](https://github.com/input-output-hk/contracts-library) | Linear vesting validator and its MeshJS builders | Used as a dependency, pinned to v0.2.0 (`contracts-library-aiken` v0.2.0, `@contracts-library/meshjs` 0.2.0). Pre-release (v0.x) and **not audited**. |
| [Aiken stdlib](https://github.com/aiken-lang/stdlib) | Standard library for the validator | Pinned to v4.0.0. |
| [MeshJS](https://meshjs.dev) | Transaction building, wallet and provider access | `@meshsdk/core` pinned to 2.0.1. |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | `blake2b_256` for Merkle hashes and NFT names off-chain | Pinned to 1.8.2. |
| [Yaci DevKit](https://devkit.yaci.xyz) | Local devnet for end-to-end tests | |
