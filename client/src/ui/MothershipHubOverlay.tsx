import { useMemo, useState } from 'react';
import {
  AIRCRAFT_LIVERY_COLORS,
  HANGAR_SLOTS,
  estimateFlightMetrics,
  getAircraftById,
} from '@sky/shared';
import { useMothershipStore } from '../store/mothershipStore';
import { useAircraftStore } from '../store/aircraftStore';
import { useMultiplayerStore } from '../store/multiplayerStore';

type HubTab = 'hangar' | 'pilots';

export function MothershipHubOverlay() {
  const dockPhase = useMothershipStore((s) => s.dockPhase);
  const dockedSlot = useMothershipStore((s) => s.dockedSlot);
  const mothershipPos = useMothershipStore((s) => s.mothershipWorldPos);
  const mothershipHeadingDeg = useMothershipStore((s) => s.mothershipHeadingDeg);
  const msActions = useMothershipStore((s) => s.actions);

  const catalog = useAircraftStore((s) => s.catalog);
  const activeAircraftId = useAircraftStore((s) => s.activeAircraftId);
  const selectAircraft = useAircraftStore((s) => s.selectAircraft);

  const nickname = useMultiplayerStore((s) => s.nickname);
  const liveryColor = useMultiplayerStore((s) => s.liveryColor);
  const playersMap = useMultiplayerStore((s) => s.players);
  const mpActions = useMultiplayerStore((s) => s.actions);

  const [tab, setTab] = useState<HubTab>('hangar');

  const metricsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof estimateFlightMetrics>>();
    for (const d of catalog) {
      map.set(d.id, estimateFlightMetrics(d));
    }
    return map;
  }, [catalog]);

  if (dockPhase === 'flying') return null;

  if (dockPhase === 'docking' || dockPhase === 'launching') {
    return (
      <div className="pointer-events-none fixed inset-x-0 top-20 z-20 flex justify-center">
        <div className="hud-text-shadow border border-amber-300/45 bg-slate-950/65 px-5 py-2 font-mono text-xs font-semibold tracking-widest text-amber-200 backdrop-blur-sm">
          {dockPhase === 'docking'
            ? 'DOCKING IN ZANBANI HANGAR...'
            : 'LAUNCHING FROM HANGAR...'}
        </div>
      </div>
    );
  }

  const slotLabel =
    HANGAR_SLOTS[Math.max(0, dockedSlot) % HANGAR_SLOTS.length]?.label ?? 'BAY 01';
  const allRemote = Object.values(playersMap);
  const aboardRemote = allRemote.filter((p) => p.dockedSlot >= 0);
  const flyingRemote = allRemote.filter((p) => p.dockedSlot < 0);
  const totalOnline = allRemote.length + 1;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5 text-white">
      {/* Left-docked sleek hub panel keeping hangar viewport open and draggable */}
      <div className="mt-12 flex flex-1 items-start">
        <div className="pointer-events-auto flex max-h-[calc(100vh-12rem)] w-[320px] flex-col rounded border border-red-400/35 bg-slate-950/82 shadow-2xl backdrop-blur-md">
          {/* Header */}
          <div className="border-b border-white/10 px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-sm font-bold tracking-widest text-amber-200">
                  THE ZANBANI
                </div>
                <div className="font-mono text-[10px] tracking-widest text-white/55">
                  AIRSHIP HUB
                </div>
              </div>
              <span className="rounded border border-red-400/50 bg-red-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-red-200">
                {slotLabel}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-3 font-mono text-[10px] text-white/65 tabular-nums">
              <span>ALT {Math.round(mothershipPos.y)}M</span>
              <span>·</span>
              <span>HDG {String(Math.round(mothershipHeadingDeg) % 360).padStart(3, '0')}°</span>
              <span>·</span>
              <span>{aboardRemote.length + 1} ABOARD</span>
            </div>
          </div>

          {/* Primary Launch Button */}
          <div className="border-b border-white/10 px-4 py-3">
            <button
              type="button"
              onClick={msActions.launchFromMothership}
              className="w-full cursor-pointer rounded border border-amber-300/70 bg-gradient-to-r from-red-600/90 to-amber-500/90 px-4 py-2 font-mono text-xs font-bold tracking-wider text-slate-950 shadow transition hover:from-red-500 hover:to-amber-400"
            >
              LAUNCH FROM HANGAR [SPACE]
            </button>
          </div>

          {/* Tabs */}
          <div className="flex border-b border-white/10 px-4 font-mono text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setTab('hangar')}
              className={`cursor-pointer border-b-2 px-3 py-2 tracking-wider transition ${
                tab === 'hangar'
                  ? 'border-amber-300 text-amber-200'
                  : 'border-transparent text-white/55 hover:text-white/90'
              }`}
            >
              HANGAR
            </button>
            <button
              type="button"
              onClick={() => setTab('pilots')}
              className={`cursor-pointer border-b-2 px-3 py-2 tracking-wider transition ${
                tab === 'pilots'
                  ? 'border-amber-300 text-amber-200'
                  : 'border-transparent text-white/55 hover:text-white/90'
              }`}
            >
              PILOTS ({totalOnline})
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-3.5">
            {tab === 'hangar' && (
              <div className="flex flex-col gap-3">
                {/* Livery Swatches */}
                <div>
                  <div className="mb-1.5 font-mono text-[9px] tracking-widest text-white/50">
                    LIVERY
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {AIRCRAFT_LIVERY_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => mpActions.updateProfile(nickname, hex)}
                        className={`h-5 w-5 cursor-pointer rounded-sm border transition ${
                          liveryColor === hex
                            ? 'scale-110 border-white'
                            : 'border-white/20 opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: hex }}
                        title={`Livery ${hex}`}
                      />
                    ))}
                  </div>
                </div>

                {/* Aircraft Selector */}
                <div className="flex flex-col gap-1.5">
                  <div className="font-mono text-[9px] tracking-widest text-white/50">
                    AIRCRAFT
                  </div>
                  {catalog.map((design) => {
                    const isActive = design.id === activeAircraftId;
                    const metrics = metricsMap.get(design.id);
                    return (
                      <button
                        key={design.id}
                        type="button"
                        onClick={() => selectAircraft(design.id)}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-3 py-2 text-left transition ${
                          isActive
                            ? 'border-amber-300/70 bg-amber-400/15'
                            : 'border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 font-mono">
                            <span
                              className="h-2 w-2 shrink-0 rounded-sm"
                              style={{ backgroundColor: design.colors.accent }}
                            />
                            <span className="truncate text-xs font-semibold text-white">
                              {design.name}
                            </span>
                          </div>
                          {metrics && (
                            <div className="mt-0.5 flex gap-2 font-mono text-[9px] text-white/55 tabular-nums">
                              <span>CRZ {Math.round(metrics.cruiseSpeedKts)} KTS</span>
                              <span>MAX {Math.round(metrics.maxSpeedKts)} KTS</span>
                            </div>
                          )}
                        </div>
                        <span
                          className={`shrink-0 font-mono text-[9px] font-semibold tracking-wider ${
                            isActive ? 'text-amber-300' : 'text-white/45'
                          }`}
                        >
                          {isActive ? 'ACTIVE' : 'EQUIP'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'pilots' && (
              <div className="flex flex-col gap-3">
                {/* Aboard Zanbani */}
                <div>
                  <div className="mb-1.5 font-mono text-[9px] tracking-widest text-amber-200/80">
                    ABOARD ZANBANI ({aboardRemote.length + 1})
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {/* Local player */}
                    <div className="flex items-center justify-between gap-2 rounded border border-amber-300/35 bg-amber-400/10 px-2.5 py-1.5 font-mono">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rotate-45"
                            style={{ backgroundColor: liveryColor }}
                          />
                          <span className="truncate text-xs font-semibold text-white">
                            {nickname} <span className="text-[9px] text-amber-200">(YOU)</span>
                          </span>
                        </div>
                        <div className="text-[9px] text-white/55">
                          {getAircraftById(activeAircraftId).name}
                        </div>
                      </div>
                      <span className="shrink-0 text-[9px] font-semibold text-amber-200">
                        {slotLabel}
                      </span>
                    </div>

                    {/* Remote docked players */}
                    {aboardRemote.map((p) => {
                      const pSlot =
                        HANGAR_SLOTS[Math.max(0, p.dockedSlot) % HANGAR_SLOTS.length]?.label ??
                        `BAY ${p.dockedSlot + 1}`;
                      return (
                        <div
                          key={p.sessionId}
                          className="flex items-center justify-between gap-2 rounded border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 shrink-0 rotate-45"
                                style={{ backgroundColor: p.color }}
                              />
                              <span className="truncate text-xs font-semibold text-white">
                                {p.nickname}
                              </span>
                            </div>
                            <div className="text-[9px] text-white/55">
                              {getAircraftById(p.aircraftId).name}
                            </div>
                          </div>
                          <span className="shrink-0 text-[9px] font-semibold text-red-200">
                            {pSlot}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Flying pilots */}
                {flyingRemote.length > 0 && (
                  <div>
                    <div className="mb-1.5 font-mono text-[9px] tracking-widest text-white/50">
                      IN AIRSPACE ({flyingRemote.length})
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {flyingRemote.map((p) => (
                        <div
                          key={p.sessionId}
                          className="flex items-center justify-between gap-2 rounded border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 shrink-0 rotate-45"
                                style={{ backgroundColor: p.color }}
                              />
                              <span className="truncate text-xs font-semibold text-white">
                                {p.nickname}
                              </span>
                            </div>
                            <div className="text-[9px] text-white/55">
                              {p.nearestIsland} · {p.isGrounded ? 'GND' : 'AIR'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => mpActions.joinFriend(p.sessionId)}
                            className="shrink-0 cursor-pointer rounded border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-semibold text-emerald-200 transition hover:bg-emerald-500/30"
                          >
                            Join
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded border border-white/10 bg-white/[0.03] px-2.5 py-2 text-center font-mono text-[10px] text-white/55">
                  Press <span className="text-amber-200">ENTER</span> for Radio Chat
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom centered hint */}
      <div className="flex justify-center">
        <div className="hud-text-shadow font-mono text-[10px] tracking-widest text-white/65">
          DRAG TO ORBIT HANGAR · SPACE TO LAUNCH · ESC MENU
        </div>
      </div>
    </div>
  );
}
