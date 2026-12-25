import type { Vec3 } from '@sky/shared';
import { useWorldStore } from '../store/worldStore';

interface CompassBarProps {
  headingDeg: number;
  worldPos: Vec3;
  mothershipPos?: Vec3;
}

const CARDINALS: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

function wrapDeltaDeg(targetDeg: number, headingDeg: number): number {
  let d = (targetDeg - headingDeg) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export function CompassBar({ headingDeg, worldPos, mothershipPos }: CompassBarProps) {
  const islands = useWorldStore((s) => s.activeMap.islands);
  const width = 340;
  const pxPerDeg = 3.0;
  const halfSpanDeg = width / (2 * pxPerDeg);

  const ticks: number[] = [];
  const start = Math.floor((headingDeg - halfSpanDeg) / 5) * 5;
  const end = Math.ceil((headingDeg + halfSpanDeg) / 5) * 5;
  for (let d = start; d <= end; d += 5) {
    ticks.push(d);
  }

  return (
    <div className="pointer-events-none flex flex-col items-center">
      <div
        className="relative overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)]"
        style={{ width, height: 28 }}
      >
        {/* Subtle top datum line */}
        <div className="absolute inset-x-0 top-0 h-px bg-white/30" />

        {/* Center heading lubber triangle */}
        <div className="hud-svg-shadow absolute left-1/2 top-0 z-10 -translate-x-1/2 border-x-[4px] border-t-[5px] border-x-transparent border-t-amber-300" />

        {/* Degree & cardinal ticks */}
        {ticks.map((deg) => {
          const norm = ((deg % 360) + 360) % 360;
          const x = width / 2 + (deg - headingDeg) * pxPerDeg;
          const isMajor = norm % 15 === 0;
          const label = CARDINALS[norm] ?? (norm % 30 === 0 ? String(norm) : '');
          return (
            <div
              key={deg}
              className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
              style={{ left: x }}
            >
              <div
                className={
                  isMajor
                    ? 'h-2.5 w-px bg-white/85'
                    : 'h-1.5 w-px bg-white/40'
                }
              />
              {label && (
                <span
                  className={`hud-text-shadow mt-0.5 font-mono text-[10px] leading-none tabular-nums ${
                    CARDINALS[norm] ? 'font-semibold text-white' : 'text-white/75'
                  }`}
                >
                  {label}
                </span>
              )}
            </div>
          );
        })}

        {/* Island bearing markers */}
        {islands.map((island) => {
          const dx = island.position.x - worldPos.x;
          const dz = island.position.z - worldPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 180) return null;
          const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
          const delta = wrapDeltaDeg(bearing, headingDeg);
          if (Math.abs(delta) > halfSpanDeg - 6) return null;
          const x = width / 2 + delta * pxPerDeg;
          return (
            <div
              key={island.id}
              className="absolute bottom-0.5 h-1.5 w-1.5 -translate-x-1/2 rotate-45"
              style={{ left: x, backgroundColor: island.color }}
              title={island.name}
            />
          );
        })}

        {/* Zanbani Mothership Hub bearing marker */}
        {mothershipPos && (() => {
          const dx = mothershipPos.x - worldPos.x;
          const dz = mothershipPos.z - worldPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 40) return null;
          const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
          const delta = wrapDeltaDeg(bearing, headingDeg);
          if (Math.abs(delta) > halfSpanDeg - 6) return null;
          const x = width / 2 + delta * pxPerDeg;
          return (
            <div
              className="absolute bottom-0.5 h-2 w-2 -translate-x-1/2 rotate-45 border border-amber-200 bg-red-500"
              style={{ left: x }}
              title="Zanbani Hub"
            />
          );
        })()}
      </div>

      <div className="hud-text-shadow -mt-0.5 font-mono text-[11px] font-semibold tracking-widest text-amber-300 tabular-nums">
        HDG {String(Math.round(headingDeg) % 360).padStart(3, '0')}°
      </div>
    </div>
  );
}
