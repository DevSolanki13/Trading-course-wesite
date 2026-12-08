import type { ReactNode } from "react";

interface CandleBar {
  x: number;
  bodyTop: number;
  bodyHeight: number;
  wickTop: number;
  wickBottom: number;
  up: boolean;
  closeY: number;
}

const CANDLE_COUNT = 56;
const CANDLE_STEP = 26;
const CYCLE_WIDTH = CANDLE_COUNT * CANDLE_STEP;
const VIEWBOX_HEIGHT = 520;
// 468 / 520 = 90%, matching CSS translateY(90%) -> translateY(0%) with overflow: visible.
const CLIMB_Y = 468;

// Deterministic realistic OHLC zig-zag rally (4 waves of 14 candles) from bottom-left to top-right.
// Normalized relative deltas sum to -468 so Cycle 2 at (CYCLE_WIDTH, -468) joins Cycle 1 seamlessly.
const WAVE_DELTAS = [
  // Bullish impulse with small pause/wick candle, then pullback, repeated with natural variation
  -26, -34, +11, -38, -28, +14, -42, -31, -18, +22, +28, +16, +18, -11, -22, -41, -19, +15, -35,
  -29, +12, -37, -24, +24, +31, +14, +15, -19, -31, -27, +16, -44, -22, -33, +13, -36, -18, +26,
  +21, +19, +12, -16, -29, -38, +14, -32, -40, -21, +11, -34, -23, +19, +27, +18, +13, -22,
];

const CANDLES: CandleBar[] = (() => {
  const rawSum = WAVE_DELTAS.reduce((acc, d) => acc + d, 0);
  const scale = -CLIMB_Y / rawSum;

  const bars: CandleBar[] = [];
  let currentY = 492;

  for (let i = 0; i < CANDLE_COUNT; i += 1) {
    const delta = WAVE_DELTAS[i % WAVE_DELTAS.length] * scale;
    const open = currentY;
    const close = i === CANDLE_COUNT - 1 ? 492 - CLIMB_Y : currentY + delta;
    const up = close < open;
    const bodyTop = Math.min(open, close);
    const bodyBottom = Math.max(open, close);

    // Realistic varied upper/lower rejection wicks
    const upperWick = 7 + ((i * 7) % 19);
    const lowerWick = 7 + ((i * 11 + 5) % 21);

    bars.push({
      x: i * CANDLE_STEP + 7,
      bodyTop,
      bodyHeight: Math.max(4, bodyBottom - bodyTop),
      wickTop: bodyTop - upperWick,
      wickBottom: bodyBottom + lowerWick,
      up,
      closeY: close,
    });

    currentY = close;
  }

  return bars;
})();

const TREND_PATH = CANDLES.map(
  (bar, index) => `${index === 0 ? "M" : "L"}${bar.x + 5.5} ${bar.closeY.toFixed(1)}`,
).join(" ");

function CandleCycle({ offsetX = 0, offsetY = 0 }: { offsetX?: number; offsetY?: number }) {
  return (
    <g transform={offsetX || offsetY ? `translate(${offsetX}, ${offsetY})` : undefined}>
      <path d={TREND_PATH} fill="none" stroke="var(--accent)" strokeWidth={1.3} opacity={0.35} />
      {CANDLES.map((bar) => {
        const color = bar.up ? "var(--accent)" : "var(--hero-orange)";
        return (
          <g key={`${offsetX}-${bar.x}`}>
            <line
              x1={bar.x + 5.5}
              y1={bar.wickTop}
              x2={bar.x + 5.5}
              y2={bar.wickBottom}
              stroke={color}
              strokeWidth={1.6}
            />
            <rect
              x={bar.x}
              y={bar.bodyTop}
              width={11}
              height={bar.bodyHeight}
              rx={1}
              fill={color}
            />
          </g>
        );
      })}
    </g>
  );
}

export function HeroShowcase({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`hero-showcase ${className}`.trim()} aria-labelledby="landing-title">
      <div className="hero-layer hero-showcase-aura" aria-hidden="true" />
      <div className="hero-floor" aria-hidden="true" />
      <div className="hero-candles-viewport" aria-hidden="true">
        <svg
          className="hero-candles-track"
          viewBox={`0 0 ${CYCLE_WIDTH * 2} ${VIEWBOX_HEIGHT}`}
          preserveAspectRatio="none"
        >
          <CandleCycle />
          <CandleCycle offsetX={CYCLE_WIDTH} offsetY={-CLIMB_Y} />
        </svg>
      </div>
      {children}
    </section>
  );
}
