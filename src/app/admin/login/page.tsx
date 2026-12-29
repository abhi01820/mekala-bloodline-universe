"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Crown, Loader2, Lock } from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";

export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Sign in failed.");
      }
      router.push("/admin");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F9DAE9] flex flex-col">
      <header className="bg-heritage-900 text-parchment-50 border-b-2 border-gold-500 px-5 py-3 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <Crown className="h-5 w-5 text-gold-400" />
          <span className="font-serif text-lg font-semibold">Our Family Tree</span>
        </Link>
        <Link
          href="/"
          className="text-xs font-semibold text-parchment-200 hover:text-white flex items-center gap-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Tree
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-parchment-300 bg-parchment-50 shadow-floating overflow-hidden">
          <div className="bg-heritage-900 text-parchment-50 px-6 py-6 text-center border-b border-gold-500/40">
            <div className="mx-auto h-12 w-12 rounded-full bg-gold-500/20 border border-gold-500/60 flex items-center justify-center text-gold-400 mb-3">
              <Lock className="h-6 w-6" />
            </div>
            <h1 className="font-serif text-2xl font-semibold">Admin Sign In</h1>
            <p className="text-xs text-parchment-200/75 mt-1">
              Review, approve, or reject pending family tree updates
            </p>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-crimson-600/30 bg-red-50 px-3.5 py-2.5 text-sm text-crimson-700">
                {error}
              </div>
            )}

            <div>
              <label className="heritage-label">Password</label>
              <input
                type="password"
                required
                autoFocus
                className="heritage-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter admin password"
                autoComplete="current-password"
              />
            </div>

            <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                "Sign In to Admin Dashboard"
              )}
            </button>
          </form>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
