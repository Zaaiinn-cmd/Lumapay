"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Connection,
  PublicKey,
  Transaction,
  clusterApiUrl,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { CheckCircle2, Link2, LoaderCircle, Unlink, Wallet } from "lucide-react";

const DEVNET_USDC_MINT = new PublicKey(
  "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
);
const USDC_DECIMALS = 6;

type PublicKeyLike = {
  toString(): string;
};

type PhantomProvider = {
  isPhantom?: boolean;
  publicKey?: PublicKeyLike | null;
  connect(): Promise<{ publicKey?: PublicKeyLike }>;
  disconnect(): Promise<void>;
  sendTransaction(
    transaction: Transaction,
    connection: Connection,
    options?: { preflightCommitment?: "processed" | "confirmed" | "finalized" },
  ): Promise<string>;
  on?(event: "accountChanged" | "disconnect", handler: (value?: unknown) => void): void;
  removeListener?(event: "accountChanged" | "disconnect", handler: (value?: unknown) => void): void;
};

declare global {
  interface Window {
    phantom?: { solana?: PhantomProvider };
    solana?: PhantomProvider;
  }
}

function getPhantom(): PhantomProvider | undefined {
  if (typeof window === "undefined") return undefined;
  const provider = window.phantom?.solana ?? window.solana;
  return provider?.isPhantom ? provider : undefined;
}

function shortAddress(address: string) {
  return address.length > 14
    ? `${address.slice(0, 6)}...${address.slice(-6)}`
    : address;
}

function parseUsdcAmount(value: string): bigint | null {
  const normalized = value.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(normalized)) return null;

  const [whole, fraction = ""] = normalized.split(".");
  const raw = BigInt(whole) * 10n ** BigInt(USDC_DECIMALS)
    + BigInt(fraction.padEnd(USDC_DECIMALS, "0"));

  return raw > 0n ? raw : null;
}

type DepositConfig = {
  network: string;
  depositOwner: string;
  tokenAccount: string;
  tokenMint: string;
  decimals: number;
};

