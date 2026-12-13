# Epoch Drops: speaker notes

Talk track for the 15 slides of `index.html` / `pitch.pdf`. About 40 seconds
per slide, 10 minutes in total (roughly 100 spoken words per slide). Every
figure is from the repository: `README.md`, `docs/pitch.md`,
`spec/epoch-drop.md` and the whitepaper sources in `docs/whitepaper/`.

| # | Slide | Time | Running |
|---|---|---|---|
| 1 | Meet Epoch Drops | 0:35 | 0:35 |
| 2 | The problem | 0:45 | 1:20 |
| 3 | The solution | 0:40 | 2:00 |
| 4 | How it works | 0:45 | 2:45 |
| 5 | Product | 0:40 | 3:25 |
| 6 | Why it is new | 0:45 | 4:10 |
| 7 | Security | 0:45 | 4:55 |
| 8 | Completion | 0:40 | 5:35 |
| 9 | Built with | 0:35 | 6:10 |
| 10 | Business model | 0:45 | 6:55 |
| 11 | Market | 0:40 | 7:35 |
| 12 | Who it is for | 0:40 | 8:15 |
| 13 | Roadmap | 0:35 | 8:50 |
| 14 | Team | 0:30 | 9:20 |
| 15 | Try it now | 0:40 | 10:00 |

## 1. Meet Epoch Drops (0:35)

- Hi, we are Leonel and Joel, and this is Epoch Drops.
- Epoch Drops runs reward campaigns with built-in vesting on Cardano: airdrops
  that can't be dumped on day one.
- It is not a mock-up. It is live on Cardano preprod today, and every number
  in the next ten minutes comes from our repository.

## 2. The problem (0:45)

- Protocols reward their communities with tokens: liquidity providers,
  borrowers, NFT holders, delegators, voters.
- When the whole allocation lands in wallets on day one, much of it is sold
  straight away. The price drops and the incentive is gone.
- Keyrock studied 62 airdrops across 6 chains: 88% of the tokens launched with
  airdrops in 2024 lost value, most within 15 days.
- Nansen: about 41% of the top 10,000 ZKsync airdrop addresses sold
  everything within 24 hours.
- And an academic study cites 75% of Uniswap airdrop recipients dumping all
  their tokens within a week.

## 3. The solution (0:40)

- Today, adding vesting means one of two things: write and audit your own
  contracts, or hand the tokens to an operator and trust them to release them
  on time.
- Epoch Drops removes both. Every claim lands in vesting.
- The claimed tokens never go straight to a wallet. They go into a linear
  vesting position in the member's name, built on IOG's open-source
  contracts-library, and unlock over time.
- The rules live in an on-chain validator: nobody, including us, can move the
  funds anywhere other than the beneficiaries' vesting, or back to the creator
  after the deadline.

## 4. How it works (0:45)

- One CSV in, vesting out. Five steps.
- Create: the creator uploads a CSV of addresses and amounts. Only a 32-byte
  Merkle root goes on-chain, with the deposit, the vesting schedule, the claim
  deadline and the 0.5% fee. A unique NFT identifies the campaign.
- Claim: the member connects a wallet and claims with a Merkle proof. The
  validator checks the proof and sets one bit, so no leaf is paid twice.
- Vest: exactly that amount goes into contracts-library linear vesting, in
  their name.
- Withdraw: the member takes what has been released so far.
- Close: after the deadline, the creator recovers what nobody claimed and the
  NFT is burned. Up to 4,096 beneficiaries, one transaction to launch.

## 5. Product (0:40)

- This is the web app, live at app.epochdrop.arzium.com.ar.
- Create: paste or upload the CSV; invalid rows are reported line by line
  before anything is signed; you see the recipients, the total, the Merkle
  root and the 0.5% fee line, then sign with Lace.
- Claim: load the campaign JSON; the app finds your allocation and checks
  on-chain whether it was already claimed.
- Vesting: released, withdrawn and still locked, and a Withdraw button.
- And Close for the owner after the deadline. These screens are the app's
  demo mode; on preprod every step is a real transaction.

## 6. Why it is new (0:45)

- Streaming tools are built around one stream per recipient. We commit up to
  4,096 allocations to one Merkle root, in one campaign UTxO.
- Who has claimed is a 512-byte bitmap: one bit per beneficiary. It has a
  fixed size, so the campaign state never grows and can never get too big to
  spend.
- One Aiken validator has a mint handler and a spend handler, so the NFT
  policy and the campaign address share one script hash.
- Vesting is enforced on-chain: a claim without the exact vesting output
  fails. The fee is enforced on-chain too: no fee, no campaign.
- And a claim at the cap, 4,096 leaves with a 12-sibling proof, fits the
  execution budget; there is a test for it.

## 7. Security (0:45)

- Our spec lists 16 threats, T1 to T16: skipping the fee, forged proofs,
  double claims, skipping vesting, closing early, stealing the NFT, stuffing
  foreign tokens, capturing staking rewards, and more.
