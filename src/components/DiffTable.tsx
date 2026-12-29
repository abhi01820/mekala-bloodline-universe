"use client";

import React from "react";
import type { DiffEntry } from "@/lib/types";

interface DiffTableProps {
  diffs: DiffEntry[];
  compact?: boolean;
}

export function DiffTable({ diffs, compact = false }: DiffTableProps) {
  if (!diffs || diffs.length === 0) {
    return (
      <div className="rounded-lg border border-parchment-200 bg-parchment-50 px-3 py-2 text-xs text-heritage-900/60">
        No field differences recorded.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-parchment-300 bg-white">
      <table className="w-full text-left border-collapse text-xs sm:text-sm">
        <thead>
          <tr className="bg-parchment-200/70 text-heritage-900 border-b border-parchment-300">
            <th className={compact ? "px-2.5 py-2 font-semibold" : "px-3.5 py-2.5 font-semibold w-1/4"}>
              Field
            </th>
            <th className={compact ? "px-2.5 py-2 font-semibold" : "px-3.5 py-2.5 font-semibold w-[37.5%]"}>
              Existing Info
            </th>
            <th className={compact ? "px-2.5 py-2 font-semibold" : "px-3.5 py-2.5 font-semibold w-[37.5%]"}>
              Proposed Update
            </th>
          </tr>
        </thead>
        <tbody>
          {diffs.map((entry, idx) => (
            <tr
              key={`${entry.field}-${idx}`}
              className="border-b border-parchment-200 last:border-b-0 align-top"
            >
              <td className={compact ? "px-2.5 py-2 font-medium text-heritage-900" : "px-3.5 py-2.5 font-semibold text-heritage-900"}>
                {entry.label}
              </td>
              <td
                className={
                  compact
                    ? "px-2.5 py-2 bg-[#FAF7F0] text-heritage-900/65 break-words"
                    : "px-3.5 py-2.5 bg-[#FAF7F0] text-heritage-900/65 break-words"
                }
              >
                {entry.field === "photoUrl" && entry.before.startsWith("/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={entry.before} alt="Before" className="h-12 w-12 rounded-lg object-cover border border-parchment-300" />
                ) : (
                  entry.before
                )}
              </td>
              <td
                className={
                  compact
                    ? "px-2.5 py-2 bg-[#EEF6F1] text-heritage-900 font-medium break-words"
                    : "px-3.5 py-2.5 bg-[#EEF6F1] text-heritage-900 font-semibold break-words"
                }
              >
                {entry.field === "photoUrl" &&
                (entry.after.startsWith("/") || entry.after.startsWith("http")) ? (
                  <div className="flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={entry.after}
                      alt="Proposed"
                      className="h-12 w-12 rounded-lg object-cover border border-emerald-300 shrink-0"
                    />
                    <span className="text-xs font-normal text-emerald-900 truncate max-w-[160px]">
                      {entry.after}
                    </span>
                  </div>
                ) : (
                  entry.after
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
