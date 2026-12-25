import { useEffect, useState } from 'react';
import { subscribeMarkers, type ProjectedFriendMarker } from '../network/markerBridge';

function formatDistance(distanceM: number): string {
  if (distanceM >= 1000) {
    return `${(distanceM / 1000).toFixed(1)} km`;
  }
  return `${Math.round(distanceM)} m`;
}

export function FriendMarkersOverlay() {
  const [markers, setMarkers] = useState<ProjectedFriendMarker[]>([]);

  useEffect(() => {
    return subscribeMarkers((next) => {
      setMarkers(next);
    });
  }, []);

  if (markers.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden">
      {markers.map((m) => {
        const altSign = m.altDiffM >= 0 ? '+' : '';
        const altText = m.inAoi ? ` ${altSign}${Math.round(m.altDiffM)}m` : '';
        return (
          <div
            key={m.sessionId}
            className="absolute left-0 top-0 will-change-transform"
            style={{
              transform: `translate3d(${m.screenX}px, ${m.screenY}px, 0) translate(-50%, -100%)`,
            }}
          >
            {m.kind === 'mothership' ? (
              <div className="flex flex-col items-center">
                <div className="hud-text-shadow flex items-center gap-1.5 whitespace-nowrap rounded border border-amber-300/60 bg-red-950/60 px-2 py-0.5 font-mono text-[10px] text-amber-100">
                  <span className="font-bold tracking-wider text-red-300">
                    {m.nickname}
                  </span>
                  <span className="tabular-nums text-white/90">
                    {formatDistance(m.distanceM)}
                    {altText}
                  </span>
                </div>
                <div className="hud-svg-shadow mt-0.5 h-2.5 w-2.5 rotate-45 border border-amber-200 bg-red-500" />
              </div>
            ) : m.onScreen ? (
              <div className="flex flex-col items-center">
                <div className="hud-text-shadow flex items-center gap-1.5 whitespace-nowrap font-mono text-[10px] text-white">
                  <span className="font-semibold" style={{ color: m.color }}>
                    {m.nickname}
                  </span>
                  <span className="tabular-nums text-white/80">
                    {formatDistance(m.distanceM)}
                    {altText}
                  </span>
                </div>
                <div
                  className="hud-svg-shadow mt-0.5 h-2 w-2 rotate-45 border border-white/75"
                  style={{ backgroundColor: m.color }}
                />
              </div>
            ) : (
              <div className="hud-text-shadow flex items-center gap-1 whitespace-nowrap font-mono text-[10px] text-white/90">
                <span
                  className="inline-block h-2 w-2 shrink-0 rotate-45"
                  style={{ backgroundColor: m.color }}
                />
                <span className="max-w-[78px] truncate font-medium">{m.nickname}</span>
                <span className="tabular-nums text-white/70">{formatDistance(m.distanceM)}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
