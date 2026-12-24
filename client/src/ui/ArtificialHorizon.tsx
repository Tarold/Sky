interface ArtificialHorizonProps {
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
}

export function ArtificialHorizon({ pitchDeg, rollDeg, aoaDeg }: ArtificialHorizonProps) {
  const size = 132;
  const cx = size / 2;
  const cy = size / 2;
  const pitchOffset = Math.max(-42, Math.min(42, pitchDeg * 1.8));
  const pitchMarks = [-30, -20, -10, 10, 20, 30];

  return (
    <div className="pointer-events-none relative flex flex-col items-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="rounded-full border border-white/25 bg-slate-950/35 shadow-lg backdrop-blur-sm"
      >
        <defs>
          <clipPath id="ah-clip">
            <circle cx={cx} cy={cy} r={size / 2 - 4} />
          </clipPath>
        </defs>

        <g clipPath="url(#ah-clip)">
          <g transform={`rotate(${rollDeg} ${cx} ${cy}) translate(0 ${pitchOffset})`}>
            {/* Sky & ground bands */}
            <rect x={-40} y={-80} width={size + 80} height={cy + 80} fill="rgba(56, 189, 248, 0.28)" />
            <rect x={-40} y={cy} width={size + 80} height={cy + 80} fill="rgba(180, 120, 62, 0.30)" />
            {/* Horizon line */}
            <line x1={-20} y1={cy} x2={size + 20} y2={cy} stroke="rgba(255,255,255,0.85)" strokeWidth={1.5} />

            {/* Pitch ladder */}
            {pitchMarks.map((deg) => {
              const y = cy - deg * 1.8;
              const halfW = deg % 20 === 0 ? 18 : 11;
              return (
                <g key={deg}>
                  <line
                    x1={cx - halfW}
                    y1={y}
                    x2={cx + halfW}
                    y2={y}
                    stroke="rgba(255,255,255,0.7)"
                    strokeWidth={1.1}
                    strokeDasharray={deg < 0 ? '3 2' : undefined}
                  />
                  <text
                    x={cx + halfW + 4}
                    y={y + 3}
                    fill="rgba(255,255,255,0.75)"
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

        {/* Bank top triangle */}
        <polygon points={`${cx},6 ${cx - 4},13 ${cx + 4},13`} fill="#fde047" />

        {/* Fixed aircraft reticle */}
        <g stroke="#fb923c" strokeWidth={2.2} strokeLinecap="round">
          <line x1={cx - 26} y1={cy} x2={cx - 9} y2={cy} />
          <line x1={cx + 9} y1={cy} x2={cx + 26} y2={cy} />
          <circle cx={cx} cy={cy} r={2.2} fill="#fb923c" />
        </g>
      </svg>

      <div className="mt-1 flex gap-2 rounded-full border border-white/15 bg-slate-950/45 px-2.5 py-0.5 font-mono text-[10px] text-white/85 backdrop-blur-sm">
        <span>AOA {aoaDeg.toFixed(1)}°</span>
        <span className="text-white/40">|</span>
        <span>BNK {Math.round(rollDeg)}°</span>
      </div>
    </div>
  );
}
