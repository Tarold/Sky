import { useEffect, useState } from 'react';
import {
  AIRCRAFT_LIVERY_COLORS,
  MAX_NICKNAME_LENGTH,
  getAircraftById,
} from '@sky/shared';
import { useMultiplayerStore } from '../store/multiplayerStore';
import { useFlightStore } from '../store/flightStore';

interface MultiplayerPanelProps {
  onClose?: () => void;
}

function formatDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function MultiplayerPanel({ onClose }: MultiplayerPanelProps) {
  const status = useMultiplayerStore((s) => s.status);
  const nickname = useMultiplayerStore((s) => s.nickname);
  const liveryColor = useMultiplayerStore((s) => s.liveryColor);
  const players = useMultiplayerStore((s) => s.players);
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
      ? 'bg-amber-400'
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
    <div className="flex flex-col gap-5 text-xs text-white">
      {/* Callsign & Livery */}
      <div className="border-b border-white/10 pb-4">
        <div className="mb-2.5 flex items-center justify-between font-mono text-[10px] tracking-widest text-white/60">
          <span>CALLSIGN &amp; LIVERY</span>
          <span className="flex items-center gap-1.5 text-white/85">
            <span className={`h-1.5 w-1.5 rounded-full ${statusColor}`} />
            {statusLabel}
          </span>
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
              }
            }}
            className="min-w-0 flex-1 rounded border border-white/20 bg-slate-900/90 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-sky-400"
            placeholder="Callsign"
          />
          <button
            type="button"
            onClick={handleApplyProfile}
            className="cursor-pointer rounded border border-sky-400/50 bg-sky-500/20 px-3 py-1.5 font-mono text-[11px] font-semibold text-sky-100 transition hover:bg-sky-500/35"
          >
            Apply
          </button>
        </div>
        <div className="mt-3 flex items-center gap-2">
          {AIRCRAFT_LIVERY_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => {
                setDraftColor(hex);
                actions.updateProfile(draftName.trim() || nickname, hex);
              }}
              className={`h-5 w-5 cursor-pointer rounded-sm border transition ${
                draftColor === hex
                  ? 'scale-110 border-white'
                  : 'border-white/20 opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: hex }}
              title={`Livery ${hex}`}
            />
          ))}
        </div>
      </div>

      {/* Airspace roster */}
      <div>
        <div className="mb-2.5 flex items-center justify-between font-mono text-[10px] tracking-widest text-white/60">
          <span>PILOTS IN AIRSPACE ({totalOnline})</span>
          {status === 'offline' && (
            <button
              type="button"
              onClick={actions.reconnect}
              className="cursor-pointer rounded border border-amber-400/50 px-2 py-0.5 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
            >
              Reconnect
            </button>
          )}
        </div>

        {status === 'offline' ? (
          <div className="border border-amber-400/30 bg-amber-500/10 px-3 py-2.5 font-mono text-[11px] text-amber-100">
            Server unreachable. Flying solo — auto-reconnecting.
          </div>
        ) : remoteList.length === 0 ? (
          <div className="border border-white/10 bg-white/[0.03] px-3 py-2.5 font-mono text-[11px] text-white/65">
            No other pilots connected. Open a second browser tab to fly in formation.
          </div>
        ) : (
          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
            {remoteList.map((p) => {
              const dist = Math.hypot(
                p.worldPos.x - worldPos.x,
                p.worldPos.z - worldPos.z
              );
              const planeName = getAircraftById(p.aircraftId).name;
              return (
                <div
                  key={p.sessionId}
                  className="flex items-center justify-between gap-3 border border-white/10 bg-white/[0.03] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rotate-45"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="truncate font-mono font-semibold text-white">
                        {p.nickname}
                      </span>
                      <span className="truncate font-mono text-[10px] text-white/45">
                        {planeName}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-white/60 tabular-nums">
                      {p.nearestIsland} · {formatDist(dist)} · {p.isGrounded ? 'GND' : 'AIR'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      actions.joinFriend(p.sessionId);
                      onClose?.();
                    }}
                    className="shrink-0 cursor-pointer rounded border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-500/30"
                    title={`Spawn in formation with ${p.nickname}`}
                  >
                    Join
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
