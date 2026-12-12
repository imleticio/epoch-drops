# Epoch Drops — pitch deck

Reward campaigns with built-in vesting on Cardano.

---

## 1. The problem: airdrop and dump

- Protocols reward their communities with tokens: liquidity providers,
  borrowers, NFT holders, delegators, voters.
- When the whole allocation lands in wallets on day one, a large part of it is
  sold straight away. The price drops, the community that was meant to be
  rewarded watches its tokens lose value, and the incentive is gone.
- Adding vesting today means either writing and auditing custom contracts, or
  handing the tokens to an operator and trusting them to release them on time.
- Scale of the problem:
  - For 1INCH, about **40%** of the airdropped tokens were swapped or sent to
    an exchange within 24 hours, and about **50%** within a week
    ([Flipside via CoinMarketCap, 2021](https://coinmarketcap.com/academy/article/airdrop-analysis-by-flipside-crypto-fei-uni-and-1inch)).
  - Selling on an exchange was the recipients' first action after claiming
    for **65.75%** of Lido tokens, **58.67%** of 1inch, **48.21%** of
    Optimism, **19.79%** of Arkham and **13.56%** of dYdX. The same paper
    cites **75%** of Uniswap airdrop recipients and **61%** of ParaSwap
    recipients dumping all their tokens within a week
    ([Messias, Yaish, Livshits, "Airdrops: Giving Money Away Is Harder Than It Seems"](https://arxiv.org/html/2312.02752)).
  - About **41%** of the top 10,000 ZKsync airdrop addresses sold everything
    within 24 hours ([Nansen via Cryptonews, June 2024](https://cryptonews.com/news/almost-half-of-zksync-airdrop-recipients-sold-all-of-their-tokens-nansen/)).
  - Keyrock studied 62 airdrops across 6 chains
    ([Keyrock, "Airdrops in the Barren Desert", Sep 2024](https://keyrock.com/airdrops-in-the-barren-desert/)):
    **88%** of the tokens launched with airdrops in 2024 lost value, most
    within 15 days ([DL News summary](https://www.dlnews.com/articles/snapshot/keyrock-study-says-most-token-airdrops-crash-after-launch/)).

---

## 2. The solution: Epoch Drops

A platform for **reward campaigns whose claims land in vesting**.

- The project uploads a list of `address,amount` and deposits the tokens.
- Each community member claims their share with a Merkle proof.
- Claimed tokens **never go straight to the wallet**: they go into a
  **linear vesting** position in the member's name, built on the
  open-source [contracts-library](https://github.com/input-output-hk/contracts-library),
  and are released over time.
- **No operator to trust.** The rules live in an on-chain validator: nobody,
  including us, can move the funds anywhere other than the beneficiaries'
  vesting positions, or back to the creator after the claim deadline.

---

## 3. How it works

1. **Create.** The creator uploads the CSV. The app builds a Merkle tree and
   publishes only its 32-byte root on-chain, together with the deposit, the
   vesting schedule and the claim deadline. A unique campaign NFT identifies
   the campaign.
2. **Claim.** A community member connects their wallet, the app finds their
   proof, and one transaction moves exactly their amount into a vesting
   position in their name. A fixed-size bitmap records who has claimed, so a
   leaf can never be paid twice.
3. **Withdraw.** As time passes, the member withdraws the released tokens from
   their vesting position.
4. **Close.** After the deadline, the creator recovers whatever was not
   claimed and the campaign NFT is burned.

Up to 4,096 beneficiaries per campaign; one CSV, one transaction to launch.

---

## 4. Demo flow

- **Creator screen:** connect wallet → choose the reward token → upload CSV →
  preview (number of recipients, total, 0.5% fee, Merkle root, row-by-row
  validation errors) → set vesting start/end and claim deadline → sign →
  share the campaign link.
- **Claimer screen:** open the campaign link → connect wallet → see the
  allocation and the vesting schedule → claim → see the vesting position.
- **Withdraw screen:** see released versus locked tokens → withdraw.

Live on Cardano preprod: see the README (Preprod deployment).
The step-by-step demo script is in [demo.md](demo.md).

---

## 5. Who pays, and why

**Customers:** anyone who distributes a native token to many people.

| Customer | Typical campaign |
|---|---|
| DEXs | Liquidity-mining and trading rewards |
| Lending protocols | Rewards for suppliers and borrowers |
| NFT projects | Token drops to holders |
| DReps | Rewards for the people who delegate their vote |
| Stake pools | Extra rewards for delegators |

**Why they pay:** they get vesting for their community without writing,
auditing or operating their own contracts, and without asking anyone to trust
a middleman. Their token is protected from day-one dumping, and the rewards
keep their community engaged for the whole vesting period.

---

## 6. Revenue model

- **0.5% platform fee per campaign** (`fee_bps = 50`), paid **in the reward token** when the
  campaign is created.
- The fee is **enforced by the validator**: a campaign cannot exist unless the
  creation transaction pays at least `ceil(total × 0.5%)` to the platform
  address. There is no off-chain invoice to skip.
- The fee is paid **on top of** the deposit, so every recipient receives the
  full amount on their list.

**Worked example (illustrative, hypothetical amounts):**

| | Tokens |
|---|---|
| Campaign total (sum of the CSV) | 10,000,000 |
| Platform fee (0.5%) | 50,000 |
| Creator deposits in total | 10,050,000 |

Revenue grows with the number and size of campaigns:
`revenue = Σ (campaign total × 0.5%)`, held as a basket of the reward tokens of
our customers. We have no measured campaign volume yet; the Cardano programs
on the next slide show the size of distributions that already happen.

**Honest comparison:** 0.5% is still above what tools on other chains charge
(Streamflow takes 0.19% of the tokens, Hedgey has a free tier; see slide 7),
but it is in the same range. The fee is paid in the reward token, so creators
need no extra asset, and it is enforced on-chain by the contract itself. In
return they get what those tools do not offer: a distribution native to
Cardano, with no operator and vesting by default. The fee is a parameter of
the validator, so lower or configurable tiers are on the roadmap.

---

## 7. Market and comparison

- Token distribution is a recurring need for every project that issues a token
  on Cardano, and several programs already release rewards over time:
  - **Orcfax ISPO:** 100M FACT distributed with a 6-month vesting through
    Tosidrop ([Orcfax ISPO prospectus](https://orcfax.io/assets/Orcfax-ISPO-Prospectus--March15-2023.pdf)).
  - **Liqwid:** 60% of the LQ supply distributed linearly over 3 years
    ([Liqwid LQ tokenomics update](https://liqwid-finance.medium.com/lq-tokenomics-update-airdrop-3fd4721183d8)).
  - **Minswap FISO:** 125M tokens in its fair-launch stake-pool offering
    ([Minswap fair-launch tokenomics](https://medium.com/minswap/minswap-fair-launch-tokenomics-and-fiso-airdrop-start-date-a75f3e75a546)).
  - **Iagon:** a liquidity-provider rewards program
    ([Iagon docs](https://docs.iagon.com/overview/lspo)).
- Existing options:
  - **Plain airdrops / bulk sends:** cheap, but tokens arrive unlocked —
    exactly the airdrop-and-dump problem.
  - **Custodial or operator-run distribution:** vesting is possible, but users
    must trust the operator to release tokens on time.
  - **Custom contracts per project:** flexible, but every team pays for
    development and audits again.
  - **Vesting and claim tools on other chains** (none of these run on
    Cardano):

    | Tool | Chain | Pricing |
    |---|---|---|
    | [Streamflow](https://docs.streamflow.finance/en/articles/9675153-costs-of-using-streamflow) | Solana | Vesting: 0.16–0.21 SOL plus a 0.19% token fee; airdrop claims paid by the recipient |
    | [Sablier](https://sablier.com/pricing) | EVM | Flat interface fees: about $0.99 per withdrawal, up to $1.99 per airdrop claim |
    | [Hedgey](https://hedgey.finance/vesting) | EVM | Vesting and claims, free |
- **Epoch Drops:** streaming tools pay a handful of recipients per
  transaction; Epoch Drops commits up to 4,096 allocations to one Merkle root
  in a single campaign UTxO, and every claim lands in contracts-library linear
  vesting — an airdrop that can't be dumped on day one. Native to Cardano, no
  operator in the loop, and a fee enforced on-chain. It costs more than
  Streamflow or Hedgey, and that is the trade-off we are betting on.

---

## 8. Why Cardano, why now

- **Native tokens:** reward tokens are first-class assets, so the campaign
  only has to move them; there is no token contract to integrate with.
- **eUTxO:** every transaction is validated deterministically before it is
  submitted, so a claim either succeeds exactly as previewed or does not
  happen.
- **Composability with open infrastructure:** vesting reuses the
  contracts-library linear vesting validator instead of reinventing it.
- **Community-driven ecosystem:** DReps and stake pools, both unique to
  Cardano's governance and staking model, are natural customers who already
  reward their communities.
- **Why now:** Cardano projects already run large reward programs with
  vesting or linear schedules (Orcfax, Liqwid, Minswap, Iagon; see slide 7),
  and the airdrop-and-dump data on slide 1 shows what happens without them.

---

## 9. Security

- **On-chain fee enforcement:** the fee is checked by the validator at
  creation time, and one fee payment can never back two campaigns.
- **16 threats, each covered by a test that must fail**, including:
  - forged or wrong-length Merkle proofs;
  - claiming the same allocation twice, or more than allocated;
  - sending claimed tokens anywhere but the beneficiary's vesting;
  - claiming after the deadline, or closing before it;
  - stealing the campaign NFT or rewriting the campaign terms;
  - attaching foreign tokens or a stake key to capture staking rewards;
  - creating a vesting position that could never be withdrawn.
- **Bounded state:** the claim record is a fixed-size bitmap, so a campaign
  can never become too large to spend and get stuck with funds inside.
- **Shared test vectors:** on-chain and off-chain code are checked byte for
  byte against the same reference values.
- Honest caveat: the contracts-library is pre-release and not yet audited;
  its versions are pinned.

---

## 10. Roadmap

1. **Batch claim:** a relayer claims for many users in one transaction.
2. **Sharding:** split large campaigns across several UTxOs for more
   concurrent claims and more than 4,096 recipients.
3. **Per-epoch steps:** release tokens epoch by epoch instead of linearly.
4. **Pause:** pause a campaign through the contracts-library Settings.
5. **Configurable fee:** the fee is already a validator parameter, so the
   next step is lower tiers, a fee set per campaign, or a fee paid in ADA.

Timeline: hackathon submission on 13 December. The roadmap items above have
no dates yet.

---

## 11. Team

| | Role |
|---|---|
| **Leonel** (@imleticio) | On-chain validators (Aiken) |
| **Joel** (@senkuch4n) | Off-chain transaction building and frontend (TypeScript, MeshJS) |

Contact: see the repository.
