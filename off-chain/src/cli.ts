import { campaignCompiledCode } from "./blueprint.js";
import {
  createWalletFromEnv,
  fetchChainParams,
  loadEnv,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
} from "./node.js";
import { deploymentInfo } from "./tx/deploy.js";
import {
  buildTestTokenTx,
  TEST_TOKEN_DEFAULT_AMOUNT,
  TEST_TOKEN_DEFAULT_NAME,
} from "./tx/test-token.js";

// Runnable entry point for `just dev` / `npm start`, `mint-test-token` and
// `deploy-info`. It
// submits real transactions when the required environment variables are
// present, and degrades to guidance otherwise. The blueprint is bundled from
// ../blueprint/plutus.json before this runs (the npm "pre" hooks call
// scripts/bundle-blueprint.mjs).
//
//   npm start                                 # status: blueprint + env
//   npx tsx src/cli.ts mint-test-token [--name X] [--amount N]
//   npx tsx src/cli.ts deploy-info [--platform addr_test1…]

function printStatus(): void {
  const campaign = campaignCompiledCode();
  if (campaign === null) {
    console.log("No campaign validator bundled.");
    console.log(
      "Build the on-chain component first:  just -f ../on-chain/Justfile build",
    );
    return;
  }

  console.log("Bundled on-chain blueprint:");
  console.log(`  campaign (mint + spend): ${campaign.length} hex chars`);
  console.log("");

  const env = loadEnv();
  if (!env.ok) {
    console.log(
      "To submit transactions, set the following (see .env.example):",
    );
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  console.log("Environment ready.");
}

const MINT_TEST_TOKEN_USAGE = "usage: mint-test-token [--name X] [--amount N]";

function parseMintTestTokenArgs(args: string[]): {
  name: string;
  amount: bigint;
} {
  let name = TEST_TOKEN_DEFAULT_NAME;
  let amount = TEST_TOKEN_DEFAULT_AMOUNT;
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (value === undefined) throw new Error(MINT_TEST_TOKEN_USAGE);
    if (flag === "--name") name = value;
    else if (flag === "--amount") {
      if (!/^[0-9]+$/.test(value)) throw new Error(MINT_TEST_TOKEN_USAGE);
      amount = BigInt(value);
    } else throw new Error(MINT_TEST_TOKEN_USAGE);
  }
  return { name, amount };
}

// A test reward token for Create on preprod (or a local devnet). It needs no
// blueprint, only the wallet and the provider.
async function mintTestToken(name: string, amount: bigint): Promise<void> {
  const loaded = loadEnv();
  if (!loaded.ok) {
    throw new Error(
      `Missing required configuration: ${loaded.missing.join(", ")}. ` +
        "See .env.example.",
    );
  }
  const env = loaded.env;
  if (env.network === "mainnet") {
    throw new Error("mint-test-token refuses to run on mainnet.");
  }
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) {
    console.log(`Funded ${address.slice(0, 20)}… from the devnet faucet.`);
  }

  const network = await resolveNetwork(env, provider);
  const result = await buildTestTokenTx({
    walletUtxos: await provider.fetchAddressUTxOs(address),
    ownerAddress: address,
    name,
    amount,
    network,
    ...(await fetchChainParams(provider, network)),
  });
  await result.built.sign({ signers: wallet });
  await result.built.submit({ submitter: provider });
  const { txHash } = result.built;
  await waitForTx(provider, txHash, address);

  console.log(`Minted ${result.amount} ${name} to ${address}.`);
  console.log(`  policy id: ${result.policyId}`);
  console.log(`  unit:      ${result.unit}`);
  console.log(`  tx:        ${txHash}`);
}

const DEPLOY_INFO_USAGE = "usage: deploy-info [--platform addr_test1…]";

// The preprod deployment identifiers for the platform address (--platform, or
// PLATFORM_ADDRESS from the environment). Offline: no provider or wallet.
function printDeployInfo(args: string[]): void {
  let platform: string | undefined;
  if (args.length === 2 && args[0] === "--platform") platform = args[1];
  else if (args.length !== 0) throw new Error(DEPLOY_INFO_USAGE);
  if (platform === undefined) {
    loadEnv();
    platform = process.env.PLATFORM_ADDRESS?.trim() || undefined;
  }
  if (platform === undefined) {
    throw new Error(
      `No platform address: pass --platform or set PLATFORM_ADDRESS. ${DEPLOY_INFO_USAGE}`,
    );
  }
  const info = deploymentInfo(platform);
  console.log(`Deployment (${info.network}):`);
  console.log(`  platform address:      ${info.platform}`);
  console.log(
    `  fee_bps:               ${info.feeBps} (${info.feeBps / 100}%)`,
  );
  console.log(`  campaign script hash:  ${info.campaignScriptHash}`);
  console.log(`  campaign policy id:    ${info.policyId} (= script hash)`);
  console.log(`  campaign address:      ${info.campaignAddress}`);
  console.log(`  vesting script hash:   ${info.vestingScriptHash}`);
  console.log(`  vesting address:       ${info.vestingAddress}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case undefined:
    case "status":
      printStatus();
      break;
    case "mint-test-token": {
      const { name, amount } = parseMintTestTokenArgs(args);
      await mintTestToken(name, amount);
      break;
    }
    case "deploy-info":
      printDeployInfo(args);
      break;
    default:
      throw new Error(
        `Unknown command "${command}". Use: status | mint-test-token | deploy-info`,
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
