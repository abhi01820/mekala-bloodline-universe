"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Crown,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { PendingChangeDTO } from "@/lib/types";
import { formatRequestTypeLabel } from "@/lib/utils";
import { DiffTable } from "@/components/DiffTable";
import { SiteFooter } from "@/components/SiteFooter";

function ReviewActionContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const decisionParam = (searchParams.get("decision") || "").toUpperCase();
  const decision =
    decisionParam === "APPROVE" || decisionParam === "REJECT" ? decisionParam : null;

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState<PendingChangeDTO | null>(null);
  const [reviewerNote, setReviewerNote] = useState("");
  const [completed, setCompleted] = useState<{
    decision: "APPROVED" | "REJECTED";
    summary: string;
  } | null>(null);

  useEffect(() => {
    if (!token || !decision) {
      setError("Invalid or incomplete approval link.");
      setLoading(false);
      return;
    }

    const loadPreview = async () => {
      try {
        const res = await fetch(
          `/api/requests/action?token=${encodeURIComponent(token)}&decision=${decision.toLowerCase()}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Unable to verify this approval link.");
        }
        setRequest(data.request);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Invalid approval link.");
      } finally {
        setLoading(false);
      }
    };

    loadPreview();
  }, [token, decision]);

  const handleConfirm = async () => {
    if (!token || !decision) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/requests/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          decision,
          reviewerNote: reviewerNote.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not process this decision.");
      }
      setCompleted({
        decision: data.decision,
        summary: data.summary,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-parchment-100 flex flex-col">
      <header className="bg-heritage-900 text-parchment-50 border-b-2 border-gold-500 px-5 py-3 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <Crown className="h-5 w-5 text-gold-400" />
          <span className="font-serif text-lg font-semibold">Our Family Tree</span>
        </Link>
        <Link
          href="/admin"
          className="text-xs font-semibold text-gold-400 hover:underline flex items-center gap-1"
        >
          <ShieldCheck className="h-4 w-4" />
          Admin Dashboard
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-2xl rounded-2xl border border-parchment-300 bg-parchment-50 shadow-floating overflow-hidden">
          {loading ? (
            <div className="p-10 text-center space-y-3">
              <Loader2 className="h-8 w-8 animate-spin text-heritage-700 mx-auto" />
              <p className="text-sm text-heritage-900/70">
                Verifying your secure Gmail approval link...
              </p>
            </div>
          ) : completed ? (
            <div className="p-8 text-center space-y-4">
              {completed.decision === "APPROVED" ? (
                <div className="mx-auto h-14 w-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
              ) : (
                <div className="mx-auto h-14 w-14 rounded-full bg-red-100 text-crimson-600 flex items-center justify-center">
                  <XCircle className="h-8 w-8" />
                </div>
              )}
              <h1 className="font-serif text-2xl font-semibold text-heritage-900">
                {completed.decision === "APPROVED"
                  ? "Change Approved & Live!"
                  : "Request Rejected"}
              </h1>
              <p className="text-sm text-heritage-900/75 max-w-md mx-auto">
                {completed.summary}{" "}
                {completed.decision === "APPROVED"
                  ? "The live family tree database has been updated and logged in the audit history."
                  : "The live family tree remains completely unchanged."}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link href="/" className="btn-primary">
                  View Live Family Tree
                </Link>
                <Link href="/admin" className="btn-secondary">
                  Open Admin Dashboard
                </Link>
              </div>
            </div>
          ) : error && !request ? (
            <div className="p-8 text-center space-y-4">
              <AlertTriangle className="h-12 w-12 text-amber-600 mx-auto" />
              <h1 className="font-serif text-2xl font-semibold text-heritage-900">
                Link Unavailable
              </h1>
              <p className="text-sm text-heritage-900/75 max-w-md mx-auto">{error}</p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link href="/admin" className="btn-primary">
                  Go to Admin Dashboard
                </Link>
                <Link href="/" className="btn-secondary">
                  <ArrowLeft className="h-4 w-4" />
                  Family Tree
                </Link>
              </div>
            </div>
          ) : request ? (
            <>
              <div
                className={
                  decision === "APPROVE"
                    ? "bg-heritage-800 text-parchment-50 px-6 py-5 border-b-2 border-emerald-500"
                    : "bg-crimson-700 text-white px-6 py-5 border-b-2 border-red-400"
                }
              >
                <div className="text-[11px] font-bold uppercase tracking-widest opacity-85">
                  Confirm Gmail Email Action
                </div>
                <h1 className="font-serif text-2xl font-semibold mt-1">
                  {decision === "APPROVE"
                    ? `Approve: ${formatRequestTypeLabel(request.requestType)}`
                    : `Reject: ${formatRequestTypeLabel(request.requestType)}`}
                </h1>
              </div>

              <div className="p-6 space-y-5">
                {error && (
                  <div className="rounded-xl border border-crimson-600/30 bg-red-50 px-3.5 py-2.5 text-sm text-crimson-700">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs rounded-xl bg-white border border-parchment-300 p-4">
                  <div>
                    <div className="text-heritage-900/55 uppercase font-semibold">
                      Submitted By
                    </div>
                    <div className="text-sm font-semibold text-heritage-900 mt-0.5">
                      {request.submitterName}
                      {request.submitterRelation && (
                        <span className="font-normal text-heritage-900/65">
                          {" "}
                          ({request.submitterRelation})
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-heritage-900/55 uppercase font-semibold">
                      Affected Branch
                    </div>
                    <div className="text-sm font-semibold text-heritage-800 mt-0.5">
                      {request.affectedBranch}
                    </div>
                  </div>
                  {request.submitterNote && (
                    <div className="sm:col-span-2 pt-2 border-t border-parchment-200">
                      <div className="text-heritage-900/55 uppercase font-semibold">
                        Submitter Note
                      </div>
                      <p className="text-sm text-heritage-900/85 mt-0.5">
                        {request.submitterNote}
                      </p>
                    </div>
                  )}
                </div>

                {request.duplicateWarnings && request.duplicateWarnings.length > 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4" />
                      Possible Duplicate / Conflict Detected
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5">
                      {request.duplicateWarnings.map((w, i) => (
                        <li key={i}>{w.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-heritage-900/65 mb-2">
                    Existing vs. Proposed Changes
                  </div>
                  <DiffTable diffs={request.diffSummary} />
                </div>

                <div>
                  <label className="heritage-label">Optional Admin Note (Recorded in Audit Log)</label>
                  <textarea
                    rows={2}
                    className="heritage-input"
                    value={reviewerNote}
                    onChange={(e) => setReviewerNote(e.target.value)}
                    placeholder={
                      decision === "APPROVE"
                        ? "e.g. Verified with elders."
                        : "e.g. Duplicate entry or needs correction."
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-parchment-300">
                  <Link href="/admin" className="btn-secondary">
                    Review in Dashboard Instead
                  </Link>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirm}
                    className={decision === "APPROVE" ? "btn-primary" : "btn-danger"}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Processing...
                      </>
                    ) : decision === "APPROVE" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Confirm Approve & Apply Live
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4" />
                        Confirm Reject Request
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

export default function ReviewActionPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F9DAE9] flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-heritage-700" />
        </div>
      }
    >
      <ReviewActionContent />
    </Suspense>
  );
}
