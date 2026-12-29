"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Send, Trash2, X } from "lucide-react";

export interface DraftItemView {
  id: string;
  label: string;
}

interface SaveDraftModalProps {
  open: boolean;
  items: DraftItemView[];
  onRemoveItem: (id: string) => void;
  onClose: () => void;
  onSubmitBatch: (submitterName: string) => Promise<{
    message: string;
    emailStatus: string;
  }>;
}

export function SaveDraftModal({
  open,
  items,
  onRemoveItem,
  onClose,
  onSubmitBatch,
}: SaveDraftModalProps) {
  const [submitterName, setSubmitterName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!submitterName.trim()) {
      setError("Please enter your name.");
      return;
    }
    if (items.length === 0) {
      setError("No changes to save.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await onSubmitBatch(submitterName.trim());
      setSuccessMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send changes.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSuccessMsg(null);
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-heritage-900/55 backdrop-blur-[2px] p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[92dvh] rounded-2xl bg-parchment-50 border border-parchment-300 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 bg-heritage-900 text-parchment-50 border-b-2 border-gold-500">
          <h2 className="font-serif text-lg font-semibold">
            Save & Send for Approval
          </h2>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1 hover:bg-white/10 transition"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {successMsg ? (
          <div className="p-6 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h3 className="font-serif text-xl font-semibold text-heritage-900">
              Sent for Approval!
            </h3>
            <p className="text-sm text-heritage-900/75 leading-relaxed">
              {successMsg}
            </p>
            <button type="button" onClick={handleClose} className="btn-primary px-6">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {error && (
                <div className="rounded-xl border border-crimson-600/30 bg-red-50 px-3 py-2 text-xs text-crimson-700 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-heritage-900/60 mb-2">
                  Changes to Send ({items.length})
                </div>
                {items.length === 0 ? (
                  <p className="text-xs text-heritage-900/50 italic">No pending edits.</p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-parchment-200 bg-white px-3 py-2 text-xs text-heritage-900"
                      >
                        <span className="font-medium leading-snug">{item.label}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          className="text-heritage-900/40 hover:text-crimson-600 shrink-0 p-0.5"
                          title="Remove this change"
                          aria-label="Remove change"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="heritage-label">Your Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  className="heritage-input"
                  value={submitterName}
                  onChange={(e) => setSubmitterName(e.target.value)}
                  placeholder="Enter your name"
                />
              </div>

              <p className="text-[11px] text-heritage-900/60 leading-relaxed">
                All {items.length} change{items.length === 1 ? "" : "s"} will be sent together in{" "}
                <strong>one approval email</strong>. They will appear on the live tree after admin approval.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 bg-white border-t border-parchment-300">
              <button type="button" onClick={handleClose} className="btn-secondary">
                Back to Editing
              </button>
              <button
                type="submit"
                disabled={submitting || items.length === 0}
                className="btn-primary bg-emerald-700 hover:bg-emerald-800"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Save & Send
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
