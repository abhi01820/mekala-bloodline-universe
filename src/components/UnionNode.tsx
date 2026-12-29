"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Heart } from "lucide-react";
import type { TreeUnionNodeData } from "@/lib/types";
import { cn } from "@/lib/utils";

function UnionNodeComponent({ data }: NodeProps) {
  const unionData = data as TreeUnionNodeData;
  const isRoot = unionData.isRootUnion;

  return (
    <div
      className={cn(
        "relative flex items-center justify-center w-[26px] h-[26px] rounded-full border-2 shadow-sm",
        isRoot
          ? "bg-heritage-900 border-gold-500 text-gold-400"
          : "bg-white border-gold-500 text-gold-600"
      )}
    >
      <Handle
        type="target"
        id="left"
        position={Position.Left}
        style={{ top: "50%" }}
        className="!w-1 !h-1 !opacity-0 !-left-0.5"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        style={{ top: "50%" }}
        className="!w-1 !h-1 !opacity-0 !-right-0.5"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!w-1 !h-1 !opacity-0 !bottom-0"
      />
      <Heart className="w-3 h-3 fill-current" />
    </div>
  );
}

export const UnionNode = memo(UnionNodeComponent);
