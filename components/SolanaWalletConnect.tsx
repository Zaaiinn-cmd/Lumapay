"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Link2, Unlink, Wallet } from "lucide-react";

type PublicKeyLike = {
  toString(): string;
};

type PhantomProvider = {
  isPhantom?: boolean;
  publicKey?: PublicKeyLike | null;
  connect(options?: { onlyIfTrusted?: boolean }): Promise<{ publicKey?: PublicKeyLike }>;
  disconnect(): Promise<void>;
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

export default function SolanaWalletConnect() {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const provider = getPhantom();
    if (!provider) return;

    const handleAccountChanged = (value?: unknown) => {
      if (value && typeof value === "object" && "toString" in value) {
        setAddress(String(value));
      } else {
        setAddress(null);
      }
    };
    const handleDisconnect = () => setAddress(null);

    provider.on?.("accountChanged", handleAccountChanged);
    provider.on?.("disconnect", handleDisconnect);

    return () => {
      provider.removeListener?.("accountChanged", handleAccountChanged);
      provider.removeListener?.("disconnect", handleDisconnect);
    };
  }, []);

  async function connect() {
    setMessage(null);
    const provider = getPhantom();

    if (!provider) {
      setMessage("Phantom was not detected. Open LumaPay in Phantom's in-app browser and try again.");
      return;
    }

    try {
      setConnecting(true);
      const result = await provider.connect();
      const key = result.publicKey?.toString() ?? provider.publicKey?.toString();

      if (!key) {
        setMessage("Wallet connected, but no public address was returned.");
        return;
      }

      setAddress(key);
    } catch {
      setMessage("Wallet connection was cancelled or failed. Please try again.");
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
              Connect Phantom to make wallet deposits easier.
            </p>
          </div>
        </div>

        {address ? (
          <button
            type="button"
            onClick={disconnect}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-sm font-medium transition hover:bg-white/10"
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
        <div className="mt-5 flex items-center gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4">
          <CheckCircle2 size={18} className="shrink-0 text-emerald-400" />
          <div className="min-w-0">
            <p className="text-xs text-gray-400">Connected wallet</p>
            <p className="break-all font-mono text-sm text-gray-200" title={address}>
              {shortAddress(address)}
            </p>
          </div>
        </div>
      )}

      {message && (
        <p role="status" className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3 text-sm text-amber-200">
          {message}
        </p>
      )}

      <p className="mt-4 text-xs leading-5 text-gray-500">
        Connecting only shares your public wallet address. It does not move funds or authorize a transaction. For mobile, open LumaPay inside Phantom&apos;s browser.
      </p>
    </section>
  );
}
