import type { RemotePlayerInfo, Vec3 } from '@sky/shared';
import { useWorldStore } from '../store/worldStore';

interface MiniRadarProps {
  headingDeg: number;
  worldPos: Vec3;
  remotePlayers?: RemotePlayerInfo[];
  mothershipPos?: Vec3;
  mothershipHeadingDeg?: number;
}

const RADAR_RADIUS_PX = 58;
const RADAR_RANGE_M = 2800;

export function MiniRadar({
  headingDeg,
  worldPos,
  remotePlayers = [],
  mothershipPos,
  mothershipHeadingDeg = 0,
}: MiniRadarProps) {
  const islands = useWorldStore((s) => s.activeMap.islands);
  const size = RADAR_RADIUS_PX * 2 + 8;
  const cx = size / 2;
  const cy = size / 2;
  const headingRad = (headingDeg * Math.PI) / 180;
  const cosH = Math.cos(headingRad);
  const sinH = Math.sin(headingRad);

  const northX = cx - sinH * (RADAR_RADIUS_PX - 10);
  const northY = cy - cosH * (RADAR_RADIUS_PX - 10);

  return (
    <div className="pointer-events-none flex flex-col items-end">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="hud-svg-shadow"
      >
        {/* Subtle dark circular wash for legibility over bright clouds */}
        <circle
          cx={cx}
          cy={cy}
          r={RADAR_RADIUS_PX - 1}
          fill="rgba(2, 6, 23, 0.22)"
          stroke="rgba(255,255,255,0.3)"
          strokeWidth={1}
        />
        {/* Inner range ring */}
        <circle
          cx={cx}
          cy={cy}
          r={RADAR_RADIUS_PX * 0.5}
          fill="none"
          stroke="rgba(255,255,255,0.18)"
          strokeDasharray="2 3"
          strokeWidth={0.9}
        />
        {/* Crosshair */}
        <line
          x1={cx}
          y1={cy - RADAR_RADIUS_PX + 2}
          x2={cx}
          y2={cy + RADAR_RADIUS_PX - 2}
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={0.8}
        />
        <line
          x1={cx - RADAR_RADIUS_PX + 2}
          y1={cy}
          x2={cx + RADAR_RADIUS_PX - 2}
          y2={cy}
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={0.8}
        />

        {/* North label */}
        <text
          x={northX}
          y={northY + 3}
          textAnchor="middle"
          fill="#7dd3fc"
          fontSize={8.5}
          fontWeight={700}
          fontFamily="ui-monospace, monospace"
        >
          N
        </text>

        {/* Islands */}
        {islands.map((island) => {
          const dx = island.position.x - worldPos.x;
          const dz = island.position.z - worldPos.z;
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
            <circle
              key={island.id}
              cx={cx + sx}
              cy={cy + sy}
              r={isHub ? 3.8 : 2.8}
              fill={island.color}
              stroke="rgba(255,255,255,0.8)"
              strokeWidth={0.8}
            />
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
                points="0,-3.5 3.5,0 0,3.5 -3.5,0"
                fill={pilot.color}
                stroke="#ffffff"
                strokeWidth={0.8}
              />
            </g>
          );
        })}

        {/* Zanbani Mothership Hub beacon */}
        {mothershipPos && (() => {
          const dx = mothershipPos.x - worldPos.x;
          const dz = mothershipPos.z - worldPos.z;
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
          const relHeading = mothershipHeadingDeg - headingDeg;
          return (
            <g transform={`translate(${cx + sx} ${cy + sy}) rotate(${relHeading})`}>
              <polygon
                points="0,-5.5 4.2,3.5 0,1.6 -4.2,3.5"
                fill="#ef4444"
                stroke="#fde68a"
                strokeWidth={0.9}
              />
            </g>
          );
        })()}

        {/* Player aircraft chevron pointing up */}
        <polygon
          points={`${cx},${cy - 5.5} ${cx - 3.8},${cy + 4.5} ${cx},${cy + 2} ${cx + 3.8},${cy + 4.5}`}
          fill="#fb923c"
        />
      </svg>

      <div className="hud-text-shadow mt-0.5 font-mono text-[10px] tracking-wider text-white/75 tabular-nums">
        {(RADAR_RANGE_M / 1000).toFixed(1)} KM
      </div>
    </div>
  );
}