export default function SolanaWalletConnect() {
  const router = useRouter();
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [depositing, setDepositing] = useState(false);
  const [amount, setAmount] = useState("10");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const provider = getPhantom();
    if (!provider) return;

    const handleAccountChanged = (value?: unknown) => {
      if (value && typeof value === "object" && "toString" in value) {
        setAddress(String(value));
      } else {
        setAddress(null);
      }
      setMessage(null);
      setError(null);
    };
    const handleDisconnect = () => {
      setAddress(null);
      setMessage(null);
      setError(null);
    };

    provider.on?.("accountChanged", handleAccountChanged);
    provider.on?.("disconnect", handleDisconnect);

    return () => {
      provider.removeListener?.("accountChanged", handleAccountChanged);
      provider.removeListener?.("disconnect", handleDisconnect);
    };
  }, []);

  async function connect() {
    setMessage(null);
    setError(null);
    const provider = getPhantom();

    if (!provider) {
      setError("Phantom was not detected. Install Phantom and open LumaPay in its in-app browser.");
      return;
    }

    try {
      setConnecting(true);
      const result = await provider.connect();
      const key = result.publicKey?.toString() ?? provider.publicKey?.toString();

      if (!key) {
        setError("Wallet connected, but no public address was returned.");
        return;
      }

      setAddress(key);
      setMessage("Wallet connected. Make sure Phantom is set to Devnet before sending test USDC.");
    } catch {
      setError("Wallet connection was cancelled or failed. Please try again.");
    } finally {
      setConnecting(false);
    }
  }

  async function disconnect() {
    const provider = getPhantom();
    try {
      await provider?.disconnect();
    } finally {
      setAddress(null);
      setMessage(null);
      setError(null);
    }
  }

  async function sendUsdcDeposit() {
    setError(null);
    setMessage(null);

    const provider = getPhantom();
    if (!provider || !address) {
      setError("Connect Phantom first.");
      return;
    }

    const rawAmount = parseUsdcAmount(amount);
    if (rawAmount === null) {
      setError("Enter a valid USDC amount with up to 6 decimal places.");
      return;
    }

    try {
      setDepositing(true);
      setMessage("Preparing your Devnet USDC transaction...");

      const configResponse = await fetch("/api/deposit", { cache: "no-store" });
      const configBody = await configResponse.json().catch(() => null);

      if (!configResponse.ok) {
        throw new Error(configBody?.error ?? "Unable to load deposit configuration.");
      }

      const config = configBody as DepositConfig;
      if (
        config.network !== "devnet" ||
        config.tokenMint !== DEVNET_USDC_MINT.toBase58() ||
        config.decimals !== USDC_DECIMALS
      ) {
        throw new Error("LumaPay's Devnet USDC configuration does not match. No transaction was sent.");
      }

      const connection = new Connection(clusterApiUrl("devnet"), "confirmed");
      const sender = new PublicKey(address);
      const depositOwner = new PublicKey(config.depositOwner);
      const destinationTokenAccount = new PublicKey(config.tokenAccount);
      const senderTokenAccount = getAssociatedTokenAddressSync(
        DEVNET_USDC_MINT,
        sender,
      );

      const senderAccountInfo = await connection.getAccountInfo(senderTokenAccount);
      if (!senderAccountInfo) {
        throw new Error("Your wallet has no Devnet USDC token account. Get test USDC first.");
      }

      const transaction = new Transaction();
      const destinationAccountInfo = await connection.getAccountInfo(
        destinationTokenAccount,
      );

      if (!destinationAccountInfo) {
        transaction.add(
          createAssociatedTokenAccountInstruction(
            sender,
            destinationTokenAccount,
            depositOwner,
            DEVNET_USDC_MINT,
          ),
        );
      }

      transaction.add(
        createTransferCheckedInstruction(
          senderTokenAccount,
          DEVNET_USDC_MINT,
          destinationTokenAccount,
          sender,
          rawAmount,
          USDC_DECIMALS,
        ),
      );

      const latestBlockhash = await connection.getLatestBlockhash("confirmed");
      transaction.feePayer = sender;
      transaction.recentBlockhash = latestBlockhash.blockhash;

      setMessage("Approve the USDC transfer in Phantom...");
      const signature = await provider.sendTransaction(
        transaction,
        connection,
        { preflightCommitment: "confirmed" },
      );

      setMessage("Transaction sent. Waiting for Devnet confirmation...");
      const confirmation = await connection.confirmTransaction(
        {
          signature,
          blockhash: latestBlockhash.blockhash,
          lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
        },
        "confirmed",
      );

      if (confirmation.value.err) {
        throw new Error("The transaction failed on Solana Devnet. Your balance was not credited.");
      }

      setMessage("Confirmed on-chain. LumaPay is verifying the deposit...");
      const verifyResponse = await fetch("/api/deposit/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signature }),
      });
      const verifyBody = await verifyResponse.json().catch(() => null);

      if (verifyResponse.status === 202) {
        setMessage(`Transaction confirmed. Deposit verification is still pending. Signature: ${signature}`);
        return;
      }

      if (!verifyResponse.ok) {
        setMessage(`Transaction confirmed, but LumaPay could not credit it yet. Keep this signature for support: ${signature}`);
        setError(verifyBody?.error ?? "Deposit verification failed.");
        return;
      }

      setMessage(
        verifyBody?.status === "already_processed"
          ? `This deposit was already credited. Signature: ${signature}`
          : `Deposit verified: ${verifyBody?.amount ?? amount} USDC. Signature: ${signature}`,
      );
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Deposit could not be completed. Check your wallet and try again.",
      );
    } finally {
      setDepositing(false);
    }
  }

  return (
    <section className="mt-8 rounded-3xl border border-violet-400/20 bg-violet-400/[0.06] p-6 backdrop-blur-xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-violet-400/10 p-3 text-violet-300">
            <Wallet size={20} />
          </div>
          <div>
            <h2 className="font-semibold">Connect your Solana wallet</h2>
            <p className="mt-1 text-sm text-gray-400">
              Connect Phantom to deposit USDC on Devnet.
            </p>
          </div>
        </div>

        {address ? (
          <button
            type="button"
            onClick={disconnect}
            disabled={depositing}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-sm font-medium transition hover:bg-white/10 disabled:opacity-50"
          >
            <Unlink size={16} />
            Disconnect
          </button>
        ) : (
          <button
            type="button"
            onClick={connect}
            disabled={connecting}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-violet-400 px-5 py-2 text-sm font-semibold text-black transition hover:bg-violet-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Link2 size={16} />
            {connecting ? "Connecting..." : "Connect Phantom"}
          </button>
        )}
      </div>

      {address && (
        <div className="mt-5 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 size={18} className="shrink-0 text-emerald-400" />
            <div className="min-w-0">
              <p className="text-xs text-gray-400">Connected wallet</p>
              <p className="break-all font-mono text-sm text-gray-200" title={address}>
                {shortAddress(address)}
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="block">
              <span className="mb-2 block text-sm text-gray-300">USDC amount</span>
              <input
                type="number"
                min="0.000001"
                step="0.000001"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                disabled={depositing}
                className="min-h-12 w-full rounded-xl border border-white/10 bg-black/30 px-4 text-white outline-none transition focus:border-violet-300/50 disabled:opacity-50"
                placeholder="10.00"
              />
            </label>
            <button
              type="button"
              onClick={sendUsdcDeposit}
              disabled={depositing}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-5 font-semibold text-black transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {depositing && <LoaderCircle size={16} className="animate-spin" />}
              {depositing ? "Processing..." : "Deposit USDC"}
            </button>
          </div>
          <p className="mt-3 text-xs leading-5 text-gray-500">
            Phantom must be set to Devnet and funded with test USDC. You will review and approve the transfer in Phantom. This test flow does not support real funds.
          </p>
        </div>
      )}

      {message && (
        <p role="status" className="mt-4 break-words rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] p-3 text-sm text-emerald-200">
          {message}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 break-words rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3 text-sm text-amber-200">
          {error}
        </p>
      )}

      <p className="mt-4 text-xs leading-5 text-gray-500">
        Connecting shares your public wallet address only. Funds move only after you approve the transaction in Phantom.
      </p>
    </section>
  );
}
