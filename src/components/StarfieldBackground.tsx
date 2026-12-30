"use client";

import React, { useEffect, useRef } from "react";

interface Star {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  baseAlpha: number;
  twinkleSpeed: number;
  twinklePhase: number;
  tint: string;
  sparkle: boolean;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  length: number;
}

const STAR_TINTS = [
  "255, 255, 255", // soft pure white
  "255, 244, 250", // pearl rose
  "252, 232, 244", // blush highlight
  "245, 224, 247", // whisper lilac-pink
];

/**
 * Soft, light moving galaxy starfield rendered strictly behind the family tree.
 * Keeps the exact #F9DAE9 blush-pink tone so photos and cards remain undisturbed.
 */
export function StarfieldBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let stars: Star[] = [];
    let rafId = 0;
    let lastTime = performance.now();
    let shootingStar: ShootingStar | null = null;
    let nextShootDelay = 5 + Math.random() * 6;

    const createStars = (w: number, h: number): Star[] => {
      const count = Math.min(110, Math.max(48, Math.round((w * h) / 14000)));
      const result: Star[] = [];
      for (let i = 0; i < count; i++) {
        const isSparkle = i % 9 === 0;
        const radius = isSparkle ? 1.8 + Math.random() * 1.1 : 0.7 + Math.random() * 1.4;
        const speed = isSparkle ? 7 + Math.random() * 6 : 4 + Math.random() * 9;
        result.push({
          x: Math.random() * w,
          y: Math.random() * h,
          radius,
          vx: speed,
          vy: -speed * (0.22 + Math.random() * 0.25),
          baseAlpha: isSparkle ? 0.55 + Math.random() * 0.3 : 0.32 + Math.random() * 0.45,
          twinkleSpeed: 0.7 + Math.random() * 1.5,
          twinklePhase: Math.random() * Math.PI * 2,
          tint: STAR_TINTS[i % STAR_TINTS.length],
          sparkle: isSparkle,
        });
      }
      return result;
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = createStars(width, height);
    };

    const drawSparkle = (x: number, y: number, r: number, color: string, alpha: number) => {
      const arm = r * 2.8;
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = `rgba(${color}, ${alpha})`;
      ctx.lineWidth = 1;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-arm, 0);
      ctx.lineTo(arm, 0);
      ctx.moveTo(0, -arm);
      ctx.lineTo(0, arm);
      ctx.stroke();

      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 3.4);
      glow.addColorStop(0, `rgba(${color}, ${alpha * 0.7})`);
      glow.addColorStop(1, `rgba(${color}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const renderFrame = (time: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (time - lastTime) / 1000));
      lastTime = time;
      const t = time * 0.001;

      ctx.clearRect(0, 0, width, height);

      // Soft drifting stars
      for (const s of stars) {
        if (!prefersReduced) {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          if (s.x > width + 16) s.x = -16;
          if (s.y < -16) s.y = height + 16;
        }
        const twinkle = prefersReduced
          ? 0.85
          : 0.65 + 0.35 * Math.sin(t * s.twinkleSpeed + s.twinklePhase);
        const alpha = s.baseAlpha * twinkle;

        if (s.sparkle) {
          drawSparkle(s.x, s.y, s.radius, s.tint, alpha);
        } else {
          if (s.radius > 1.35) {
            const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.radius * 3);
            glow.addColorStop(0, `rgba(${s.tint}, ${alpha * 0.45})`);
            glow.addColorStop(1, `rgba(${s.tint}, 0)`);
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.radius * 3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = `rgba(${s.tint}, ${alpha})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Occasional delicate light shooting star
      if (!prefersReduced) {
        if (!shootingStar) {
          nextShootDelay -= dt;
          if (nextShootDelay <= 0) {
            const startX = Math.random() * width * 0.7;
            const startY = Math.random() * height * 0.45 + height * 0.1;
            const speed = 220 + Math.random() * 110;
            shootingStar = {
              x: startX,
              y: startY,
              vx: speed,
              vy: speed * 0.32,
              life: 0,
              maxLife: 1.05 + Math.random() * 0.4,
              length: 75 + Math.random() * 45,
            };
            nextShootDelay = 7 + Math.random() * 8;
          }
        } else {
          shootingStar.life += dt;
          shootingStar.x += shootingStar.vx * dt;
          shootingStar.y += shootingStar.vy * dt;
          const progress = shootingStar.life / shootingStar.maxLife;
          if (progress >= 1) {
            shootingStar = null;
          } else {
            const fade = Math.sin(progress * Math.PI);
            const norm = Math.hypot(shootingStar.vx, shootingStar.vy) || 1;
            const tailX = shootingStar.x - (shootingStar.vx / norm) * shootingStar.length;
            const tailY = shootingStar.y - (shootingStar.vy / norm) * shootingStar.length;
            const grad = ctx.createLinearGradient(tailX, tailY, shootingStar.x, shootingStar.y);
            grad.addColorStop(0, "rgba(255, 255, 255, 0)");
            grad.addColorStop(0.7, `rgba(255, 245, 252, ${0.32 * fade})`);
            grad.addColorStop(1, `rgba(255, 255, 255, ${0.72 * fade})`);

            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.6;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(shootingStar.x, shootingStar.y);
            ctx.stroke();
          }
        }
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    resize();
    renderFrame(performance.now());

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
    if (observer && canvas.parentElement) {
      observer.observe(canvas.parentElement);
    }
    window.addEventListener("resize", resize);

    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#F9DAE9]"
    >
      {/* Ultra-soft moving galaxy light sheen in the same blush-pink tone */}
      <div className="galaxy-nebula galaxy-nebula-1" />
      <div className="galaxy-nebula galaxy-nebula-2" />
      <div className="galaxy-nebula galaxy-nebula-3" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