- Each one has Aiken tests that build the attack and must fail. `aiken check`
  runs 116 checks, 58 of them named after a threat.
- Six attacks also ran as real transactions on a Yaci devnet, and the node
  rejected every one: T6, T7, T10 twice, T13 and T15. Honest control
  transactions built the same way were accepted.
- Golden test vectors are checked byte for byte by both the Aiken and the
  TypeScript tests.
- One caveat: the contracts-library is pre-release and not audited, so its
  version is pinned.

## 8. Completion (0:40)

- The whole lifecycle ran on Cardano preprod: six transactions.
- A test token mint, then Create with the 0.5% fee paid on-chain, a Claim into
  vesting, a partial withdraw of 56 of 100 tokens, the final withdraw, and a
  Close that burned the NFT. The last five were signed in the web app with
  Lace. All six are linked in the README.
- Test counts from `just test`: 116 Aiken checks, 292 off-chain tests, 245
  frontend tests and 66 landing-page tests.
- And a devnet end-to-end test runs Create, Claim, a rejected double claim,
  Withdraw and Close as real transactions.

## 9. Built with (0:35)

- We started from the cardano-init scaffold: Justfiles, the component layout,
  devnet and off-chain wiring.
- Vesting is IOG's contracts-library v0.2.0. Our validator takes its vesting
  script hash as a parameter, and withdrawals use its `claimParts` builder.
- The campaign validator is Aiken, v1.1.24.
- Transactions, wallet and provider access are MeshJS 2.0.1.
- And Yaci DevKit runs our end-to-end and attack tests as real transactions.

## 10. Business model (0:45)

- We earn 0.5% of every campaign, paid in the reward token when the campaign
  is created, on top of the deposit, so every recipient still gets the full
  amount on the list.
- The fee can't be skipped: the validator rejects a Create unless it pays at
  least ceil(total × 50 / 10,000) to the platform address.
- Example, with hypothetical amounts: a 10,000,000-token campaign pays a
  50,000-token fee, so the creator deposits 10,050,000.
- Revenue is 0.5% of campaign volume. With assumed volumes, 10 campaigns of
  $25k a year give $1,250; 50 of $100k give $25,000; 200 of $250k give
  $250,000.
- Network fees are paid by whoever submits each transaction, so our marginal
  on-chain cost per campaign is zero.

## 11. Market (0:40)

- Big distributions already happen on Cardano. The Orcfax ISPO distributed
  100 million FACT with 6-month vesting; at 0.5% that would be a 500,000 FACT
  fee. Minswap's fair launch distributed 125 million tokens: 625,000. Liqwid
  distributed 60% of its LQ supply linearly over 3 years. These programmes did
  not use Epoch Drops; the figures show the scale.
- Vesting tools exist on other chains, and none runs on Cardano: Streamflow
  charges 0.19% plus 0.16 to 0.21 SOL, Sablier about $0.99 per withdrawal,
  Hedgey is free.
- We cost more. Our bet is on native, operator-free vesting by default, with
  the fee enforced by the contract.

## 12. Who it is for (0:40)

- Anyone who distributes a native token: DEXs with liquidity rewards, lending
  protocols rewarding suppliers and borrowers, NFT projects dropping to
  holders, and DReps and stake pools rewarding their delegators.
- Our go-to-market plan starts with recurring payers: DReps and stake pools
  reward again and again, so one integration means many campaigns.
- Onboarding is light: one CSV and one transaction; the creator needs no asset
  other than the reward token, and beneficiaries need no account.
- And we lead with the data from slide 2, shown to teams about to launch a
  token.

## 13. Roadmap (0:35)

- Today: live on preprod, full lifecycle, 16 threats tested.
- Next: batch claim, many claims in one transaction; sharding, for concurrent
  claims and more than 4,096 recipients; per-epoch release steps; pausing a
  campaign through the contracts-library Settings; and a configurable fee:
  tiers, per campaign, or paid in ADA.
- We are open about today's limits: one claim per block, 4,096 per campaign,
  preprod only, and a vesting library that is not audited yet. The roadmap
  items have no dates yet.

## 14. Team (0:30)

- We are two. Leonel, @imleticio, on the on-chain validators in Aiken.
- Joel, @senkuch4n, on off-chain transaction building and the frontend, in
  TypeScript with MeshJS.
- The spec, the campaign validator, the off-chain core, the golden vectors and
  tests, and the web app are our work; the third-party pieces are listed in
  the README.

## 15. Try it now (0:40)

- Epoch Drops: airdrops that can't be dumped on day one.
- It is live at app.epochdrop.arzium.com.ar. Connect Lace on preprod and run a
  campaign end to end.
- The code is at github.com/imleticio/epoch-drops, the 90-second video is at
  youtu.be/l7ZB5BK_0kk, and the landing page is epochdrop.arzium.com.ar.
- Thank you.
