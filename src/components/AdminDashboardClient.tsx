"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Crown,
  History,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  MailWarning,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react";
import type { AuditLogDTO, PendingChangeDTO } from "@/lib/types";
import { cn, formatRequestTypeLabel } from "@/lib/utils";
import { DiffTable } from "./DiffTable";
import { SiteFooter } from "./SiteFooter";

interface AdminCounts {
  pending: number;
  approved: number;
  rejected: number;
  totalPeople: number;
  totalRelationships: number;
}

interface AdminDashboardClientProps {
  adminName: string;
}

type ActiveTab = "PENDING" | "APPROVED" | "REJECTED" | "AUDIT";

export function AdminDashboardClient({
  adminName,
}: AdminDashboardClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<ActiveTab>("PENDING");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const [requests, setRequests] = useState<PendingChangeDTO[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDTO[]>([]);
  const [counts, setCounts] = useState<AdminCounts>({
    pending: 0,
    approved: 0,
    rejected: 0,
    totalPeople: 0,
    totalRelationships: 0,
  });
  const [emailConfig, setEmailConfig] = useState<{ configured: boolean }>({
    configured: false,
  });
  const [storageStatus, setStorageStatus] = useState<{
    mode: "redis" | "local-file" | "ephemeral-tmp";
    persistent: boolean;
    warning: string | null;
  } | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  const loadData = useCallback(async (targetTab: ActiveTab) => {
    setLoading(true);
    try {
      const reqRes = await fetch(
        `/api/admin/requests?status=${targetTab === "AUDIT" ? "ALL" : targetTab}`,
        { cache: "no-store" }
      );
      if (reqRes.status === 401) {
        router.push("/admin/login");
        return;
      }
      const reqData = await reqRes.json();
      if (!reqRes.ok) throw new Error(reqData.error || "Failed to load requests.");

      setRequests(reqData.requests);
      setCounts(reqData.counts);
      setEmailConfig(reqData.emailConfig);
      if (reqData.storageStatus) {
        setStorageStatus(reqData.storageStatus);
      }

      if (targetTab === "AUDIT") {
        const auditRes = await fetch("/api/admin/audit", { cache: "no-store" });
        const auditData = await auditRes.json();
        if (auditRes.ok) setAuditLogs(auditData.logs);
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Could not load dashboard data.",
      });
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadData(tab);
  }, [tab, loadData]);

  const handleDecision = async (id: string, decision: "APPROVE" | "REJECT") => {
    setBusyId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/requests/${id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          reviewerNote: notesById[id]?.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed.");

      setBanner({
        type: "success",
        text:
          decision === "APPROVE"
            ? `${data.summary} Live family tree updated.`
            : `${data.summary} Live family tree left unchanged.`,
      });
      await loadData(tab);
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Could not process decision.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleResendEmail = async (id: string) => {
    setResendingId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/requests/${id}/resend`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Resend failed.");
      setBanner({
        type: data.status === "SENT" ? "success" : "error",
        text:
          data.status === "SENT"
            ? "Approval email resent to the configured admin inbox."
            : data.error || "Could not send email.",
      });
      await loadData(tab);
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Resend failed.",
      });
    } finally {
      setResendingId(null);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-[#F9DAE9] flex flex-col">
      {/* Header */}
      <header className="bg-heritage-900 text-parchment-50 border-b-2 border-gold-500 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-gold-500/20 border border-gold-500/60 flex items-center justify-center text-gold-400">
            <Crown className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-serif text-lg font-semibold leading-tight">
              Mekala Admin Dashboard
            </h1>
            <p className="text-[11px] text-parchment-200/75">
              Signed in as {adminName}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-parchment-200/25 bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Live Family Tree
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-parchment-200/25 bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-crimson-600/80 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Persistent Storage Warning Banner */}
        {storageStatus && !storageStatus.persistent && storageStatus.warning && (
          <div className="rounded-xl border border-crimson-600/40 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-crimson-700">
            <AlertTriangle className="h-5 w-5 text-crimson-600 shrink-0 mt-0.5" />
            <div>
              <strong>Temporary Storage Active — Changes Will Disappear:</strong>{" "}
              {storageStatus.warning}
            </div>
          </div>
        )}

        {/* Email Integration Status Banner */}
        <div
          className={cn(
            "rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm",
            emailConfig.configured
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-amber-50 border-amber-300 text-amber-900"
          )}
        >
          <div className="flex items-center gap-2.5">
            {emailConfig.configured ? (
              <MailCheck className="h-5 w-5 text-emerald-700 shrink-0" />
            ) : (
              <MailWarning className="h-5 w-5 text-amber-700 shrink-0" />
            )}
            <span>
              {emailConfig.configured ? (
                <>
                  <strong>Gmail Approval Notifications Active:</strong> Sending alerts with Approve / Reject links to the configured admin inbox.
                </>
              ) : (
                <>
                  <strong>Gmail SMTP Not Configured Yet:</strong> Set <code>GMAIL_USER</code> and{" "}
                  <code>GMAIL_APP_PASSWORD</code> in <code>.env</code> to enable email notifications. Requests still save safely here.
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => loadData(tab)}
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {/* Action Feedback Banner */}
        {banner && (
          <div
            className={cn(
              "rounded-xl border px-4 py-3 text-sm font-medium flex items-center justify-between gap-3",
              banner.type === "success"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-red-50 border-crimson-600/30 text-crimson-700"
            )}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Stats Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-parchment-300 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-amber-700 mb-1">
              <span className="text-xs font-bold uppercase tracking-wide">Pending</span>
              <Clock className="h-4 w-4" />
            </div>
            <div className="font-serif text-3xl font-bold text-heritage-900">
              {counts.pending}
            </div>
            <div className="text-[11px] text-heritage-900/55 mt-0.5">Awaiting approval</div>
          </div>
          <div className="rounded-2xl border border-parchment-300 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-emerald-700 mb-1">
              <span className="text-xs font-bold uppercase tracking-wide">Approved</span>
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div className="font-serif text-3xl font-bold text-heritage-900">
              {counts.approved}
            </div>
            <div className="text-[11px] text-heritage-900/55 mt-0.5">Applied to live tree</div>
          </div>
          <div className="rounded-2xl border border-parchment-300 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-crimson-600 mb-1">
              <span className="text-xs font-bold uppercase tracking-wide">Rejected</span>
              <XCircle className="h-4 w-4" />
            </div>
            <div className="font-serif text-3xl font-bold text-heritage-900">
              {counts.rejected}
            </div>
            <div className="text-[11px] text-heritage-900/55 mt-0.5">Blocked safely</div>
          </div>
          <div className="rounded-2xl border border-parchment-300 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-heritage-700 mb-1">
              <span className="text-xs font-bold uppercase tracking-wide">Live Tree</span>
              <Users className="h-4 w-4" />
            </div>
            <div className="font-serif text-3xl font-bold text-heritage-900">
              {counts.totalPeople}
            </div>
            <div className="text-[11px] text-heritage-900/55 mt-0.5">
              {counts.totalRelationships} approved links
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-parchment-300 pb-3">
          {(
            [
              { key: "PENDING", label: `Pending Requests (${counts.pending})`, icon: Clock },
              { key: "APPROVED", label: `Approved (${counts.approved})`, icon: CheckCircle2 },
              { key: "REJECTED", label: `Rejected (${counts.rejected})`, icon: XCircle },
              { key: "AUDIT", label: "Audit History", icon: History },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold border transition",
                tab === key
                  ? "bg-heritage-900 text-parchment-50 border-heritage-900"
                  : "bg-white text-heritage-900 border-parchment-300 hover:bg-parchment-50"
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        {loading ? (
          <div className="py-16 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-heritage-700 mx-auto" />
          </div>
        ) : tab === "AUDIT" ? (
          <div className="space-y-3">
            {auditLogs.length === 0 ? (
              <div className="rounded-2xl border border-parchment-300 bg-white p-12 text-center text-sm text-heritage-900/60">
                No audit history entries yet. Approved and rejected requests will appear here.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-2xl border border-parchment-300 bg-white p-4 sm:p-5 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                            log.action === "APPROVED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-red-100 text-crimson-700"
                          )}
                        >
                          {log.action}
                        </span>
                        <span className="text-xs font-semibold text-heritage-700">
                          {formatRequestTypeLabel(log.requestType)}
                        </span>
                        <span className="text-[11px] rounded bg-parchment-200 px-2 py-0.5 text-heritage-900/75">
                          via {log.actorType === "GMAIL_LINK" ? "Gmail Link" : "Admin Dashboard"}
                        </span>
                      </div>
                      <p className="font-semibold text-sm text-heritage-900">{log.summary}</p>
                      <p className="text-xs text-heritage-900/65">
                        Branch: <strong>{log.affectedBranch}</strong> · Submitted by{" "}
                        <strong>{log.submitterName}</strong> · Reviewed by Admin
                      </p>
                      {log.note && (
                        <p className="text-xs text-heritage-800 bg-parchment-100 rounded-lg px-2.5 py-1.5 inline-block mt-1">
                          Note: {log.note}
                        </p>
                      )}
                    </div>
                    <div className="text-[11px] text-heritage-900/50 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {log.diffSummary && log.diffSummary.length > 0 && (
                    <DiffTable diffs={log.diffSummary} compact />
                  )}
                </div>
              ))
            )}
          </div>
        ) : requests.length === 0 ? (
          <div className="rounded-2xl border border-parchment-300 bg-white p-12 text-center space-y-2">
            <ShieldCheck className="h-10 w-10 text-heritage-600/60 mx-auto" />
            <p className="font-serif text-lg text-heritage-900">
              No {tab.toLowerCase()} requests right now
            </p>
            <p className="text-xs text-heritage-900/60">
              Submitted updates remain hidden from the live family tree until you approve them.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {requests.map((req) => (
              <article
                key={req.id}
                className="rounded-2xl border border-parchment-300 bg-white shadow-card overflow-hidden"
              >
                <div className="px-5 py-3.5 bg-parchment-50 border-b border-parchment-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                        req.status === "PENDING"
                          ? "bg-amber-100 text-amber-800 border border-amber-300"
                          : req.status === "APPROVED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-red-100 text-crimson-700"
                      )}
                    >
                      {req.status}
                    </span>
                    <h2 className="font-serif text-base sm:text-lg font-semibold text-heritage-900">
                      {formatRequestTypeLabel(req.requestType)}
                    </h2>
                    <span className="inline-flex items-center gap-1 text-[11px] rounded-full bg-white border border-parchment-300 px-2 py-0.5 text-heritage-900/70">
                      <Mail className="h-3 w-3" />
                      {req.emailStatus === "SENT"
                        ? "Email Sent"
                        : req.emailStatus === "NOT_CONFIGURED"
                          ? "SMTP Not Configured"
                          : req.emailStatus === "FAILED"
                            ? "Email Failed"
                            : "Email Pending"}
                    </span>
                  </div>
                  <span className="text-[11px] text-heritage-900/55">
                    {new Date(req.createdAt).toLocaleString()}
                  </span>
                </div>

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <div className="uppercase font-semibold text-heritage-900/50">
                        Submitted By
                      </div>
                      <div className="text-sm font-semibold text-heritage-900 mt-0.5">
                        {req.submitterName}
                        {req.submitterRelation && (
                          <span className="font-normal text-heritage-900/65">
                            {" "}
                            ({req.submitterRelation})
                          </span>
                        )}
                      </div>
                      {req.submitterEmail && (
                        <div className="text-heritage-900/60">{req.submitterEmail}</div>
                      )}
                    </div>
                    <div className="sm:col-span-2">
                      <div className="uppercase font-semibold text-heritage-900/50">
                        Affected Family Branch
                      </div>
                      <div className="text-sm font-semibold text-heritage-800 mt-0.5">
                        {req.affectedBranch}
                      </div>
                    </div>
                  </div>

                  {req.submitterNote && (
                    <div className="rounded-xl bg-parchment-100 border-l-4 border-gold-500 px-3.5 py-2.5 text-xs text-heritage-900">
                      <strong>Submitter Note:</strong> {req.submitterNote}
                    </div>
                  )}

                  {req.duplicateWarnings && req.duplicateWarnings.length > 0 && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                      <div className="font-bold flex items-center gap-1.5 mb-1">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Duplicate / Conflict Warning
                      </div>
                      <ul className="list-disc pl-5 space-y-0.5">
                        {req.duplicateWarnings.map((w, idx) => (
                          <li key={idx}>{w.reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <DiffTable diffs={req.diffSummary} />

                  {req.status === "PENDING" ? (
                    <div className="pt-3 border-t border-parchment-200 flex flex-col sm:flex-row sm:items-center gap-3">
                      <input
                        type="text"
                        className="heritage-input flex-1"
                        placeholder="Optional reviewer note (saved in audit log)..."
                        value={notesById[req.id] || ""}
                        onChange={(e) =>
                          setNotesById((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                      />
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {req.emailStatus !== "SENT" && (
                          <button
                            type="button"
                            disabled={resendingId === req.id}
                            onClick={() => handleResendEmail(req.id)}
                            className="btn-secondary text-xs py-2"
                          >
                            {resendingId === req.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            Resend Email
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleDecision(req.id, "REJECT")}
                          className="btn-danger text-xs py-2"
                        >
                          <XCircle className="h-4 w-4" />
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleDecision(req.id, "APPROVE")}
                          className="btn-primary text-xs py-2"
                        >
                          {busyId === req.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          Approve & Apply
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-parchment-200 text-xs text-heritage-900/65 flex flex-wrap justify-between gap-2">
                      <span>
                        {req.status === "APPROVED" ? "Approved" : "Rejected"} by{" "}
                        <strong>Admin</strong> via{" "}
                        {req.reviewChannel === "GMAIL_LINK"
                          ? "Gmail Link"
                          : "Admin Dashboard"}
                        {req.reviewerNote ? ` — "${req.reviewerNote}"` : ""}
                      </span>
                      {req.reviewedAt && (
                        <span>{new Date(req.reviewedAt).toLocaleString()}</span>
                      )}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
