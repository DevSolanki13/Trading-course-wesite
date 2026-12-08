"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface LiveCandle {
  open: number; // normalized 0..1 relative progress
  close: number;
  high: number;
  low: number;
}

const VISIBLE_CANDLES = 52;
const CANDLE_INTERVAL_MS = 2800;
const INTRO_DURATION_MS = 4200;

// Deterministic zig-zag OHLC pattern (bullish rallies + pullbacks) that repeats seamlessly.
const PATTERN_DELTAS = [
  0.032, 0.044, -0.015, 0.048, 0.036, -0.018, 0.052, 0.039, 0.022, -0.028, -0.034, -0.02, -0.022,
  0.015, 0.028, 0.05, 0.024, -0.019, 0.042, 0.035, -0.014, 0.046, 0.029, -0.029, -0.038, -0.017,
  -0.018, 0.023,
];

function createStepDelta(index: number): number {
  return PATTERN_DELTAS[index % PATTERN_DELTAS.length];
}

export function HeroShowcase({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };

    resize();

    // Seed historical completed candles in relative price units.
    const candles: LiveCandle[] = [];
    let cursor = 0;
    let stepIndex = 0;
    for (let i = 0; i < VISIBLE_CANDLES + 4; i += 1) {
      const delta = createStepDelta(stepIndex);
      stepIndex += 1;
      const open = cursor;
      const close = open + delta;
      const wickUp = 0.012 + ((i * 7) % 15) * 0.0016;
      const wickDown = 0.012 + ((i * 11 + 3) % 17) * 0.0016;
      candles.push({
        open,
        close,
        high: Math.max(open, close) + wickUp,
        low: Math.min(open, close) - wickDown,
      });
      cursor = close;
    }

    let currentOpen = cursor;
    let currentDelta = createStepDelta(stepIndex);
    stepIndex += 1;
    let liveHigh = currentOpen;
    let liveLow = currentOpen;
    let lastCycle = 0;
    const startTime = performance.now();
    let rafId = 0;

    const getPalette = () => {
      const styles = window.getComputedStyle(canvas);
      const up = styles.getPropertyValue("--accent").trim() || "#60a5fa";
      const down = styles.getPropertyValue("--hero-orange").trim() || "#f97316";
      const line = styles.getPropertyValue("--muted").trim() || "#9ca3af";
      return { up, down, line };
    };

    const draw = (now: number) => {
      const elapsed = reducedMotion ? INTRO_DURATION_MS : now - startTime;
      const inIntro = !reducedMotion && elapsed < INTRO_DURATION_MS;
      const liveElapsed = Math.max(0, elapsed - INTRO_DURATION_MS);

      const cycle = Math.floor(liveElapsed / CANDLE_INTERVAL_MS);
      const phase = reducedMotion
        ? 0.85
        : inIntro
          ? 0
          : (liveElapsed % CANDLE_INTERVAL_MS) / CANDLE_INTERVAL_MS;

      while (cycle > lastCycle) {
        const finalClose = currentOpen + currentDelta;
        candles.push({
          open: currentOpen,
          close: finalClose,
          high: Math.max(liveHigh, currentOpen, finalClose),
          low: Math.min(liveLow, currentOpen, finalClose),
        });
        if (candles.length > VISIBLE_CANDLES + 6) candles.shift();

        currentOpen = finalClose;
        currentDelta = createStepDelta(stepIndex);
        stepIndex += 1;
        liveHigh = currentOpen;
        liveLow = currentOpen;
        lastCycle += 1;
      }

      // Smooth real-time tick curve for the active forming candle
      const smoothProgress = 1 - Math.pow(1 - phase, 2.2);
      const microTick =
        reducedMotion || inIntro
          ? 0
          : Math.sin(phase * Math.PI * 5) * 0.011 * (1 - phase * 0.6) +
            Math.cos(phase * Math.PI * 3) * 0.006;
      const liveClose = currentOpen + currentDelta * smoothProgress + microTick;
      liveHigh = Math.max(liveHigh, currentOpen, liveClose);
      liveLow = Math.min(liveLow, currentOpen, liveClose);

      const { up, down, line } = getPalette();

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const slotWidth = width / VISIBLE_CANDLES;
      const bodyWidth = Math.max(5, Math.min(12, slotWidth * 0.46));

      // Keep the active candle at ~90% width so the live tip and price line stay inside the fade mask
      const visibleSlice = candles.slice(-(VISIBLE_CANDLES - 5));
      const allValues = [...visibleSlice.flatMap((c) => [c.low, c.high]), liveLow, liveHigh];
      const minVal = Math.min(...allValues);
      const maxVal = Math.max(...allValues);
      const range = Math.max(0.25, maxVal - minVal);
      const topPad = height * 0.1;
      const usableHeight = height * 0.82;

      const toY = (val: number) => topPad + (1 - (val - minVal) / range) * usableHeight;

      const introEase = inIntro ? 1 - Math.pow(1 - elapsed / INTRO_DURATION_MS, 1.35) : 1;
      const revealExact = inIntro ? introEase * visibleSlice.length : visibleSlice.length;
      const revealedFull = Math.floor(revealExact);
      const revealPartial = revealExact - revealedFull;

      let tipX = 0.5 * slotWidth;
      let tipY = visibleSlice.length ? toY(visibleSlice[0].open) : toY(currentOpen);
      let tipColor = up;

      // Subtle close-price trend line
      ctx.beginPath();
      const trendLimit = inIntro
        ? Math.min(visibleSlice.length, revealedFull + 1)
        : visibleSlice.length;
      for (let idx = 0; idx < trendLimit; idx += 1) {
        const c = visibleSlice[idx];
        const cx = (idx - phase + 0.5) * slotWidth;
        const frac = inIntro && idx === revealedFull ? revealPartial : 1;
        const cy = toY(c.open + (c.close - c.open) * frac);
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
        tipX = cx;
        tipY = cy;
      }

      if (!inIntro) {
        tipX = (visibleSlice.length - phase + 0.5) * slotWidth;
        tipY = toY(liveClose);
        ctx.lineTo(tipX, tipY);
      }

      ctx.strokeStyle = up;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Completed (and intro-sweeping) candles
      ctx.globalAlpha = 1;
      const drawCount = inIntro
        ? Math.min(visibleSlice.length, revealedFull + 1)
        : visibleSlice.length;
      for (let i = 0; i < drawCount; i += 1) {
        const c = visibleSlice[i];
        const cx = (i - phase + 0.5) * slotWidth;
        const frac = inIntro && i === revealedFull ? revealPartial : 1;
        const shownClose = c.open + (c.close - c.open) * frac;
        const shownHigh = c.open + (c.high - c.open) * frac;
        const shownLow = c.open + (c.low - c.open) * frac;

        const isUp = shownClose >= c.open;
        const color = isUp ? up : down;
        if (inIntro) tipColor = color;

        const yHigh = toY(Math.max(shownHigh, c.open, shownClose));
        const yLow = toY(Math.min(shownLow, c.open, shownClose));
        const yOpen = toY(c.open);
        const yClose = toY(shownClose);
        const rectTop = Math.min(yOpen, yClose);
        const rectH = Math.max(3, Math.abs(yClose - yOpen));

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, yHigh);
        ctx.lineTo(cx, yLow);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.fillRect(cx - bodyWidth / 2, rectTop, bodyWidth, rectH);
      }

      // Live active forming candle after intro sweep completes
      if (!inIntro) {
        const activeColor = liveClose >= currentOpen ? up : down;
        tipColor = activeColor;
        const yActiveHigh = toY(liveHigh);
        const yActiveLow = toY(liveLow);
        const yActiveOpen = toY(currentOpen);
        const activeTop = Math.min(yActiveOpen, tipY);
        const activeH = Math.max(3, Math.abs(tipY - yActiveOpen));

        ctx.strokeStyle = activeColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tipX, yActiveHigh);
        ctx.lineTo(tipX, yActiveLow);
        ctx.stroke();

        ctx.fillStyle = activeColor;
        ctx.fillRect(tipX - bodyWidth / 2, activeTop, bodyWidth, activeH);
      }

      // Subtle dashed live price level + pulsing tip dot
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = line;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, tipY);
      ctx.lineTo(width, tipY);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = tipColor;
      ctx.fill();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(canvas);

    draw(startTime);

    return () => {
      resizeObserver?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <section className={`hero-showcase ${className}`.trim()} aria-labelledby="landing-title">
      <div className="hero-layer hero-showcase-aura" aria-hidden="true" />
      <div className="hero-floor" aria-hidden="true" />
      <div className="hero-candles-viewport" aria-hidden="true">
        <canvas ref={canvasRef} className="hero-candles-canvas" />
      </div>
      {children}
    </section>
  );
}
