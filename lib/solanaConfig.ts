import { Connection, PublicKey } from "@solana/web3.js";

export const DEVNET_USDC_MINT = new PublicKey(
  "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
);

export const USDC_DECIMALS = 6;

export function getDevnetConnection() {
  if (process.env.SOLANA_NETWORK?.toLowerCase() !== "devnet") {
    throw new Error("Solana Devnet is not enabled for this deployment.");
  }

  const rpcUrl = process.env.SOLANA_RPC_URL;
  if (!rpcUrl) {
    throw new Error("Solana RPC is not configured.");
  }

  let hostname: string;
  try {
    hostname = new URL(rpcUrl).hostname.toLowerCase();
  } catch {
    throw new Error("Solana RPC URL is invalid.");
  }

  const isKnownDevnetHost =
    hostname.includes("devnet") ||
    hostname === "localhost" ||
    hostname === "127.0.0.1";

  if (!isKnownDevnetHost || hostname.includes("mainnet")) {
    throw new Error("This deposit flow accepts Devnet RPC endpoints only.");
  }

  return new Connection(rpcUrl, "confirmed");
}
