"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { TreePersonNodeData } from "@/lib/types";
import {
  cn,
  formatPersonFullName,
  getInitials,
  getPersonNameParts,
} from "@/lib/utils";

function PersonNodeComponent({ data, selected }: NodeProps) {
  const nodeData = data as TreePersonNodeData;
  const { person } = nodeData;
  const isRoot = person.isRootAncestor;
  const isMale = person.gender === "MALE";
  const isFemale = person.gender === "FEMALE";
  const isActive = Boolean(selected || nodeData.isSelected);

  const portraitSize = nodeData.portraitSize ?? (isRoot ? 132 : 124);
  const width = nodeData.cardWidth ?? portraitSize + 28;
  const height = nodeData.cardHeight ?? portraitSize + 52;

  const { surname, givenName } = getPersonNameParts(person);
  const fullName = formatPersonFullName(person);

  // Big prominent portrait shapes:
  // - MALE   -> crisp square
  // - FEMALE -> crisp circle
  // - OTHER / UNKNOWN -> soft rounded square
  const portraitShapeClass = isMale
    ? "rounded-xl"
    : isFemale
      ? "rounded-full"
      : "rounded-2xl";

  return (
    <div
      style={{ width, minHeight: height }}
      className={cn(
        "relative flex flex-col items-center justify-start text-center gap-2 transition-all duration-200 select-none group"
      )}
      title={fullName}
    >
      <Handle
        type="target"
        id="top"
        position={Position.Top}
        className="!w-1.5 !h-1.5 !opacity-0 !top-0"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!w-1.5 !h-1.5 !opacity-0 !bottom-0"
      />

      {/* BIG Portrait Container — spouse handles attach directly to its edges */}
      <div
        style={{ width: portraitSize, height: portraitSize }}
        className="relative shrink-0"
      >
        <Handle
          type="target"
          id="left"
          position={Position.Left}
          style={{ top: "50%" }}
          className="!w-1.5 !h-1.5 !opacity-0 !-left-0.5"
        />
        <Handle
          type="source"
          id="right"
          position={Position.Right}
          style={{ top: "50%" }}
          className="!w-1.5 !h-1.5 !opacity-0 !-right-0.5"
        />

        {person.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={person.photoUrl}
            alt={fullName}
            style={{ width: portraitSize, height: portraitSize }}
            className={cn(
              "object-cover border-[3px] shadow-card transition-all duration-200 bg-white",
              portraitShapeClass,
              isRoot
                ? "border-gold-500 shadow-floating"
                : isMale
                  ? "border-[#7DA193] group-hover:border-heritage-700 group-hover:shadow-floating"
                  : isFemale
                    ? "border-[#CE8BA5] group-hover:border-[#9A4768] group-hover:shadow-floating"
                    : "border-[#CBB3BF] group-hover:border-heritage-500 group-hover:shadow-floating",
              isActive && !isRoot && "ring-4 ring-heritage-600/45 border-heritage-700",
              isActive && isRoot && "ring-4 ring-gold-500/60"
            )}
          />
        ) : (
          <div
            style={{ width: portraitSize, height: portraitSize }}
            className={cn(
              "flex items-center justify-center font-serif font-bold text-3xl border-[3px] shadow-card transition-all duration-200",
              portraitShapeClass,
              isRoot
                ? "bg-heritage-900 text-gold-400 border-gold-500 shadow-floating"
                : isFemale
                  ? "bg-white text-[#8E3F5E] border-[#CE8BA5] group-hover:border-[#9A4768] group-hover:shadow-floating"
                  : isMale
                    ? "bg-white text-heritage-800 border-[#7DA193] group-hover:border-heritage-700 group-hover:shadow-floating"
                    : "bg-white text-[#5C4953] border-[#CBB3BF] group-hover:border-heritage-500 group-hover:shadow-floating",
              isActive && !isRoot && "ring-4 ring-heritage-600/45 border-heritage-700",
              isActive && isRoot && "ring-4 ring-gold-500/60"
            )}
          >
            {getInitials(givenName, surname)}
          </div>
        )}
      </div>

      {/* Compact dynamic-width Name Plate below the big photo */}
      <div
        className={cn(
          "w-full max-w-full rounded-xl px-2.5 py-1.5 border shadow-sm leading-tight",
          isRoot
            ? "bg-gradient-to-b from-[#FFFDF8] to-[#F5E8C8] border-gold-500"
            : isFemale
              ? "bg-white/95 border-[#E3BDCB]"
              : isMale
                ? "bg-white/95 border-[#BCD2C8]"
                : "bg-white/95 border-[#D8C5CF]",
          isActive && !isRoot && "border-heritage-600 ring-1 ring-heritage-600/30",
          isActive && isRoot && "ring-1 ring-gold-600/40"
        )}
      >
        {surname && (
          <div
            className={cn(
              "text-[10px] font-bold uppercase tracking-[0.12em]",
              isRoot
                ? "text-gold-700"
                : isFemale
                  ? "text-[#9A4E6C]"
                  : isMale
                    ? "text-heritage-700/85"
                    : "text-heritage-900/60"
            )}
          >
            {surname}
          </div>
        )}
        <div className="font-serif text-[13.5px] font-semibold leading-snug text-heritage-900 whitespace-normal break-words">
          {givenName}
        </div>
      </div>
    </div>
  );
}

export const PersonNode = memo(PersonNodeComponent);
