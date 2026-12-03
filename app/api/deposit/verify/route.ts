import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Prisma } from "@prisma/client";

import { getCurrentWallet } from "@/lib/currentUser";
import { prisma } from "@/lib/prisma";
import {
  DEVNET_USDC_MINT,
  getDevnetConnection,
  USDC_DECIMALS,
} from "@/lib/solanaConfig";

export async function POST(request: Request) {
  const wallet = await getCurrentWallet();

  if (!wallet) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!wallet.depositAddress) {
    return Response.json(
      { error: "Deposit wallet is not configured." },
      { status: 400 },
    );
  }

  const body = await request.json().catch(() => null);
  const signature = body?.signature;

  if (
    typeof signature !== "string" ||
    signature.length < 80 ||
    signature.length > 100 ||
    !/^[1-9A-HJ-NP-Za-km-z]+$/.test(signature)
  ) {
    return Response.json(
      { error: "A valid Solana transaction signature is required." },
      { status: 400 },
    );
  }

  let connection;
  try {
    connection = getDevnetConnection();
  } catch {
    return Response.json(
      { error: "Devnet deposit verification is not configured." },
      { status: 503 },
    );
  }

  let depositOwner: PublicKey;
  try {
    depositOwner = new PublicKey(wallet.depositAddress);
  } catch {
    return Response.json(
      { error: "The deposit wallet address is invalid." },
      { status: 500 },
    );
  }

  const destinationTokenAccount = getAssociatedTokenAddressSync(
    DEVNET_USDC_MINT,
    depositOwner,
  );

  const statusResult = await connection.getSignatureStatuses(
    [signature],
    { searchTransactionHistory: true },
  );
  const status = statusResult.value[0];

  if (!status || status.confirmationStatus === "processed") {
    return Response.json(
      { status: "pending", message: "Transaction is waiting for confirmation." },
      { status: 202 },
    );
  }

  if (status.err) {
    return Response.json(
      { error: "The transaction failed on Solana Devnet." },
      { status: 400 },
    );
  }

  const parsed = await connection.getParsedTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });

  if (!parsed || !parsed.meta) {
    return Response.json(
      { status: "pending", message: "Transaction details are not available yet." },
      { status: 202 },
    );
  }

  if (parsed.meta.err) {
    return Response.json(
      { error: "The transaction failed on Solana Devnet." },
      { status: 400 },
    );
  }

  const destinationIndex = parsed.transaction.message.accountKeys.findIndex(
    (key) => key.pubkey.toBase58() === destinationTokenAccount.toBase58(),
  );

  if (destinationIndex < 0) {
    return Response.json(
      { error: "This transaction did not deposit USDC to your LumaPay wallet." },
      { status: 400 },
    );
  }

  const preAmount = parsed.meta.preTokenBalances
    ?.filter(
      (balance) =>
        balance.accountIndex === destinationIndex &&
        balance.mint === DEVNET_USDC_MINT.toBase58() &&
        balance.owner === wallet.depositAddress,
    )
    .reduce((sum, balance) => sum + BigInt(balance.uiTokenAmount.amount), 0n) ?? 0n;

  const postAmount = parsed.meta.postTokenBalances
    ?.filter(
      (balance) =>
        balance.accountIndex === destinationIndex &&
        balance.mint === DEVNET_USDC_MINT.toBase58() &&
        balance.owner === wallet.depositAddress,
    )
    .reduce((sum, balance) => sum + BigInt(balance.uiTokenAmount.amount), 0n) ?? 0n;

  const receivedRaw = postAmount - preAmount;

  if (receivedRaw <= 0n) {
    return Response.json(
      { error: "No positive USDC Devnet deposit was found for this wallet." },
      { status: 400 },
    );
  }

  const divisor = 10n ** BigInt(USDC_DECIMALS);
  const whole = receivedRaw / divisor;
  const fraction = (receivedRaw % divisor)
    .toString()
    .padStart(USDC_DECIMALS, "0");
  const amount = `${whole}.${fraction}`;

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.deposit.create({
        data: {
          walletId: wallet.id,
          token: "USDC",
          amount,
          signature,
          transferIndex: 0,
          status: "CONFIRMED",
          blockTime: parsed.blockTime
            ? new Date(parsed.blockTime * 1000)
            : null,
        },
      });

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: { increment: new Prisma.Decimal(amount) } },
      });

      await tx.transaction.create({
        data: {
          walletId: wallet.id,
          amount: new Prisma.Decimal(amount),
          description: "USDC Devnet deposit",
          type: "DEPOSIT",
        },
      });

      return updatedWallet.balance.toString();
    });

    return Response.json({
      status: "confirmed",
      amount,
      token: "USDC",
      network: "Solana Devnet",
      balance: result,
      signature,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const existing = await prisma.deposit.findFirst({
        where: { walletId: wallet.id, signature },
      });

      if (existing) {
        return Response.json({
          status: "already_processed",
          amount: existing.amount.toString(),
          token: existing.token,
          signature,
        });
      }

      return Response.json(
        { error: "This transaction signature has already been processed." },
        { status: 409 },
      );
    }

    return Response.json(
      { error: "Deposit verification could not be completed." },
      { status: 500 },
    );
  }
}
