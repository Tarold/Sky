import { useEffect, useState } from 'react';
import { Navigation, RefreshCw, Users, WifiOff } from 'lucide-react';
import { AIRCRAFT_LIVERY_COLORS, MAX_NICKNAME_LENGTH } from '@sky/shared';
import { useMultiplayerStore } from '../store/multiplayerStore';
import { useFlightStore } from '../store/flightStore';

function formatDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function MultiplayerPanel() {
  const status = useMultiplayerStore((s) => s.status);
  const nickname = useMultiplayerStore((s) => s.nickname);
  const liveryColor = useMultiplayerStore((s) => s.liveryColor);
  const players = useMultiplayerStore((s) => s.players);
  const rosterOpen = useMultiplayerStore((s) => s.rosterOpen);
  const toggleRosterOpen = useMultiplayerStore((s) => s.toggleRosterOpen);
  const setRosterOpen = useMultiplayerStore((s) => s.setRosterOpen);
  const actions = useMultiplayerStore((s) => s.actions);
  const worldPos = useFlightStore((s) => s.telemetry.worldPos);

  const [draftName, setDraftName] = useState(nickname);
  const [draftColor, setDraftColor] = useState(liveryColor);

  useEffect(() => {
    setDraftName(nickname);
  }, [nickname]);

  useEffect(() => {
    setDraftColor(liveryColor);
  }, [liveryColor]);

  const remoteList = Object.values(players);
  const totalOnline = status === 'connected' ? remoteList.length + 1 : 0;

  const statusColor =
    status === 'connected'
      ? 'bg-emerald-400'
      : status === 'connecting'
      ? 'bg-amber-400 animate-pulse'
      : 'bg-slate-400';

  const statusLabel =
    status === 'connected'
      ? `ONLINE · ${totalOnline}`
      : status === 'connecting'
      ? 'CONNECTING'
      : 'OFFLINE';

  const handleApplyProfile = () => {
    const trimmed = draftName.trim().slice(0, MAX_NICKNAME_LENGTH);
    if (!trimmed) return;
    actions.updateProfile(trimmed, draftColor);
  };

  return (
    <div className="pointer-events-auto relative">
      <button
        onClick={toggleRosterOpen}
        className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-semibold tracking-wider shadow-lg backdrop-blur-md transition ${
          rosterOpen
            ? 'border-sky-300/60 bg-sky-500/30 text-white'
            : 'border-white/20 bg-slate-950/45 text-white/90 hover:bg-slate-800/70'
        }`}
        title="Pilots & Multiplayer"
      >
        <span className={`h-2 w-2 rounded-full ${statusColor}`} />
        <Users className="h-3.5 w-3.5 text-sky-200" />
        <span>{statusLabel}</span>
      </button>

      {rosterOpen && (
        <div className="absolute left-0 top-full z-30 mt-2 w-80 rounded-2xl border border-white/20 bg-slate-950/85 p-4 text-xs text-white shadow-2xl backdrop-blur-md">
          {/* Profile editor */}
          <div className="border-b border-white/10 pb-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-widest text-sky-200/90">
                YOUR CALLSIGN &amp; LIVERY
              </span>
              <button
                onClick={() => setRosterOpen(false)}
                className="cursor-pointer text-[10px] text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={draftName}
                maxLength={MAX_NICKNAME_LENGTH}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyProfile();
                    (e.target as HTMLInputElement).blur();
                  } else if (e.key === 'Escape') {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                className="min-w-0 flex-1 rounded-lg border border-white/20 bg-slate-900/80 px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
                placeholder="Callsign"
              />
              <button
                onClick={handleApplyProfile}
                className="cursor-pointer rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-sky-400"
              >
                Apply
              </button>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              {AIRCRAFT_LIVERY_COLORS.map((hex) => (
                <button
                  key={hex}
                  onClick={() => {
                    setDraftColor(hex);
                    actions.updateProfile(draftName.trim() || nickname, hex);
                  }}
                  className={`h-5 w-5 cursor-pointer rounded-full border-2 transition ${
                    draftColor === hex ? 'scale-110 border-white' : 'border-transparent hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                  title={`Livery ${hex}`}
                />
              ))}
            </div>
          </div>

          {/* Roster / Offline banner */}
          <div className="pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-widest text-sky-200/90">
                PILOTS IN AIRSPACE ({totalOnline})
              </span>
              {status === 'offline' && (
                <button
                  onClick={actions.reconnect}
                  className="flex cursor-pointer items-center gap-1 rounded-full bg-amber-500/25 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/40"
                >
                  <RefreshCw className="h-3 w-3" />
                  Reconnect
                </button>
              )}
            </div>

            {status === 'offline' ? (
              <div className="flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-100/90">
                <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
                <span>Multiplayer server unreachable. Flying solo — auto-reconnecting.</span>
              </div>
            ) : remoteList.length === 0 ? (
              <div className="rounded-xl bg-white/5 px-3 py-2.5 text-[11px] text-slate-300">
                You are the first pilot in Horizon airspace. Open a second browser tab to fly together!
              </div>
            ) : (
              <div className="flex max-h-52 flex-col gap-1.5 overflow-y-auto pr-0.5">
                {remoteList.map((p) => {
                  const dist = Math.hypot(
                    p.worldPos.x - worldPos.x,
                    p.worldPos.z - worldPos.z
                  );
                  return (
                    <div
                      key={p.sessionId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: p.color }}
                          />
                          <span className="truncate font-semibold text-white">{p.nickname}</span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10px] text-slate-300/80">
                          {p.nearestIsland} · {formatDist(dist)} · {p.isGrounded ? 'GND' : 'AIR'}
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          actions.joinFriend(p.sessionId);
                          setRosterOpen(false);
                        }}
                        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-emerald-500/25 px-2.5 py-1 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-500/40"
                        title={`Spawn in formation with ${p.nickname}`}
                      >
                        <Navigation className="h-3 w-3" />
                        Join
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
