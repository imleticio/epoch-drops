# Epoch Drops — demo script (3–5 minutes)

Create a campaign, claim from it, and withdraw from the resulting vesting
position, all on Cardano preprod from the web app.

---

## Setup checklist (before the demo)

- [ ] **Lace** installed and set to **Cardano Preproducción** (Cardano
      Preprod). The app refuses a mainnet wallet.
- [ ] Two accounts or addresses you control in the wallet (**A** creates and
      claims, **B** is the second beneficiary).
- [ ] **tADA** in account A for fees and the min-ADA of the outputs (preprod
      faucet).
- [ ] A **test reward token** in account A:
      `just -f off-chain/Justfile mint-test-token` mints 1,000,000,000
      EPOCHTEST to the wallet from `MNEMONIC` in `.env` (use the same seed as
      Lace, or send the tokens to Lace afterwards). It refuses mainnet.
- [ ] Root `.env`: `CARDANO_NETWORK=preprod`, `DEMETER_API_KEY` (or
      `BLOCKFROST_API_KEY`) and **`PLATFORM_ADDRESS`** (a preprod
      `addr_test1…` address). Without `PLATFORM_ADDRESS`, Create and Claim
      are disabled.
- [ ] `just frontend` running, app open at <http://localhost:5173>.
- [ ] A CSV ready, for example `demo.csv`:

  ```csv
  address,amount
  addr_test1…A,1000
  addr_test1…B,500
  ```

- [ ] **Plan B open in other tabs** (see the end): screenshots and the devnet
      end-to-end output.
- [ ] To show the Vesting screen with tokens already released, run one Create
      and Claim **before** the demo with a short vesting window (a few
      minutes), so a position is ready.

---

## Script

### 0:00–0:30 · The problem

- Show the title page of the [pitch document](pitch.pdf).
- **Say:** "When an airdrop lands unlocked, a large part of it is sold within
  days; Epoch Drops makes every claim land in vesting instead."

### 0:30–1:45 · Create

1. Click **Create campaign** in the top bar. In **1. Wallet**, click
   **Lace** and approve.
   **Say:** "The app runs on preprod only; a mainnet wallet is refused."
2. In **2. Beneficiaries**, use **Upload CSV** (or paste) with the two
   addresses. The preview shows **Beneficiaries (total_leaves)**, **Total**,
   **Merkle root** and the rows.
   **Say:** "The whole list becomes one 32-byte Merkle root; bad rows are
   reported line by line before anything is signed."
3. In **3. Create campaign**, choose the **Reward token** (EPOCHTEST), keep
   or shorten **Vesting start**, **Vesting end** and **Claim deadline**, and
   point at the fee line ("0.5% fee: … tokens to the platform, total locked …").
   **Say:** "The 0.5% fee is paid in the reward token on top of the deposit,
   and the validator rejects a campaign that does not pay it."
4. Click **Create campaign** ("Signing and submitting…"), sign in Lace.
5. Open the **Transaction** link (preprod Cardanoscan). Point at
   **Campaign address** and **Campaign id (NFT)**.
   **Say:** "One transaction locks the deposit, pays the fee and mints the
   campaign NFT."
6. Click **Download campaign JSON (share with beneficiaries)**.
   **Say:** "This file holds every proof; the creator shares it, nothing is
   stored on our side."

### 1:45–2:45 · Claim

1. Click **Claim** in the top bar. In **2. Campaign**, pick the file in
   **Campaign JSON** (or paste a URL and click **Load**). The app shows
   "Campaign loaded: 2 beneficiaries" and the campaign id from the JSON.
2. In **3. Claim**, the eligibility line reads "You are eligible for …
   tokens, vesting from … to …".
   **Say:** "The app finds this wallet's leaf and checks on-chain that it has
   not been claimed yet."
3. Click **Claim** ("Claiming…"), sign in Lace.
4. Open the **Transaction** link; point at **Claimed**, **Vesting UTxO** and
   **Vesting address**.
   **Say:** "The tokens did not reach the wallet: they are locked in a
   contracts-library vesting position in the claimer's name, and the
   campaign's bitmap marks this leaf as paid, so it can never be claimed
   twice."

### 2:45–3:45 · Vesting

1. Click **Vesting** in the top bar. **2. Vesting positions** lists the
   position from the claim (or the one prepared before the demo).
2. Point at the block grid with its **Withdrawn / Available / Locked**
   chips, the **Released**, **Withdrawn** and **In contract** rows, and the
   schedule line below them.
   **Say:** "Tokens are released linearly over time; the contract, not us,
   decides how much is available."
3. Click **Withdraw … available**, sign in Lace, open the **Transaction**
   link and point at **Withdrawn**. Click **Refresh** to see the grid update.
   **Say:** "The beneficiary withdraws only what has been released; the rest
   stays locked."

### 3:45–4:30 · Close and the full lifecycle

- Click **Close** in the top bar and load the JSON (or type the campaign id)
  of a campaign whose claim deadline has passed, created before the demo with
  a short deadline; for the campaign created above the view only shows the
  countdown to its deadline. Click **Close campaign** and sign in Lace with
  the creating wallet: the unclaimed tokens return to the creator and the
  campaign NFT is burned.
  **Say:** "After the deadline only the creator can close, and only what
  nobody claimed comes back."
- Show the devnet end-to-end test output (run beforehand):

  ```bash
  cd off-chain && CARDANO_INIT_REQUIRE_DEVNET=1 npx vitest run src/campaign.integration.test.ts
  ```

  ("creates, claims, vests, withdraws and closes a campaign").
  **Say:** "This test runs the whole lifecycle on a local chain: create,
  claim, a second claim of the same leaf rejected, withdraw after the vesting
  end, and close after the deadline."

### 4:30–5:00 · Wrap-up

- **Say:** "No operator, vesting by default, a fee the contract enforces,
  up to 4,096 recipients per campaign; next: batch claims, sharding and a
  configurable fee."

---

## Plan B (preprod slow or down)

- **Screenshots** of each step taken in a rehearsal run: the CSV preview,
  the fee line, the Create result with its Cardanoscan page, the eligibility
  line, the Claim result, and the Vesting screen before and after a withdraw.
  Walk through them with the same lines as above.
- **Devnet end-to-end output**, recorded in a rehearsal (see the README,
  *Testing*): start the devnet with `just -f devnet/Justfile dev`, run
  `just build`, then the command in the Close step. It covers the full
  lifecycle without preprod.
- If only a claim is slow ("Retrying… (n of m): another claim spent the
  campaign UTxO first"), sign again when Lace asks, and keep talking over the
  Vesting screen with the position prepared before the demo.
