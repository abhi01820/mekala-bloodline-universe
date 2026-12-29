import React from "react";
import { Sparkles, Zap } from "lucide-react";

export function SiteFooter() {
  return (
    <footer className="relative z-30 shrink-0 bg-gradient-to-r from-[#13241F] via-[#1C362D] to-[#13241F] border-t-2 border-gold-500/80 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-center shadow-[0_-6px_24px_-10px_rgba(23,42,36,0.45)]">
      <div className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] sm:text-xs font-medium text-parchment-100/95">
        <span className="tracking-wide uppercase text-[10px] sm:text-[11px] text-parchment-200/85">
          Built by
        </span>

        <span className="inline-flex items-center gap-1 rounded-full bg-gold-500/20 border border-gold-400/70 px-2.5 py-0.5 shadow-[0_0_12px_rgba(213,177,99,0.28)] hover:scale-105 transition-transform">
          <Sparkles className="h-3 w-3 text-gold-400 shrink-0" />
          <span className="font-serif font-bold tracking-wide text-transparent bg-clip-text creator-shimmer">
            Mekala Bunny
          </span>
        </span>

        <span className="text-gold-400 font-black text-xs select-none">×</span>

        <span className="inline-flex items-center gap-1 rounded-full bg-[#F472B6]/15 border border-[#F472B6]/60 px-2.5 py-0.5 shadow-[0_0_12px_rgba(244,114,182,0.28)] hover:scale-105 transition-transform">
          <Zap className="h-3 w-3 text-[#F9A8D4] fill-[#F9A8D4] shrink-0" />
          <span className="font-serif font-bold tracking-wide text-transparent bg-clip-text creator-shimmer-pink">
            Mekala Bond
          </span>
        </span>
      </div>
    </footer>
  );
}

