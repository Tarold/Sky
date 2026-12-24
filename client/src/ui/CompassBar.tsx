import { WORLD_ISLANDS } from '@sky/shared';
import type { Vec3 } from '@sky/shared';

interface CompassBarProps {
  headingDeg: number;
  worldPos: Vec3;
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

export function CompassBar({ headingDeg, worldPos }: CompassBarProps) {
  const width = 360;
  const pxPerDeg = 3.2;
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
        className="relative overflow-hidden rounded-full border border-white/25 bg-slate-950/45 shadow-lg backdrop-blur-md"
        style={{ width, height: 34 }}
      >
        {/* Center heading lubber triangle */}
        <div className="absolute left-1/2 top-0 z-10 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-amber-300" />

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
                className={isMajor ? 'h-2.5 w-px bg-white/80' : 'h-1.5 w-px bg-white/35'}
              />
              {label && (
                <span
                  className={`mt-0.5 font-mono text-[10px] leading-none ${
                    CARDINALS[norm] ? 'font-semibold text-sky-200' : 'text-white/75'
                  }`}
                >
                  {label}
                </span>
              )}
            </div>
          );
        })}

        {/* Island bearing diamond markers */}
        {WORLD_ISLANDS.map((island) => {
          const dx = island.position.x - worldPos.x;
          const dz = island.position.z - worldPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 180) return null;
          const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
          const delta = wrapDeltaDeg(bearing, headingDeg);
          if (Math.abs(delta) > halfSpanDeg - 4) return null;
          const x = width / 2 + delta * pxPerDeg;
          return (
            <div
              key={island.id}
              className="absolute bottom-1 h-2 w-2 -translate-x-1/2 rotate-45 border border-white/80"
              style={{ left: x, backgroundColor: island.color }}
              title={island.name}
            />
          );
        })}
      </div>
      <div className="mt-1 rounded bg-slate-950/55 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-amber-300 backdrop-blur-sm">
        HDG {String(Math.round(headingDeg) % 360).padStart(3, '0')}°
      </div>
    </div>
  );
}
