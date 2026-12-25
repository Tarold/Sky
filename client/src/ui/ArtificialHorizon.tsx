interface ArtificialHorizonProps {
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
}

const BANK_TICKS = [-30, -20, -10, 0, 10, 20, 30];

export function ArtificialHorizon({ pitchDeg, rollDeg, aoaDeg }: ArtificialHorizonProps) {
  const size = 124;
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 4;
  const pitchOffset = Math.max(-38, Math.min(38, pitchDeg * 1.6));
  const pitchMarks = [-30, -20, -10, 10, 20, 30];

  return (
    <div className="pointer-events-none flex flex-col items-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="hud-svg-shadow overflow-visible"
      >
        <defs>
          <clipPath id="ah-clip">
            <circle cx={cx} cy={cy} r={radius - 2} />
          </clipPath>
        </defs>

        {/* Subtle outer hairline ring */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth={1}
        />

        {/* Upper bank index ticks */}
        {BANK_TICKS.map((deg) => {
          const rad = ((deg - 90) * Math.PI) / 180;
          const inner = deg % 30 === 0 || deg === 0 ? radius - 6 : radius - 3.5;
          return (
            <line
              key={deg}
              x1={cx + Math.cos(rad) * inner}
              y1={cy + Math.sin(rad) * inner}
              x2={cx + Math.cos(rad) * radius}
              y2={cy + Math.sin(rad) * radius}
              stroke={deg === 0 ? '#fbbf24' : 'rgba(255,255,255,0.5)'}
              strokeWidth={deg === 0 ? 1.5 : 1}
            />
          );
        })}

        {/* Rotating pitch ladder & horizon */}
        <g clipPath="url(#ah-clip)">
          <g transform={`rotate(${rollDeg} ${cx} ${cy}) translate(0 ${pitchOffset})`}>
            {/* Horizon line with center gap */}
            <line
              x1={-24}
              y1={cy}
              x2={cx - 10}
              y2={cy}
              stroke="rgba(255,255,255,0.88)"
              strokeWidth={1.25}
            />
            <line
              x1={cx + 10}
              y1={cy}
              x2={size + 24}
              y2={cy}
              stroke="rgba(255,255,255,0.88)"
              strokeWidth={1.25}
            />

            {/* Pitch ladder */}
            {pitchMarks.map((deg) => {
              const y = cy - deg * 1.6;
              const halfW = deg % 20 === 0 ? 18 : 11;
              return (
                <g key={deg}>
                  <line
                    x1={cx - halfW}
                    y1={y}
                    x2={cx - 6}
                    y2={y}
                    stroke="rgba(255,255,255,0.72)"
                    strokeWidth={1}
                    strokeDasharray={deg < 0 ? '3 2' : undefined}
                  />
                  <line
                    x1={cx + 6}
                    y1={y}
                    x2={cx + halfW}
                    y2={y}
                    stroke="rgba(255,255,255,0.72)"
                    strokeWidth={1}
                    strokeDasharray={deg < 0 ? '3 2' : undefined}
                  />
                  <text
                    x={cx + halfW + 3}
                    y={y + 2.5}
                    fill="rgba(255,255,255,0.78)"
                    fontSize={7.5}
                    fontFamily="ui-monospace, monospace"
                  >
                    {Math.abs(deg)}
                  </text>
                </g>
              );
            })}
          </g>
        </g>

        {/* Bank pointer triangle */}
        <polygon points={`${cx},7 ${cx - 3.5},13 ${cx + 3.5},13`} fill="#fbbf24" />

        {/* Fixed aircraft boresight reticle */}
        <g stroke="#fb923c" strokeWidth={1.8} strokeLinecap="square" fill="none">
          <polyline points={`${cx - 24},${cy} ${cx - 9},${cy} ${cx - 9},${cy + 4}`} />
          <polyline points={`${cx + 24},${cy} ${cx + 9},${cy} ${cx + 9},${cy + 4}`} />
          <circle cx={cx} cy={cy} r={1.8} fill="#fb923c" stroke="none" />
        </g>
      </svg>

      <div className="hud-text-shadow mt-0.5 flex gap-3 font-mono text-[10px] tracking-wider text-white/85 tabular-nums">
        <span>AOA {aoaDeg.toFixed(1)}°</span>
        <span>BNK {Math.round(rollDeg)}°</span>
      </div>
    </div>
  );
}
