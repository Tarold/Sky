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
        const altText = m.inAoi ? ` · ${altSign}${Math.round(m.altDiffM)}m` : '';
        return (
          <div
            key={m.sessionId}
            className="absolute left-0 top-0 will-change-transform"
            style={{
              transform: `translate3d(${m.screenX}px, ${m.screenY}px, 0) translate(-50%, -100%)`,
            }}
          >
            {m.onScreen ? (
              <div className="flex flex-col items-center">
                <div
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/25 bg-slate-950/60 px-2 py-0.5 text-[10px] font-medium text-white shadow-lg backdrop-blur-sm"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: m.color }}
                  />
                  <span className="font-semibold">{m.nickname}</span>
                  <span className="font-mono text-sky-200/90">
                    {formatDistance(m.distanceM)}
                    {altText}
                  </span>
                </div>
                <div
                  className="mt-0.5 h-2 w-2 rotate-45 border-b border-r border-white/60 shadow"
                  style={{ backgroundColor: m.color }}
                />
              </div>
            ) : (
              <div className="flex items-center gap-1 whitespace-nowrap rounded-full border border-white/20 bg-slate-950/55 px-2 py-0.5 text-[10px] text-white/90 shadow backdrop-blur-sm">
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: m.color }}
                />
                <span className="max-w-[80px] truncate font-medium">{m.nickname}</span>
                <span className="font-mono text-sky-200/80">{formatDistance(m.distanceM)}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
