import { WORLD_ISLANDS } from '@sky/shared';
import type { RemotePlayerInfo, Vec3 } from '@sky/shared';

interface MiniRadarProps {
  headingDeg: number;
  worldPos: Vec3;
  remotePlayers?: RemotePlayerInfo[];
}

const RADAR_RADIUS_PX = 62;
const RADAR_RANGE_M = 2800;

export function MiniRadar({ headingDeg, worldPos, remotePlayers = [] }: MiniRadarProps) {
  const size = RADAR_RADIUS_PX * 2 + 8;
  const cx = size / 2;
  const cy = size / 2;
  const headingRad = (headingDeg * Math.PI) / 180;
  const cosH = Math.cos(headingRad);
  const sinH = Math.sin(headingRad);

  // Rotate north indicator with heading-up radar
  const northX = cx - sinH * (RADAR_RADIUS_PX - 11);
  const northY = cy - cosH * (RADAR_RADIUS_PX - 11);

  return (
    <div className="pointer-events-none flex flex-col items-end">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="rounded-full border border-white/25 bg-slate-950/50 shadow-xl backdrop-blur-md"
      >
        {/* Range rings */}
        <circle cx={cx} cy={cy} r={RADAR_RADIUS_PX * 0.5} fill="none" stroke="rgba(148,163,184,0.22)" strokeDasharray="3 3" />
        <circle cx={cx} cy={cy} r={RADAR_RADIUS_PX - 2} fill="none" stroke="rgba(148,163,184,0.28)" />
        {/* Crosshair */}
        <line x1={cx} y1={cy - RADAR_RADIUS_PX + 2} x2={cx} y2={cy + RADAR_RADIUS_PX - 2} stroke="rgba(148,163,184,0.16)" />
        <line x1={cx - RADAR_RADIUS_PX + 2} y1={cy} x2={cx + RADAR_RADIUS_PX - 2} y2={cy} stroke="rgba(148,163,184,0.16)" />

        {/* North label */}
        <text
          x={northX}
          y={northY + 3}
          textAnchor="middle"
          fill="#38bdf8"
          fontSize={9}
          fontWeight={700}
          fontFamily="ui-monospace, monospace"
        >
          N
        </text>

        {/* Islands */}
        {WORLD_ISLANDS.map((island) => {
          const dx = island.position.x - worldPos.x;
          const dz = island.position.z - worldPos.z;
          // Transform world delta into heading-up screen coords
          const rx = dx * cosH + dz * sinH;
          const ry = -dx * sinH + dz * cosH;
          const scale = (RADAR_RADIUS_PX - 6) / RADAR_RANGE_M;
          let sx = rx * scale;
          let sy = ry * scale;
          const len = Math.hypot(sx, sy);
          const maxLen = RADAR_RADIUS_PX - 7;
          if (len > maxLen) {
            sx = (sx / len) * maxLen;
            sy = (sy / len) * maxLen;
          }
          const isHub = island.biome === 'hub';
          return (
            <g key={island.id} transform={`translate(${cx + sx} ${cy + sy})`}>
              <circle
                r={isHub ? 4.5 : 3.5}
                fill={island.color}
                stroke="rgba(255,255,255,0.85)"
                strokeWidth={1}
              />
            </g>
          );
        })}

        {/* Remote pilots */}
        {remotePlayers.map((pilot) => {
          const dx = pilot.worldPos.x - worldPos.x;
          const dz = pilot.worldPos.z - worldPos.z;
          const rx = dx * cosH + dz * sinH;
          const ry = -dx * sinH + dz * cosH;
          const scale = (RADAR_RADIUS_PX - 6) / RADAR_RANGE_M;
          let sx = rx * scale;
          let sy = ry * scale;
          const len = Math.hypot(sx, sy);
          const maxLen = RADAR_RADIUS_PX - 6;
          if (len > maxLen) {
            sx = (sx / len) * maxLen;
            sy = (sy / len) * maxLen;
          }
          return (
            <g key={pilot.sessionId} transform={`translate(${cx + sx} ${cy + sy})`}>
              <polygon
                points="0,-4 4,0 0,4 -4,0"
                fill={pilot.color}
                stroke="#ffffff"
                strokeWidth={1}
              />
            </g>
          );
        })}

        {/* Player aircraft icon pointing up */}
        <polygon points={`${cx},${cy - 6} ${cx - 4},${cy + 5} ${cx},${cy + 2.5} ${cx + 4},${cy + 5}`} fill="#fb923c" />
      </svg>

      <div className="mt-1 flex items-center gap-1.5 rounded bg-slate-950/50 px-2 py-0.5 font-mono text-[10px] text-white/75 backdrop-blur-sm">
        <span>RNG {(RADAR_RANGE_M / 1000).toFixed(1)} KM</span>
      </div>
    </div>
  );
}
