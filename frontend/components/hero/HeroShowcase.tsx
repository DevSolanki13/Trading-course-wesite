"use client";

import Lenis from "lenis";
import { useEffect, useRef, type ReactNode } from "react";

interface OhlcBar {
  o: number;
  c: number;
  h: number;
  l: number;
  bear?: boolean;
}

interface ChartCallout {
  t: number;
  badge: string;
  detail?: string;
  kind: "loss" | "buy" | "profit";
  minP: number;
  stem: number;
  mobileStem: number;
  below?: boolean;
}

const STORY_BARS = 72;
const LIVE_CANDLE_MS = 2200;
const BASE_PRICE = 24180;
const PRICE_STEP = 12.5;

const clamp = (val: number, min = 0, max = 1) => Math.min(max, Math.max(min, val));
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const windowFade = (a: number, b: number, c: number, d: number, p: number) =>
  smoothstep(a, b, p) * (1 - smoothstep(c, d, p));

const parseRgb = (color: string): [number, number, number] => {
  const s = color.trim();
  if (s.startsWith("#")) {
    const hex = s.length === 4 ? `${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}` : s.slice(1, 7);
    const n = Number.parseInt(hex, 16);
    if (!Number.isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const match = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
  return [59, 130, 246];
};

const mixColor = (from: string, to: string, t: number): string => {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const [r1, g1, b1] = parseRgb(from);
  const [r2, g2, b2] = parseRgb(to);
  return `rgb(${Math.round(r1 + (r2 - r1) * t)}, ${Math.round(g1 + (g2 - g1) * t)}, ${Math.round(b1 + (b2 - b1) * t)})`;
};

function buildStoryBars(): OhlcBar[] {
  let seed = 29;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  // Exact path from user's yellow reference curve (edge-to-edge swings + double-dip shakeout at 61% -> 4-wave climb to 96%)
  const legProfile = [
    // Opening uptick (0..2): 68 -> 78
    4.2, 3.8, 2.0,
    // Selloff with 2 small dead-cat bounces down to valley ~14 (3..17)
    -8.2, -9.4, -5.8, 3.4, -7.8, -8.4, -5.2, 3.2, 2.4, -6.8, -6.2, -5.4, -4.8, -3.2, -2.0,
    // Wide multi-bottom accumulation + deep 61% higher-low shakeout before real rally (18..43)
    4.2, 3.6, 2.8, -4.4, 3.8, 2.9, 1.8, -6.2, -6.8, -4.9, 4.4, 1.8, -4.6, 4.6, 5.2, 3.8, -2.9, 4.4,
    4.1, 2.8, -4.8, -5.4, -4.9, -4.2, -3.6, -2.1,
    // 4-step breakout waves with clear pullbacks up to top-right peak ~96.7 & closing bounce (44..71)
    4.8,
    4.2, 3.9, -2.8, 4.6, 4.9, 5.4, 3.8, -3.4, -2.2, 6.4, 7.2, 6.8, 6.2, 6.5, 5.8, -5.2, -4.6, 4.9,
    5.4, 4.8, 5.2, 4.6, 4.4, 4.1, -6.8, -3.4, 5.6,
  ];

  const bars: OhlcBar[] = [];
  let prevClose = 68;

  for (let i = 0; i < STORY_BARS; i += 1) {
    const t = i / (STORY_BARS - 1);
    const rawStep = legProfile[i] ?? 1.5;
    const isHammer = i === 17 || i === 27 || i === 43 || i === 61;
    const isShooting = i === 2 || i === 20 || i === 37 || i === 51 || i === 68;
    const isDoji = !isHammer && !isShooting && Math.abs(rawStep) < 2.2;
    const isImpulse = Math.abs(rawStep) > 6.1;

    const open = clamp(prevClose + (i > 0 ? (rand() - 0.5) * 0.65 : 0), 12, 97);
    const close = clamp(open + rawStep + (rand() - 0.5) * 0.8, 12, 97);
    const bodyMax = Math.max(open, close);
    const bodyMin = Math.min(open, close);

    const upperWick = isShooting
      ? 5.6 + rand() * 4.4
      : isHammer
        ? 0.6 + rand() * 1.6
        : isDoji
          ? 3.8 + rand() * 5.2
          : isImpulse
            ? 0.5 + rand() * 2.1
            : 1.1 + rand() * (t < 0.35 ? 6.0 : 4.2);
    const lowerWick = isHammer
      ? 6.2 + rand() * 4.8
      : isShooting
        ? 0.6 + rand() * 1.6
        : isDoji
          ? 3.8 + rand() * 5.2
          : isImpulse
            ? 0.5 + rand() * 2.1
            : 1.1 + rand() * (t > 0.35 ? 5.8 : 3.8);

    bars.push({
      o: open,
      c: close,
      h: Math.min(99, bodyMax + upperWick),
      l: Math.max(6, bodyMin - lowerWick),
      bear: i >= 3 && i < 18,
    });
    prevClose = close;
  }

  return bars;
}

const STORY_CANDLES = buildStoryBars();

// Spacious 3-phase execution markers matching each Act's color and lifecycle:
// Act 1 (Losing - Crimson) -> Act 2 (Learning - Blue) -> Act 3A (Profit Climb - Orange) -> Act 3B (Delayed Cutout Reveal)
const CHART_CALLOUTS: ChartCallout[] = [
  { t: 0.09, badge: "▼ SELL", detail: "LOSS", kind: "loss", minP: 0.08, stem: 26, mobileStem: 22 },
  { t: 0.21, badge: "▼ SELL", detail: "LOSS", kind: "loss", minP: 0.17, stem: 24, mobileStem: 20 },
  {
    t: 0.38,
    badge: "▲ BUY",
    detail: "READ CHART",
    kind: "buy",
    minP: 0.36,
    stem: 28,
    mobileStem: 22,
  },
  {
    t: 0.49,
    badge: "▲ BUY",
    detail: "MANAGE RISK",
    kind: "buy",
    minP: 0.46,
    stem: 22,
    mobileStem: 20,
    below: true,
  },
  {
    t: 0.6,
    badge: "▲ BUY",
    detail: "CONSISTENCY",
    kind: "buy",
    minP: 0.54,
    stem: 28,
    mobileStem: 24,
  },
  { t: 0.68, badge: "▲", detail: "+2.1%", kind: "profit", minP: 0.64, stem: 24, mobileStem: 20 },
  {
    t: 0.75,
    badge: "▲",
    detail: "+5.4%",
    kind: "profit",
    minP: 0.7,
    stem: 22,
    mobileStem: 18,
    below: true,
  },
  {
    t: 0.84,
    badge: "▲",
    detail: "+14.8%",
    kind: "profit",
    minP: 0.78,
    stem: 24,
    mobileStem: 20,
    below: true,
  },
];

// Real orderflow progress curve inside each forming candle (sweeps opposite wick -> surges -> settles)
const TICK_STEPS = [
  0, -0.22, -0.36, -0.15, 0.16, 0.44, 0.31, 0.64, 0.95, 1.18, 0.86, 1.09, 0.92, 1.06, 0.98, 1.0,
];

export function HeroShowcase({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const markerCanvasRef = useRef<HTMLCanvasElement>(null);
  const lenisRef = useRef<Lenis | null>(null);

  const skipIntroToCourses = () => {
    const courses = document.getElementById("courses");
    if (courses) {
      if (lenisRef.current) {
        lenisRef.current.scrollTo(courses, { offset: -84, duration: 1.1 });
      } else {
        courses.scrollIntoView({ behavior: "smooth" });
      }
      return;
    }
    const track = trackRef.current;
    if (track) {
      window.scrollTo({ top: track.offsetTop + track.offsetHeight, behavior: "smooth" });
    }
  };

  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const markerCanvas = markerCanvasRef.current;
    if (!track || !stage || !canvas || typeof window === "undefined") return;

    const ctx = canvas.getContext("2d");
    const markerCtx = markerCanvas?.getContext("2d") ?? null;
    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const act0El = stage.querySelector<HTMLElement>("[data-story-act='0']");
    const act1El = stage.querySelector<HTMLElement>("[data-story-act='1']");
    const act2El = stage.querySelector<HTMLElement>("[data-story-act='2']");
    const act3El = stage.querySelector<HTMLElement>("[data-story-act='3']");
    const carEl = stage.querySelector<HTMLElement>("[data-story-car]");
    const ctaEl = stage.querySelector<HTMLElement>("[data-story-cta]");
    const hintEl = stage.querySelector<HTMLElement>("[data-story-hint]");

    let width = 1;
    let height = 1;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.round(width * dpr);
      const ch = Math.round(height * dpr);
      canvas.width = cw;
      canvas.height = ch;
      if (markerCanvas) {
        markerCanvas.width = cw;
        markerCanvas.height = ch;
      }
    };
    resize();

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(canvas);

    const lenis =
      !reducedMotion && typeof window.matchMedia === "function"
        ? new Lenis({
            lerp: 0.085,
            smoothWheel: true,
            anchors: { offset: -84 },
          })
        : null;
    lenisRef.current = lenis;

    let targetP = reducedMotion ? 1 : 0;
    let currentP = reducedMotion ? 1 : 0;
    let headerShown: boolean | null = null;

    const emitHeaderState = (visible: boolean) => {
      if (headerShown === visible) return;
      headerShown = visible;
      window.dispatchEvent(new CustomEvent("hero-story-header", { detail: { visible } }));
    };

    const updateTarget = () => {
      if (reducedMotion) {
        targetP = 1;
        return;
      }
      const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
      const raw = -track.getBoundingClientRect().top / maxScroll;
      targetP = clamp(raw);
    };
    updateTarget();

    window.addEventListener("scroll", updateTarget, { passive: true });
    lenis?.on("scroll", updateTarget);

    // Live TradingView engine: seeded cleanly from bars 0..70 so p=0.92 handoff has zero column jump
    const liveQueue: OhlcBar[] = STORY_CANDLES.slice(0, STORY_BARS - 1);
    let liveStepIdx = 0;
    let liveActiveOpen = STORY_CANDLES[STORY_BARS - 2].c;
    let liveActiveDelta = STORY_CANDLES[STORY_BARS - 1].c - STORY_CANDLES[STORY_BARS - 2].c;
    let liveActiveHigh = liveActiveOpen;
    let liveActiveLow = liveActiveOpen;
    let liveTrendDir: 1 | -1 = -1;
    let liveTargetLevel = 20;
    let liveRegimeLeft = 22;
    let liveStartMs = 0;
    let liveLastCycle = 0;
    let wasLive = false;

    const pickNextLiveDelta = (price: number) => {
      const hitTarget =
        (liveTrendDir === -1 && price <= liveTargetLevel) ||
        (liveTrendDir === 1 && price >= liveTargetLevel);
      if (hitTarget || liveRegimeLeft <= 0) {
        liveTrendDir = liveTrendDir === 1 ? -1 : 1;
        liveTargetLevel = liveTrendDir === -1 ? 14 + Math.random() * 18 : 68 + Math.random() * 22;
        liveRegimeLeft = 18 + Math.floor(Math.random() * 10);
      } else {
        liveRegimeLeft -= 1;
      }

      const isPullback = Math.random() < 0.28;
      const mag = isPullback ? 1.8 + Math.random() * 3.0 : 4.2 + Math.random() * 5.6;
      const dir = isPullback ? -liveTrendDir : liveTrendDir;
      return dir * mag;
    };

    const getPalette = () => {
      const styles = window.getComputedStyle(stage);
      const isLight = document.documentElement.dataset.theme === "light";
      const up = styles.getPropertyValue("--accent").trim() || (isLight ? "#172554" : "#60a5fa");
      const buyTag =
        styles.getPropertyValue("--hero-blue").trim() || (isLight ? "#1d4ed8" : "#3b82f6");
      const buyText = isLight ? "#1d4ed8" : "#60a5fa";
      const down =
        styles.getPropertyValue("--hero-orange").trim() || (isLight ? "#ea580c" : "#f97316");
      const profitTag = down;
      const profitText = isLight ? "#ea580c" : "#fb923c";
      const bear = isLight ? "#dc2626" : "#ef4444";
      const storyUp = isLight ? "#059669" : "#10b981";
      const lossText = isLight ? "#dc2626" : "#f87171";
      const pillBg = isLight ? "#ffffff" : "#16191e";
      return {
        up,
        storyUp,
        buyTag,
        buyText,
        profitTag,
        profitText,
        down,
        bear,
        lossText,
        pillBg,
        isLight,
      };
    };

    const drawSharpCandle = (
      x: number,
      candleW: number,
      yOpen: number,
      yClose: number,
      yHigh: number,
      yLow: number,
      color: string,
    ) => {
      if (!ctx) return;
      const wickX = Math.round(x) + 0.5;
      const bodyLeft = Math.round(x - candleW / 2);
      const bodyW = Math.max(4, Math.round(candleW));
      const bodyTop = Math.round(Math.min(yOpen, yClose));
      const bodyH = Math.max(1.5, Math.round(Math.abs(yClose - yOpen)));

      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;

      ctx.beginPath();
      ctx.moveTo(wickX, Math.round(yHigh));
      ctx.lineTo(wickX, Math.round(yLow));
      ctx.stroke();

      ctx.fillRect(bodyLeft, bodyTop, bodyW, bodyH);
    };

    const drawPriceTag = (
      y: number,
      priceVal: number,
      color: string,
      alpha: number,
      countdownSec?: string,
    ) => {
      if (!ctx || width < 480) return;
      const lineY = Math.round(y) + 0.5;
      const formatted = (BASE_PRICE + priceVal * PRICE_STEP).toFixed(1);
      ctx.save();
      ctx.font = "700 11px var(--mono, monospace)";
      const tagW = Math.max(ctx.measureText(formatted).width + 14, countdownSec ? 54 : 0);
      const tagH = countdownSec ? 32 : 20;
      const tagX = width - tagW - 8;

      ctx.globalAlpha = alpha * 0.55;
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, lineY);
      ctx.lineTo(tagX, lineY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.globalAlpha = alpha * 0.92;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(tagX, lineY - 10, tagW, tagH, 4);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.fillText(formatted, tagX + tagW / 2, lineY + 3.5);
      if (countdownSec) {
        ctx.font = "600 9.5px var(--mono, monospace)";
        ctx.globalAlpha = alpha * 0.85;
        ctx.fillText(countdownSec, tagX + tagW / 2, lineY + 16);
      }
      ctx.restore();
    };

    const drawCandles = (p: number, now: number) => {
      if (!ctx) return;
      const { up, storyUp, buyTag, buyText, profitTag, profitText, down, bear, lossText, pillBg } =
        getPalette();
      const brandMix = reducedMotion ? 1 : smoothstep(0.78, 0.92, p);
      const candleUp = mixColor(storyUp, up, brandMix);
      const candleDown = mixColor(bear, down, brandMix);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (markerCtx) {
        markerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        markerCtx.clearRect(0, 0, width, height);
      }

      const isMobile = width < 640;
      const visibleSlots = isMobile ? 38 : STORY_BARS;
      const leftPad = width < 480 ? 0.025 : 0.015;
      const rightEdge = width < 480 ? 0.97 : 0.96;
      const candleW = Math.max(
        isMobile ? 5 : 4,
        ((width * (rightEdge - leftPad)) / visibleSlots) * (isMobile ? 0.52 : 0.54),
      );
      const toX = (slotIdx: number) =>
        width * leftPad + width * (rightEdge - leftPad) * (slotIdx / (visibleSlots - 1));
      const toY = (v: number) =>
        isMobile
          ? height * 0.74 - (v / 100) * height * 0.46
          : height * 0.9 - (v / 100) * height * 0.78;

      const isLiveMode = !reducedMotion && p >= 0.92;
      if (isLiveMode && !wasLive) {
        wasLive = true;
        liveStartMs = now;
        liveLastCycle = 0;
      } else if (!isLiveMode && wasLive) {
        wasLive = false;
        liveQueue.splice(0, liveQueue.length, ...STORY_CANDLES.slice(0, STORY_BARS - 1));
        liveActiveOpen = STORY_CANDLES[STORY_BARS - 2].c;
        liveStepIdx = 0;
        liveActiveDelta = STORY_CANDLES[STORY_BARS - 1].c - STORY_CANDLES[STORY_BARS - 2].c;
        liveActiveHigh = liveActiveOpen;
        liveActiveLow = liveActiveOpen;
        liveTrendDir = -1;
        liveTargetLevel = 20;
        liveRegimeLeft = 22;
      }

      if (!isLiveMode) {
        const reveal = clamp(p / 0.92) * (STORY_BARS - 2);
        if (reveal <= 0.05) return;

        const bgAlphaFactor = 1 - 0.68 * smoothstep(0.8, 0.92, p);
        const maxIdx = Math.min(STORY_BARS - 1, Math.floor(reveal));
        const viewStart = isMobile ? Math.max(0, maxIdx - (visibleSlots - 2)) : 0;
        let activePrice = STORY_CANDLES[0].c;
        let activeColor = candleUp;

        ctx.save();
        ctx.globalAlpha = 0.92 * bgAlphaFactor;
        for (let i = viewStart; i <= maxIdx; i += 1) {
          const bar = STORY_CANDLES[i];
          const isTip = i === maxIdx;
          const part = isTip ? clamp(reveal - i) : 1;
          let curClose = bar.c;
          let curHigh = bar.h;
          let curLow = bar.l;

          if (isTip) {
            const isBull = bar.c >= bar.o;
            if (part < 0.28) {
              // Probe opposite wick first (real liquidity test)
              const t0 = part / 0.28;
              const probe = isBull ? bar.l : bar.h;
              const wave = Math.sin(t0 * Math.PI);
              curClose = bar.o + (probe - bar.o) * wave;
              curHigh = Math.max(bar.o, curClose);
              curLow = Math.min(bar.o, curClose);
            } else if (part < 0.78) {
              // Reverse and sweep across full candle body to target extreme
              const t1 = (part - 0.28) / 0.5;
              const extreme = isBull ? bar.h : bar.l;
              curClose = bar.o + (extreme - bar.o) * t1;
              curHigh = isBull ? Math.max(bar.o, curClose) : bar.h;
              curLow = isBull ? bar.l : Math.min(bar.o, curClose);
            } else {
              // Final pullback settle to real candle close
              const t2 = (part - 0.78) / 0.22;
              const extreme = isBull ? bar.h : bar.l;
              curClose = extreme + (bar.c - extreme) * t2;
              curHigh = bar.h;
              curLow = bar.l;
            }
          }
          const col = curClose >= bar.o ? candleUp : candleDown;

          drawSharpCandle(
            toX(i - viewStart),
            candleW,
            toY(bar.o),
            toY(curClose),
            toY(curHigh),
            toY(curLow),
            col,
          );
          if (isTip) {
            activePrice = curClose;
            activeColor = col;
          }
        }
        ctx.restore();

        drawPriceTag(toY(activePrice), activePrice, activeColor, 0.85 * bgAlphaFactor);

        const mCtx = markerCtx ?? ctx;
        const isNarrow = width < 640;
        const safeTop = isNarrow ? height * 0.34 : height * 0.43;
        const safeBottom = height - (isNarrow ? 90 : 56);

        for (let mIdx = 0; mIdx < CHART_CALLOUTS.length; mIdx += 1) {
          const callout = CHART_CALLOUTS[mIdx];
          const i = Math.round(callout.t * (STORY_BARS - 1));
          if (reveal < i || i < viewStart || p < callout.minP) continue;

          const pAppear = callout.minP > 0 ? clamp((p - callout.minP) / 0.045) : 1;
          const appear = clamp((reveal - i) / 2.2) * pAppear;
          const easeAppear = 1 - Math.pow(1 - appear, 3);
          const fadeOut =
            callout.kind === "loss"
              ? 1 - smoothstep(0.22, 0.29, p)
              : callout.kind === "buy"
                ? 1 - smoothstep(0.56, 0.63, p)
                : 1 - smoothstep(0.86, 0.92, p);
          if (fadeOut <= 0.01) continue;

          const bar = STORY_CANDLES[i];
          const x = toX(i - viewStart);
          const candleRefY = callout.below ? toY(bar.l) : toY(bar.h);
          const anchorY = callout.below ? candleRefY + 6 : candleRefY - 6;
          const stem = isNarrow ? callout.mobileStem : callout.stem;
          const accentColor =
            callout.kind === "loss" ? bear : callout.kind === "profit" ? profitTag : buyTag;

          mCtx.save();
          mCtx.globalAlpha = easeAppear * fadeOut;

          mCtx.save();
          mCtx.strokeStyle = accentColor;
          mCtx.globalAlpha = easeAppear * fadeOut * 0.62;
          mCtx.lineWidth = 1.2;
          mCtx.setLineDash([3, 3]);
          mCtx.beginPath();
          mCtx.moveTo(x - 18, Math.round(candleRefY) + 0.5);
          mCtx.lineTo(x + 18, Math.round(candleRefY) + 0.5);
          mCtx.stroke();
          mCtx.restore();

          if (appear < 0.95) {
            mCtx.save();
            mCtx.strokeStyle = accentColor;
            mCtx.globalAlpha = (1 - appear) * fadeOut * 0.72;
            mCtx.lineWidth = 1.6;
            mCtx.beginPath();
            mCtx.arc(x, candleRefY, 4 + appear * 15, 0, Math.PI * 2);
            mCtx.stroke();
            mCtx.restore();
          }

          const pillH = isNarrow ? 24 : 29;
          const badgeFont = isNarrow
            ? "800 10px var(--body, system-ui, sans-serif)"
            : "800 11.5px var(--body, system-ui, sans-serif)";
          const detailFont = isNarrow
            ? "700 9.5px var(--body, system-ui, sans-serif)"
            : "700 11px var(--body, system-ui, sans-serif)";

          mCtx.font = badgeFont;
          const badgePad = isNarrow ? 13 : 17;
          const badgeW = Math.ceil(mCtx.measureText(callout.badge).width + badgePad);

          let detailW = 0;
          if (callout.detail) {
            mCtx.font = detailFont;
            detailW = Math.ceil(mCtx.measureText(callout.detail).width + (isNarrow ? 11 : 15));
          }
          const pillW = badgeW + detailW;

          const pillX = Math.round(clamp(x - pillW / 2, 10, width - pillW - 10));
          const rawPillY = callout.below
            ? anchorY + stem * easeAppear
            : anchorY - stem * easeAppear - pillH;
          const pillY = Math.round(clamp(rawPillY, safeTop, Math.max(safeTop, safeBottom - pillH)));
          const stemEndY = callout.below ? pillY : pillY + pillH;

          mCtx.strokeStyle = accentColor;
          mCtx.lineWidth = 1.8;
          mCtx.beginPath();
          mCtx.moveTo(x, anchorY);
          mCtx.lineTo(x, stemEndY);
          mCtx.stroke();

          mCtx.fillStyle = accentColor;
          mCtx.beginPath();
          mCtx.arc(x, candleRefY, isNarrow ? 3.2 : 4, 0, Math.PI * 2);
          mCtx.fill();
          mCtx.strokeStyle = pillBg;
          mCtx.lineWidth = 1.5;
          mCtx.stroke();

          mCtx.save();
          mCtx.shadowColor = "rgba(0, 0, 0, 0.3)";
          mCtx.shadowBlur = 9;
          mCtx.shadowOffsetY = 4;
          mCtx.beginPath();
          mCtx.roundRect(pillX, pillY, pillW, pillH, 6);
          mCtx.fillStyle = pillBg;
          mCtx.fill();
          mCtx.restore();

          if (callout.detail) {
            mCtx.save();
            mCtx.beginPath();
            mCtx.roundRect(pillX, pillY, pillW, pillH, 6);
            mCtx.clip();
            mCtx.fillStyle = accentColor;
            mCtx.fillRect(pillX, pillY, badgeW, pillH);
            mCtx.restore();

            mCtx.strokeStyle = accentColor;
            mCtx.lineWidth = 1.4;
            mCtx.beginPath();
            mCtx.roundRect(pillX, pillY, pillW, pillH, 6);
            mCtx.stroke();

            mCtx.textAlign = "center";
            mCtx.textBaseline = "middle";
            mCtx.font = badgeFont;
            mCtx.fillStyle = "#ffffff";
            mCtx.fillText(callout.badge, pillX + badgeW / 2, pillY + pillH / 2 + 0.5);

            mCtx.font = detailFont;
            mCtx.fillStyle =
              callout.kind === "loss" ? lossText : callout.kind === "profit" ? profitText : buyText;
            mCtx.fillText(callout.detail, pillX + badgeW + detailW / 2, pillY + pillH / 2 + 0.5);
          }
          mCtx.restore();
        }
        return;
      }

      // Authentic TradingView live tick mode (stationary history + live active candle ticking)
      const elapsed = now - liveStartMs;
      const cycle = Math.floor(elapsed / LIVE_CANDLE_MS);
      const phase = (elapsed % LIVE_CANDLE_MS) / LIVE_CANDLE_MS;

      while (cycle > liveLastCycle) {
        const finalClose = clamp(liveActiveOpen + liveActiveDelta, 12, 93);
        liveQueue.push({
          o: liveActiveOpen,
          c: finalClose,
          h: Math.max(liveActiveHigh, liveActiveOpen, finalClose),
          l: Math.min(liveActiveLow, liveActiveOpen, finalClose),
        });
        if (liveQueue.length > STORY_BARS + 8) liveQueue.shift();

        liveActiveOpen = finalClose;
        liveStepIdx += 1;
        liveActiveDelta = pickNextLiveDelta(liveActiveOpen);
        liveActiveHigh = liveActiveOpen;
        liveActiveLow = liveActiveOpen;
        liveLastCycle += 1;
      }

      // Stepped discrete orderflow ticks: open -> test opposite wick -> push -> overshoot wick -> close settle
      const tickSlot = Math.min(TICK_STEPS.length - 1, Math.floor(phase * TICK_STEPS.length));
      const tickNext = Math.min(TICK_STEPS.length - 1, tickSlot + 1);
      const tickFrac = phase * TICK_STEPS.length - tickSlot;
      const tickVal =
        TICK_STEPS[tickSlot] + (TICK_STEPS[tickNext] - TICK_STEPS[tickSlot]) * tickFrac;
      const wickJitter =
        ((liveStepIdx * 7 + tickSlot * 3) % 5 === 0 ? -0.45 : 0.32) * (1 - phase * 0.4);
      const liveClose = clamp(liveActiveOpen + liveActiveDelta * tickVal + wickJitter, 10, 95);
      liveActiveHigh = Math.max(liveActiveHigh, liveActiveOpen, liveClose);
      liveActiveLow = Math.min(liveActiveLow, liveActiveOpen, liveClose);
      const secLeft = Math.max(0, Math.ceil((LIVE_CANDLE_MS - (elapsed % LIVE_CANDLE_MS)) / 1000));
      const countdown = `00:0${secLeft}`;

      const slice = liveQueue.slice(-(visibleSlots - 1));

      ctx.save();
      ctx.globalAlpha = 0.3;
      for (let i = 0; i < slice.length; i += 1) {
        const b = slice[i];
        drawSharpCandle(
          toX(i),
          candleW,
          toY(b.o),
          toY(b.c),
          toY(b.h),
          toY(b.l),
          b.c >= b.o ? candleUp : candleDown,
        );
      }

      const activeX = toX(slice.length);
      const activeY = toY(liveClose);
      const activeColor = liveClose >= liveActiveOpen ? candleUp : candleDown;

      drawSharpCandle(
        activeX,
        candleW,
        toY(liveActiveOpen),
        activeY,
        toY(liveActiveHigh),
        toY(liveActiveLow),
        activeColor,
      );
      ctx.restore();

      drawPriceTag(activeY, liveClose, activeColor, 0.78, countdown);
    };

    const updateDom = (p: number) => {
      const a0 = reducedMotion ? 0 : 1 - smoothstep(0.004, 0.032, p);
      const a1 = reducedMotion ? 0 : windowFade(0.015, 0.06, 0.22, 0.29, p);
      const a2 = reducedMotion ? 0 : windowFade(0.3, 0.37, 0.56, 0.63, p);
      const a3 = reducedMotion ? 1 : smoothstep(0.77, 0.88, p);
      const carReveal = reducedMotion ? 1 : smoothstep(0.78, 0.89, p);
      const carWarmth = reducedMotion ? 1 : smoothstep(0.78, 0.91, p);

      if (act0El) {
        const exitShift = reducedMotion ? 0 : (1 - a0) * -16;
        act0El.style.opacity = String(a0);
        act0El.style.transform = `translate3d(0, calc(-50% + ${exitShift}px), 0)`;
        act0El.setAttribute("aria-hidden", a0 <= 0.05 ? "true" : "false");
      }

      if (act1El) {
        const distress = reducedMotion ? 0 : smoothstep(0.05, 0.26, p);
        const sinkY = reducedMotion ? 0 : distress * 96;
        const tilt = reducedMotion ? 0 : distress * -3.6;
        const jitter = reducedMotion ? 0 : Math.sin(p * 140) * smoothstep(0.08, 0.24, p);
        act1El.style.opacity = String(a1);
        act1El.style.setProperty("--distress", distress.toFixed(3));
        act1El.style.setProperty("--lose-jitter", jitter.toFixed(3));
        act1El.style.transform = `translate3d(0, ${sinkY}px, 0) scale(${1 - 0.08 * distress}) rotate(${tilt}deg)`;
        act1El.setAttribute("aria-hidden", a1 <= 0.05 ? "true" : "false");
      }
      if (act2El) {
        const clarity = reducedMotion ? 1 : smoothstep(0.3, 0.43, p);
        const tracking = reducedMotion ? -0.015 : 0.08 * (1 - clarity) - 0.015;
        const blurPx = reducedMotion ? 0 : (1 - clarity) * 6;
        act2El.style.opacity = String(a2);
        act2El.style.letterSpacing = `${tracking}em`;
        act2El.style.filter = blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : "none";
        act2El.style.transform = `translate3d(0, ${(1 - a2) * 20}px, 0) scale(${0.95 + 0.05 * clarity})`;
        act2El.setAttribute("aria-hidden", a2 <= 0.05 ? "true" : "false");
      }
      if (act3El) {
        const breakout = reducedMotion ? 1 : smoothstep(0.75, 0.88, p);
        const punchScale = 0.82 + 0.18 * breakout;
        act3El.style.opacity = String(a3);
        act3El.style.transform = `translate3d(0, ${(1 - breakout) * 145}px, 0) scale(${punchScale})`;
      }
      if (carEl) {
        const riseProgress = reducedMotion ? 1 : smoothstep(0.76, 0.89, p);
        carEl.style.opacity = String(carReveal);
        carEl.style.filter = `grayscale(${1 - carWarmth}) brightness(${0.36 + 0.64 * carWarmth})`;
        carEl.style.transform = `translate3d(0, ${(1 - riseProgress) * window.innerHeight * 0.34}px, 0) scale(${0.92 + 0.08 * carWarmth})`;
      }

      const ctaAlpha = reducedMotion ? 1 : smoothstep(0.84, 0.91, p);
      if (ctaEl) {
        const ctaVisible = reducedMotion || ctaAlpha > 0.02;
        ctaEl.style.opacity = String(ctaAlpha);
        ctaEl.style.visibility = ctaVisible ? "visible" : "hidden";
        ctaEl.style.pointerEvents = reducedMotion || ctaAlpha > 0.35 ? "auto" : "none";
        ctaEl.setAttribute("aria-hidden", ctaVisible ? "false" : "true");
      }
      if (hintEl) {
        const hintAlpha = reducedMotion ? 0 : 1 - smoothstep(0, 0.78, p);
        const hintVisible = !reducedMotion && hintAlpha > 0.02;
        hintEl.style.opacity = String(hintAlpha);
        hintEl.style.visibility = hintVisible ? "visible" : "hidden";
        hintEl.style.pointerEvents = hintAlpha > 0.15 ? "auto" : "none";
        hintEl.setAttribute("aria-hidden", hintVisible ? "false" : "true");
      }

      const trackBottom = track.getBoundingClientRect().bottom;
      emitHeaderState(reducedMotion || trackBottom <= 40);
    };

    const onThemeChange = () => {
      drawCandles(currentP, performance.now());
    };
    window.addEventListener("theme-change", onThemeChange);

    let rafId = 0;
    const frame = (now: number) => {
      lenis?.raf(now);
      if (reducedMotion) {
        currentP = 1;
      } else {
        currentP += (targetP - currentP) * 0.085;
        if (Math.abs(targetP - currentP) < 0.0002) currentP = targetP;
      }
      drawCandles(currentP, now);
      updateDom(currentP);
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.removeEventListener("scroll", updateTarget);
      window.removeEventListener("theme-change", onThemeChange);
      resizeObserver?.disconnect();
      lenis?.destroy();
      lenisRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div ref={trackRef} className={`hero-track ${className}`.trim()}>
      <section ref={stageRef} className="hero-stage" aria-labelledby="landing-title">
        <canvas ref={canvasRef} className="hero-story-canvas" aria-hidden="true" />
        {children}
        <canvas ref={markerCanvasRef} className="hero-marker-canvas" aria-hidden="true" />
        <div className="hero-story-hint" data-story-hint>
          <button
            type="button"
            className="hero-story-skip"
            onClick={skipIntroToCourses}
            aria-label="Skip story and view courses"
          >
            Skip to courses
          </button>
        </div>
      </section>
    </div>
  );
}
