# Off-chain (MeshJS)

Transaction builders and a small CLI for epoch-drops. Run `just -f off-chain/Justfile --list` for every command.

## Test reward token (preprod only)

Creating a campaign needs a reward token. To get one on preprod, mint a test token to your own wallet:

```bash
just -f off-chain/Justfile mint-test-token                              # 1,000,000,000 EPOCHTEST
just -f off-chain/Justfile mint-test-token --name FOO --amount 1000000  # custom name and amount
```

- It needs `MNEMONIC` (a preprod wallet holding tADA from the [testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet)), `DEMETER_API_KEY` and `CARDANO_NETWORK=preprod`, read the same way as the other commands (see `.env.example`).
- The policy is a native script `sig(<your payment key hash>)`, so only your wallet can mint more under it.
- It prints the policy id, the asset unit (policy id + hex asset name) and the transaction hash. Use the policy id and asset name as the reward token in Create.
- It refuses to run when `CARDANO_NETWORK=mainnet`.
