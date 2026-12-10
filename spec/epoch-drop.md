# Epoch Drops protocol

> Specification of the Epoch Drops reward campaigns. It replaces
> [`giftcard.md`](giftcard.md) once the `campaign` validator is implemented;
> until then the gift-card example is still what the code implements.
> Questions still to be answered are listed under
> [Open items](#open-items) at the end of this document.

## Overview

Epoch Drops is a platform for **reward campaigns with vesting**. A protocol (a
DEX, a lending market, an NFT project, a DRep, a stake pool) distributes a
native token to many users:

1. The **creator** deposits the tokens and supplies a CSV with two columns,
   `address,amount`.
2. The platform publishes on-chain the root of a Merkle tree built from that
   list.
3. Each user claims their share by presenting a Merkle proof.
4. **Claimed tokens never go to the user's wallet.** They go to a **linear
   vesting** UTxO of the
   [contracts-library](https://github.com/input-output-hk/contracts-library)
   in the user's name, and are released over time.
5. The platform charges a **2% fee**, and the validator itself requires it to
   be paid when the campaign is created.

Why it matters: airdrops released all at once tend to be sold immediately
("airdrop and dump"). With vesting, the community receives incentives that are
released gradually, and the distributing protocol does not have to operate or
trust anyone to do it.

## Actors

| Actor     | Role                                                                                   |
|-----------|----------------------------------------------------------------------------------------|
| Creator   | Creates the campaign: deposits `total` reward tokens, pays the fee, signs `Close`.      |
| Claimant  | Community member listed in the CSV; the beneficiary of a Merkle leaf.                  |
| Submitter | Whoever builds and submits a `Claim` (usually the claimant, but anyone may do it).     |
| Platform  | Receives the creation fee at the `platform` address.                                   |

## Assets

- **Campaign NFT**: exactly one token under the `campaign` policy per
  campaign.
  - Its policy id is the hash of the `campaign` validator (same script for
    `mint` and `spend`), so it equals the payment credential of the campaign
    address.
  - Its asset name is derived from a one-shot seed UTxO (see `Create`), so each
    campaign has its own name.
- **Reward token**: the native token being distributed, `(PolicyId,
  AssetName)`. It is never ADA.
- **Campaign UTxO**: the single UTxO at the campaign address holding the NFT,
  the unclaimed reward tokens, some ADA, and the `CampaignDatum`.
- **Vesting UTxO**: one per claim, at the contracts-library linear vesting
  script, holding `amount` of the reward token for one beneficiary.

## Validators

### `campaign` (one validator, `mint` + `spend` handlers)

The NFT policy needs the campaign address, and the campaign validator needs the
NFT policy. Two separately parameterised scripts would form a circular
dependency that cannot be compiled. A single Aiken validator with a `mint` and
a `spend` handler solves it: the policy id equals the script hash of the
address, so each handler knows the other without cross parameters.

```
validator campaign(platform: Address, fee_bps: Int, vesting_hash: ScriptHash) {
  mint(redeemer: MintAction, policy_id, tx)                         // Create | Burn
  spend(datum: CampaignDatum, redeemer: SpendAction, own_ref, tx)  // Claim | Close
}
```

Parameters:
- `platform: Address`: the address that receives the fee.
- `fee_bps: Int`: the fee in basis points; `200` (2%).
- `vesting_hash: ScriptHash`: the script hash of the contracts-library linear
  vesting validator that claims are sent to. With the pinned
  contracts-library v0.2.0 it is
  `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` (from the
  library's `plutus.json`; identical in v0.1.0).

The campaign validator does **not** read a Settings UTxO; pausing a campaign is
on the roadmap, not in the MVP.

#### Datum

```
CampaignDatum {
  owner:          VerificationKeyHash     // the creator; signs Close
  reward_token:   (PolicyId, AssetName)   // never ADA
  merkle_root:    ByteArray               // 32 bytes
  total_leaves:   Int                     // number of beneficiaries (N)
  claimed:        ByteArray               // bitmap: bit i = 1 once index i has claimed
  vesting_start:  POSIXTime
  vesting_end:    POSIXTime
  claim_deadline: POSIXTime
}
```

Why a bitmap and not `List<Int>`: a list grows with every claim and must be
traversed to check whether an index has claimed. With a few hundred users it
exceeds the maximum transaction size or the execution budget, and the campaign
gets **stuck with the tokens inside**. The bitmap has a fixed size of
`ceil(N / 8)` bytes and is checked in constant time: 4096 users fit in 512
bytes.

**Bitmap layout (MSB first).** Bit `i` lives in byte `i / 8`, counted from
the start of the byte array, under the mask `0x80 >> (i % 8)`: index `0` is
bit `0x80` of byte `0`, index `7` is bit `0x01` of byte `0`, index `8` is bit
`0x80` of byte `1`. On-chain and off-chain code must use this exact layout.

- **Read (Aiken):** `bytearray.test_bit(claimed, i)` from the pinned stdlib
  v4.0.0, which uses this layout (its documented example:
  `test_bit(#"8b765f", 0) == True`, since `0x8b = 1000 1011`).
- **Write (Aiken):** the stdlib has no `set_bit`. Slice the bitmap before
  byte `i / 8`, append the new byte `byte + pow2(7 - i % 8)` (valid because
  the bit is known to be `0`), and concatenate the rest.
- **Write (TypeScript):** `bm[i >> 3] |= 0x80 >> (i & 7)`.
- The native Plutus V3 builtins `readBit` / `writeBits` are **not** used:
  they index from the last byte, and the stdlib does not expose them.

**MVP limit:** `total_leaves ≤ 4096` (to be confirmed by the budget test).

#### Redeemers

```
MintAction  = Create { seed: OutputReference } | Burn
SpendAction = Claim { index: Int, beneficiary: VerificationKeyHash, amount: Int, proof: List<ByteArray> }
            | Close
```

#### `mint` — `Create { seed }`

- Exactly **one** token of this policy is minted, and no other token is minted
  or burned under this policy in the transaction. This allows a single campaign
  per transaction and prevents double satisfaction of the fee payment.
- `seed` is spent by the transaction. The NFT's asset name is
  `blake2b_256(seed.transaction_id ++ from_int_big_endian(seed.output_index, 2))`.
  In TypeScript: the 32-byte transaction hash followed by the output index as
  2 bytes big-endian, hashed with `blake2b_256`.
- There is exactly **one output** at the `campaign` address, and that output:
  - holds the NFT and `total` of `reward_token`, with `total > 0`;
  - holds **no other native token** (ADA in any amount is allowed);
  - carries a valid **inline** `CampaignDatum`:
    - `claimed` is all zeros, with length `ceil(total_leaves / 8)`;
    - `merkle_root` is 32 bytes;
    - `0 < total_leaves ≤ 4096`;
    - `vesting_start < vesting_end`;
    - `reward_token` is not ADA;
  - carries **no reference script**.
- The validity range's upper bound is **`Finite`** and **strictly less than**
  `claim_deadline`.
- There is an output to `platform` with at least
  `ceil(total × fee_bps / 10000)` of `reward_token`. The fee is paid **on top
  of** the deposited `total`.

> **What `total` means.** On-chain code cannot check that the CSV amounts add
> up to the deposit. So `total` is, by definition, what is actually locked in
> the campaign output. The off-chain tool checks that the CSV sum equals
> `total` before building the transaction.

#### `mint` — `Burn`

- Exactly `-1` of this policy is burned, and nothing else is minted or burned
  under it.

#### `spend` — `Claim { index, beneficiary, amount, proof }`

- **Exactly one input** of the transaction comes from the `campaign` address.
  This prevents double satisfaction between claims.
- `0 ≤ index < total_leaves`, and bit `index` of `claimed` is `0`.
  - `index ≥ 0`: a negative index has no bitmap position and no fixed-width
    encoding in the leaf.
  - `index < total_leaves`: the last-node duplication rule creates alias
    positions `≥ N` that reach the same root through the duplicated sibling
    (with N = 5, position 5 has leaf 4 as its sibling). Each alias has its own
    bitmap bit. The leaf hash already commits to `index`, so an alias would
    need a different leaf hash; the bound closes the alias at the rule level
    too (defence in depth).
- `amount > 0`. A zero amount would only create a vesting UTxO holding a
  zero-value `VestedAsset`, which is garbage.
- The proof has exactly `ceil(log2(total_leaves))` siblings, the depth of the
  tree (see [Merkle tree format](#merkle-tree-format)).
- The Merkle proof of `leaf(index, beneficiary, amount)` reaches
  `merkle_root`.
- The validity range's upper bound is **`Finite`** and `≤ claim_deadline`.
- There is exactly **one continuation output** at the exact same **full**
  address as the spent campaign input (payment **and** stake credential,
  `output.address == own input address`), so the submitter cannot move the
  campaign to an address with their own stake key. That output:
  - holds **exactly** the input's native tokens minus `amount` of
    `reward_token`: the same NFT, and no token added or removed other than
    that subtraction;
  - holds the same ADA as the input or more;
  - carries an **inline** datum identical to the input datum except that bit
    `index` of `claimed` becomes `1`;
  - carries **no reference script**.
- There is an output to the **vesting address**, and that output:
  - has payment credential `Script(vesting_hash)` and **no stake credential**,
    so no one can attach their own stake key and collect the staking rewards of
    the locked ADA;
  - holds **only** ADA and exactly `amount` of `reward_token`: no other
    native token;
  - carries **no reference script**;
  - carries an **inline** `VestingDatum` (mandatory: the vesting validator's
    own claim does `expect InlineDatum(_) = own_input.datum` in
    `vesting/linear.ak`, so any other datum form makes the UTxO unclaimable;
    the library's `claimParts` reads the inline datum) that is exactly:
    - `beneficiary = VerificationKey(beneficiary)`;
    - `vesting = [(reward_token, amount)]`;
    - `start_time = vesting_start`;
    - `end_time = vesting_end`;
    - `locker = VerificationKey(beneficiary)`;
    - `recovery_time = vesting_end + 30 days` (30 × 86 400 000 ms) exactly.
  - Hence the schedule is well formed:
    `start_time < end_time < recovery_time`. `start_time < end_time` holds
    because `Create` enforces `vesting_start < vesting_end`, and
    `end_time < recovery_time` because `recovery_time` is `end_time` plus 30
    days. A malformed schedule would make the vesting UTxO impossible to
    claim or cancel, locking the funds forever.
- **No beneficiary signature is required.** Anyone may submit the claim, but
  the tokens can only end up in the vesting UTxO of the leaf's beneficiary.
- The vesting output's minimum ADA is paid by the submitter.

#### `spend` — `Close`

- The transaction is signed by `owner`.
- The validity range's lower bound is **`Finite`** and **strictly greater
  than** `claim_deadline`.
- The NFT is burned (`-1` under this policy, via `Burn`).
- The unclaimed reward tokens are recovered by the owner and may go to any
  output the owner chooses.

### Merkle tree format

The format must be byte-for-byte identical in Aiken and TypeScript.

- **Hash function:** `blake2b_256` (decided).
- **Leaf:** `blake2b_256(0x00 ++ int_be(index, 4) ++ beneficiary ++ int_be(amount, 16))`,
  where `beneficiary` is the 28-byte payment key hash and `int_be(x, n)` is `x`
  as an unsigned big-endian integer of exactly `n` bytes.
- **Node:** `blake2b_256(0x01 ++ left ++ right)`.
- The `0x00` / `0x01` prefixes separate leaf hashes from node hashes, which
  prevents second-preimage attacks.
- **Positional order:** bit `k` of `index` says whether, at level `k`, the
  current node is on the left (`0`) or on the right (`1`). The proof is just the
  list of siblings, from the leaf level up, with no direction flags.
- If a level has an odd number of nodes, the last one is duplicated.
- **Depth:** because each level halves the node count rounding up (thanks to
  the duplication rule), a tree of `total_leaves` leaves has
  `ceil(log2(total_leaves))` levels above the leaves, and every proof has
  exactly that many siblings. With `total_leaves = 1` the proof is empty and
  the root is the leaf hash; with `total_leaves = 4096` it has 12 siblings.
- Fixed-length big-endian integers are used instead of CBOR because they are
  trivial to reproduce in TypeScript with `@noble/hashes/blake2b`
  (`dkLen: 32`).

### Beneficiary

The CSV holds bech32 addresses. The off-chain tool extracts the **payment
credential** and **rejects script addresses**. The leaf commits to that 28-byte
key hash. In the library's `VestingDatum`, `beneficiary` and `locker` are of
type `Credential` (a key or a script); `Claim` builds
`VerificationKey(beneficiary)` from the leaf's key hash for both fields.

- A CSV may not contain two addresses with the same payment key hash (for
  example the same key with different stake parts): the leaf and the vesting
  beneficiary depend only on the key hash. Proofs are looked up by the
  payment key hash of the user's address.

### Vesting (contracts-library)

The linear vesting validator comes from the contracts-library; it is not part
of this project's blueprint. The campaign validator only checks the output that
creates a vesting UTxO. Withdrawing released tokens (`Vesting claim`) and
cancelling after `recovery_time` are governed entirely by the library's
validator and built with its MeshJS builders (`lockParts`, `claimParts`,
`cancelParts`).

What the library enforces (from `vesting/linear.ak` and `types.ak`,
contracts-library v0.2.0):

- **Claim** (by the beneficiary) requires the vesting UTxO's datum to be
  inline (`expect InlineDatum(_) = own_input.datum`), and any continuation to go to the same **full** address (payment
  and stake credential). Because `Claim` creates vesting UTxOs with no stake
  credential, the continuations also carry none, which keeps T15 consistent.
- **Cancel** requires:
  - authorisation by the `locker`: its signature if it is a key, or its script
    being invoked if it is a script;
  - `end_time < recovery_time`, strictly;
  - the whole validity range to be after `recovery_time`.

  The locker then takes everything that remains and sends it anywhere.
  Since `recovery_time` must be after `end_time`, everything is already
  released when `Cancel` becomes possible: `Cancel` can only sweep vested
  tokens the beneficiary did not withdraw in time, never unreleased ones.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Vesting `locker` and `recovery_time` | **Final:** `locker = VerificationKey(beneficiary)`, `recovery_time = vesting_end + 30 days`. With the beneficiary as locker, `Cancel` adds nothing (they can already withdraw everything after `end_time`), so there is no risk. **Rejected (possible future option):** `locker = owner`. It is **not** a clawback: `Cancel` only opens after `recovery_time > end_time`, when everything is vested, so the owner could only sweep vested tokens left unclaimed (e.g. lost keys), and the beneficiary would lose them by not withdrawing before `recovery_time`. |
| 2 | Does `Claim` require the beneficiary's signature? | **No.** Simpler, and lets a third party claim on behalf of others; funds can only go to the beneficiary's vesting. |
| 3 | Merkle hash | **`blake2b_256`**. |
| 4 | Frontend | Vite + React + MeshJS wallet connector (not part of the on-chain protocol). |
| 5 | Shared contract between on-chain and off-chain | The blueprint plus the shared [golden vectors](#golden-vectors). |
| 6 | Bitmap layout | **MSB first:** bit `i` in byte `i / 8`, mask `0x80 >> (i % 8)`, matching stdlib v4.0.0 `bytearray.test_bit`. |
| 7 | NFT name | `blake2b_256(seed.transaction_id ++ from_int_big_endian(seed.output_index, 2))`. |

## Transactions

| Transaction | Signed by | What it does |
|---|---|---|
| **Create** | Creator | Spends the seed, mints the NFT, locks `total` at the campaign address, pays the fee to `platform`. |
| **Claim** | Anyone (usually the claimant) | Verifies the Merkle proof, sets the bit, takes `amount` out of the campaign and locks it in the beneficiary's vesting. |
| **Vesting claim** | Beneficiary | Library builder `claimParts`: withdraws what has been released so far. |
| **Close** | Owner | After the deadline, burns the NFT and recovers what was not claimed. |

### Create

| | |
|---|---|
| Inputs  | The creator's `seed` UTxO, plus funding UTxOs. |
| Mint    | `+1` campaign NFT under `campaign`, redeemer `Create { seed }`. |
| Outputs | Campaign UTxO: NFT + `total` reward token + ADA, inline `CampaignDatum`, no reference script, no other tokens. Fee output to `platform`: `≥ ceil(total × fee_bps / 10000)` reward token. Change. |
| Validity | Upper bound finite and `< claim_deadline`. |

### Claim

| | |
|---|---|
| Inputs  | The campaign UTxO (the only campaign input), redeemer `Claim`; submitter's UTxOs for fees and min ADA. |
| Mint    | None. |
| Outputs | Continuation at the same full address (payment and stake credential): same value minus `amount` reward token (ADA may grow), updated inline datum, no reference script. Vesting UTxO at `Script(vesting_hash)` without stake credential: only ADA and `amount` (`> 0`) reward token, no reference script, inline `VestingDatum` with `start_time < end_time < recovery_time` and `locker = VerificationKey(beneficiary)`. Change. |
| Validity | Upper bound finite and `≤ claim_deadline`. |

### Vesting claim

| | |
|---|---|
| Inputs  | The beneficiary's vesting UTxO, spent under the library's rules. |
| Outputs | Released tokens to the beneficiary; remaining value back to the vesting script, as the library requires. |

### Close

| | |
|---|---|
| Inputs  | The campaign UTxO, redeemer `Close`. |
| Mint    | `-1` campaign NFT, redeemer `Burn`. |
| Outputs | Unclaimed reward tokens and ADA to wherever the owner chooses. |
| Signers | `owner`. |
| Validity | Lower bound finite and `> claim_deadline`. |

### Proof distribution

The full tree and every proof are published as a JSON file alongside the
campaign. For the demo, the frontend serves it and each user looks up their
proof by address.

Anyone can send UTxOs without the NFT to the campaign address. They steal
nothing, but off-chain code and the frontend must only consider the UTxO that
holds the campaign NFT.

## Threats and tests

Each row is at least one Aiken test that **must fail**.

| # | Attack | Defence |
|---|---|---|
| T1  | Create without paying the fee, or underpaying | `Create` requires an output to `platform` with at least `ceil(total × fee_bps / 10000)` |
| T2  | Create two campaigns paying a single fee (double satisfaction) | Exactly 1 token minted under the policy per transaction |
| T3  | Invalid initial datum (dirty bitmap, reversed dates, past deadline, ADA as reward token) | Datum validation in `Create` |
| T4  | Forged Merkle proof, or a proof of the wrong length | Proof has exactly `ceil(log2(total_leaves))` siblings and is checked against `merkle_root` |
| T5  | Claiming the same leaf twice: the same index again, an alias index created by last-node duplication (index 5 with N = 5, alias of leaf 4), or a negative index | Bit of `claimed` already `1`; `0 ≤ index < total_leaves`; leaf hash commits to `index` |
| T6  | Claiming more than allocated, or a zero amount | `amount` is part of the leaf, `amount > 0`, and the campaign decreases by exactly `amount` |
| T7  | Tokens not sent to vesting, or vesting in someone else's name | Output to `vesting_hash` with an exact `VestingDatum` |
| T8  | Two claims sharing one vesting output (double satisfaction) | Exactly one campaign input per transaction |
| T9  | Claim after the deadline | Upper bound `≤ claim_deadline` |
| T10 | Close before the deadline or without the owner's signature | Signature and lower bound `> claim_deadline` |
| T11 | Stealing the NFT, changing `merkle_root` or another datum field | Continuation with the same NFT and an identical datum except one bit |
| T12 | Campaign stuck because the datum grows without bound | Fixed-size bitmap and `total_leaves ≤ 4096` |
| T13 | Inflating outputs with foreign tokens or a reference script: on the campaign continuation of a Claim, on the vesting output of a Claim, or on the campaign output of a Create | Continuation value must equal input value minus `amount` of `reward_token` (ADA may grow); vesting output holds only ADA and exactly `amount` of `reward_token`; `Create` output holds only the NFT and `reward_token` besides ADA; none of them may carry a reference script |
| T14 | Create, Claim or Close with an open (infinite) validity bound | `Create` and `Claim` require a `Finite` upper bound; `Close` requires a `Finite` lower bound |
| T15 | Claim that sends the vesting output, or the campaign continuation, to an address with the submitter's stake credential, to collect staking rewards on the locked ADA | Vesting output address must have no stake credential; campaign continuation must have the exact same full address as the input (payment and stake credential). The vesting validator does the same full-address comparison (`output.address == address`) for its own continuations |
| T16 | Claim that creates a vesting UTxO with a malformed schedule or wrong locker (`recovery_time ≤ end_time`, `start_time ≥ end_time`, a locker other than the beneficiary), locking the funds forever or handing them to someone else | Exact `VestingDatum` check: `start_time = vesting_start`, `end_time = vesting_end`, `recovery_time = vesting_end + 30 days`, `locker = VerificationKey(beneficiary)` |

Also required:
- **Budget test:** `Claim` with the deepest proof (N = 4096, 12 levels) and
  the bitmap update at the last index must fit the execution budget.
- **Devnet end-to-end test:** Create, Claim, Vesting claim and Close against
  the local devnet.
- **Golden vectors** (see below), each checked by a test on both sides.

### Golden vectors

Shared between Aiken and TypeScript and compared byte for byte; they are the
contact point between on-chain and off-chain code besides the blueprint.
The values live in a single file, [`test-vectors.json`](test-vectors.json).
The Merkle tree, bitmap, NFT name and `VestingDatum` sections were generated
by an independent reference implementation; the `campaign` section is the
Aiken serialisation of the on-chain types. TypeScript tests read the file
directly; Aiken tests embed the same values as constants.

1. **Merkle tree:** leaf hashes, node hashes, root and proofs for:
   - a sample list;
   - `total_leaves = 1`: depth `ceil(log2(1)) = 0`, so the proof is empty and
     the root is the leaf hash itself;
   - `total_leaves = 5` (odd N): exercises the duplication of the last node at
     each odd level (5 → 3 → 2 → 1), with proofs of `ceil(log2(5)) = 3`
     siblings;
   - a leaf with the 16-byte maximum amount `2^128 - 1`, and the T5 alias
     leaf: index 5 with `total_leaves = 5`, the alias of leaf 4, whose hash
     differs because the leaf commits to its index.
2. **Bitmap:** setting and testing indices `i = 0, 7, 8, 4095` in a 512-byte
   bitmap (masks `0x80` and `0x01` of byte 0, `0x80` of byte 1, `0x01` of
   byte 511), plus the stdlib `test_bit(#"8b765f", i)` example.
3. **NFT name:** the asset name derived from a sample seed
   (`transaction_id`, `output_index`), including the 2-byte maximum
   `output_index = 65535`.
4. **`VestingDatum`:** a sample datum serialised in Aiken and in MeshJS,
   compared as CBOR.
5. **Campaign datum and redeemers** (`campaign`): CBOR of a sample
   `CampaignDatum`, of `MintAction` (`Create`, `Burn`) and of `SpendAction`
   (`Claim`, `Claim` with an empty proof, `Close`). Generated by Aiken
   (`cbor.serialise` on the on-chain types) and checked against the
   off-chain encoders. Encoding facts: the `reward_token` tuple is a Data
   list `[policy, name]`; `OutputReference` is `Constr 0 [transaction_id,
   output_index]`; constructor order is `Create = 0`, `Burn = 1` and
   `Claim = 0`, `Close = 1`.

## Invariants

1. **Uniqueness.** At most one NFT exists per campaign: minting requires
   spending the seed, and its name is derived from the seed.
2. **Fee paid.** No campaign exists without a fee output of at least
   `ceil(total × fee_bps / 10000)` reward tokens to `platform` in its creation
   transaction, and one fee output cannot back two campaigns.
3. **Funds move only by Claim or Close.** Reward tokens leave the campaign UTxO
   only through a `Claim` (exactly `amount` to the leaf's beneficiary vesting)
   or a `Close` by the owner after `claim_deadline`.
4. **Each leaf is paid at most once.** A claim flips exactly one bit from `0`
   to `1`; bits never return to `0`; a set bit blocks the index forever.
5. **Immutable terms.** `owner`, `reward_token`, `merkle_root`,
   `total_leaves`, `vesting_start`, `vesting_end` and `claim_deadline` never
   change after `Create`. The NFT stays at the same full campaign address
   (payment and stake credential) until `Close` burns it.
6. **Bounded state.** The campaign UTxO's datum and value never grow: the
   bitmap has a fixed size, and no foreign token or reference script can be
   added. Only its ADA may increase.
7. **Vesting only.** Claimed tokens are always locked in a linear vesting
   UTxO with the campaign's schedule, in the leaf's beneficiary's name, at the
   vesting script address without a stake credential. They never go directly
   to a wallet.
8. **Bounded time.** Every `Create`, `Claim` and `Close` has a finite bound on
   the relevant side of its validity range, so time checks against
   `claim_deadline` are always meaningful.
9. **No permanent lock.** Every vesting UTxO created by a claim has a
   well-formed schedule (`start_time < end_time < recovery_time`), an inline
   datum, a non-zero amount and no foreign tokens, so the beneficiary can
   always withdraw it; no claim can create funds that are impossible to claim
   or cancel.

## Limitations and roadmap

- **One claim per block.** A campaign is a single UTxO, so at most one claim
  per block (about 20 seconds): ~180 claims per hour, so 4096 users are
  covered in ~23 hours. That assumes perfect ordering. In practice, concurrent
  claimants contend for the same UTxO and all but one transaction fails; the
  **frontend must offer a "retry"**.
- **Roadmap, in order:**
  1. **Batch claim.** A relayer spends the campaign input once, creates one
     vesting output per user and marks N bits. It keeps the "one campaign input
     per transaction" rule, but needs a new redeemer, and it must map **each
     leaf to a distinct vesting output** (e.g. by output index) so one output
     cannot satisfy two leaves (double satisfaction).
  2. **Sharding.** A campaign is split into K UTxOs, each holding a subtree
     with its own root and bitmap.
- **Cap of 4096 beneficiaries** per campaign.
- **Per-epoch steps** instead of linear vesting.
- **Pause** of a campaign via the contracts-library Settings.
- **Configurable fee** per campaign, or paid in ADA.

## Open items

| Item | Status |
|---|---|
| **Budget test:** `Claim` at N = 4096 (12 siblings, write at index 4095) must fit the execution budget; it confirms the `total_leaves ≤ 4096` cap. | Open |
| **`cancelParts` bug:** reported to accept `validFrom == recoveryTime`, while the chain requires it to be strictly greater. | Reported in the draft; not yet verified |
| **Library status:** the contracts-library is v0.x and not audited; versions must stay pinned and the README must say so. | Known |

Resolved:

- **Vesting script hash:**
  `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1`, from the
  library's `plutus.json`, identical in v0.1.0 and v0.2.0. It will be
  cross-checked against the script shipped in the npm package when the
  golden vectors are built.

- **11a, versions:** `contracts-library-aiken` v0.2.0 and
  `@contracts-library/meshjs` 0.2.0, pinned (commit 271ef39). `just build`
  and `just test` pass (7 Aiken checks, 10 MeshJS tests including the devnet
  test). The vesting script hash is unchanged between v0.1.0 and v0.2.0 (the
  on-chain diff is documentation only), the `VestingDatum` format is
  unchanged, only the npm API (`lockParts` etc.) changed and it is the one
  already in use, and our blueprint is identical. The `VestingDatum` golden
  vector is final.
- **11b, `Cancel` semantics:** locker authorisation (key signature or
  script), `end_time < recovery_time` strictly, and the whole transaction
  after `recovery_time`; the locker takes everything left. Not a clawback
  (see [Vesting](#vesting-contracts-library)). Decision 1 is final.
- **Beneficiary type:** `beneficiary` and `locker` are `Credential`; a
  28-byte key hash fits as `VerificationKey(pkh)`.
- **Bit operations:** stdlib v4.0.0 `bytearray.test_bit` reads MSB first;
  writes use slice + new byte + concat. The pinned stdlib is enough; no
  version bump needed (see [Bitmap layout](#datum)).
- **Inline vesting datum:** required by the vesting validator
  (`expect InlineDatum(_) = own_input.datum`) and read by `claimParts`.
- **Vesting output exact value:** only ADA and `amount` of `reward_token`, no
  reference script (T13).
- **Proof length:** exactly `ceil(log2(total_leaves))` siblings (T4).
- **`amount > 0`** (T6).
- **NFT name encoding:** `from_int_big_endian(seed.output_index, 2)`
  (Decision 7).

## Implementation

- Validator: `on-chain/` (Aiken), `campaign` with `mint` and `spend`
  handlers.
- Merkle tree, proofs and transaction builders: `off-chain/` (MeshJS). The
  pure core lives in `off-chain/src/core/`: `encoding.ts` (byte encodings),
  `csv.ts` (CSV parsing and validation) and `merkle.ts` (tree, proofs and
  campaign JSON). The public API is re-exported from `off-chain/src/index.ts`.
- Compiled validator: `blueprint/plutus.json` (CIP-57 blueprint).
- Vesting validator and builders: contracts-library (not in the blueprint).
