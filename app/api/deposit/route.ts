import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";

import { getCurrentWallet } from "@/lib/currentUser";
import {
  DEVNET_USDC_MINT,
  USDC_DECIMALS,
} from "@/lib/solanaConfig";

export async function GET() {
  const wallet = await getCurrentWallet();

  if (!wallet) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.SOLANA_NETWORK?.toLowerCase() !== "devnet") {
    return Response.json(
      { error: "The wallet deposit flow is currently available on Devnet only." },
      { status: 503 },
    );
  }

  if (!wallet.depositAddress) {
    return Response.json(
      { error: "Deposit wallet is not configured." },
      { status: 400 },
    );
  }

  const depositOwner = new PublicKey(wallet.depositAddress);
  const tokenAccount = getAssociatedTokenAddressSync(
    DEVNET_USDC_MINT,
    depositOwner,
  );

  return Response.json({
    walletId: wallet.id,
    network: "devnet",
    address: wallet.depositAddress,
    depositOwner: wallet.depositAddress,
    tokenAccount: tokenAccount.toBase58(),
    tokenMint: DEVNET_USDC_MINT.toBase58(),
    decimals: USDC_DECIMALS,
    supportedTokens: ["USDC"],
  });
}
