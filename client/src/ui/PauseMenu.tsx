import { useMemo } from 'react';
import { estimateFlightMetrics } from '@sky/shared';
import { useFlightStore, type HudMode, type PauseMenuTab } from '../store/flightStore';
import { useAircraftStore } from '../store/aircraftStore';
import { useMothershipStore } from '../store/mothershipStore';
import { useThemeStore } from '../store/themeStore';
import { MultiplayerPanel } from './MultiplayerPanel';

const TABS: { id: PauseMenuTab; label: string }[] = [
  { id: 'flight', label: 'FLIGHT' },
  { id: 'aircraft', label: 'AIRCRAFT' },
  { id: 'multiplayer', label: 'MULTIPLAYER' },
  { id: 'controls', label: 'CONTROLS' },
];

const HUD_MODES: { id: HudMode; label: string }[] = [
  { id: 'full', label: 'Full' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'off', label: 'Off' },
];

const KEYBINDS: { action: string; keys: string }[] = [
  { action: 'Pitch', keys: 'W / S  ·  ↑ / ↓' },
  { action: 'Roll', keys: 'A / D  ·  ← / →' },
  { action: 'Rudder / Steer', keys: 'Q / E' },
  { action: 'Throttle', keys: 'Shift / Ctrl / Wheel' },
  { action: 'Flaps', keys: 'F (0 / 50 / 100%)' },
  { action: 'Brakes', keys: 'Space / B' },
  { action: 'FBW Toggle', keys: 'Tab' },
  { action: 'Camera Mode', keys: 'C (+ Drag to look)' },
  { action: 'HUD Mode', keys: 'H' },
  { action: 'Runway Reset', keys: 'R' },
  { action: 'Air Start', keys: 'T' },
  { action: 'Radio Chat', keys: 'Enter' },
  { action: 'Launch (Hangar)', keys: 'Space' },
  { action: 'LookDev Studio', keys: 'F8' },
  { action: 'Menu', keys: 'Esc' },
];

export function PauseMenu() {
  const telemetry = useFlightStore((s) => s.telemetry);
  const cameraMode = useFlightStore((s) => s.cameraMode);
  const invertPitch = useFlightStore((s) => s.invertPitch);
  const muted = useFlightStore((s) => s.muted);
  const hudMode = useFlightStore((s) => s.hudMode);
  const menuTab = useFlightStore((s) => s.menuTab);
  const setMenuOpen = useFlightStore((s) => s.setMenuOpen);
  const setMenuTab = useFlightStore((s) => s.setMenuTab);
  const setHudMode = useFlightStore((s) => s.setHudMode);
  const actions = useFlightStore((s) => s.actions);

  const catalog = useAircraftStore((s) => s.catalog);
  const activeAircraftId = useAircraftStore((s) => s.activeAircraftId);
  const selectAircraft = useAircraftStore((s) => s.selectAircraft);
  const mothershipActions = useMothershipStore((s) => s.actions);
  const setLookDevOpen = useThemeStore((s) => s.setPanelOpen);

  const metricsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof estimateFlightMetrics>>();
    for (const design of catalog) {
      map.set(design.id, estimateFlightMetrics(design));
    }
    return map;
  }, [catalog]);

  const close = () => setMenuOpen(false);

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4"
      onClick={close}
    >
      <div
        className="w-full max-w-xl rounded border border-white/15 bg-slate-950/92 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <div className="font-mono text-sm font-semibold tracking-widest text-white">
              HORIZON SKY
            </div>
            <div className="font-mono text-[10px] tracking-wider text-white/45">
              FLIGHT MENU
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="cursor-pointer rounded border border-white/20 px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-white/90 transition hover:border-white/45 hover:bg-white/10"
          >
            RESUME [ESC]
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/10 px-5">
          {TABS.map((tab) => {
            const active = menuTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMenuTab(tab.id)}
                className={`cursor-pointer border-b-2 px-3 py-2.5 font-mono text-[11px] font-semibold tracking-wider transition ${
                  active
                    ? 'border-amber-300 text-amber-300'
                    : 'border-transparent text-white/55 hover:text-white/90'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="max-h-[70vh] overflow-y-auto p-5">
          {menuTab === 'flight' && (
            <div className="flex flex-col gap-5">
              {/* Respawn actions */}
              <div>
                <div className="mb-2 font-mono text-[10px] tracking-widest text-white/50">
                  SPAWN
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      actions.resetToRunway();
                      close();
                    }}
                    className="cursor-pointer rounded border border-white/20 bg-white/[0.04] px-3 py-2.5 text-left font-mono transition hover:border-white/40 hover:bg-white/10"
                  >
                    <div className="text-xs font-semibold text-white">Runway</div>
                    <div className="text-[10px] text-white/50">Horizon Hub · R</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      actions.resetToAirStart();
                      close();
                    }}
                    className="cursor-pointer rounded border border-amber-300/35 bg-amber-400/10 px-3 py-2.5 text-left font-mono transition hover:border-amber-300/60 hover:bg-amber-400/20"
                  >
                    <div className="text-xs font-semibold text-amber-200">Air Start</div>
                    <div className="text-[10px] text-amber-200/60">210m MSL · T</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      mothershipActions.spawnAtMothershipHub();
                      close();
                    }}
                    className="cursor-pointer rounded border border-red-400/45 bg-red-500/15 px-3 py-2.5 text-left font-mono transition hover:border-red-300/70 hover:bg-red-500/25"
                  >
                    <div className="text-xs font-semibold text-red-200">Zanbani Hub</div>
                    <div className="text-[10px] text-red-200/65">Dock in Hangar</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      mothershipActions.spawnAtMothershipApproach();
                      close();
                    }}
                    className="cursor-pointer rounded border border-emerald-400/40 bg-emerald-500/10 px-3 py-2.5 text-left font-mono transition hover:border-emerald-300/65 hover:bg-emerald-500/20"
                  >
                    <div className="text-xs font-semibold text-emerald-200">Zanbani Approach</div>
                    <div className="text-[10px] text-emerald-200/60">220m Final · Rear Bay</div>
                  </button>
                </div>
              </div>

              {/* HUD mode */}
              <div>
                <div className="mb-2 flex items-center justify-between font-mono text-[10px] tracking-widest text-white/50">
                  <span>HUD MODE</span>
                  <span>KEY H</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {HUD_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHudMode(m.id)}
                      className={`cursor-pointer rounded border px-3 py-1.5 font-mono text-xs transition ${
                        hudMode === m.id
                          ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                          : 'border-white/15 bg-white/[0.03] text-white/70 hover:bg-white/10'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                <button
                  type="button"
                  onClick={actions.toggleFbw}
                  className="flex cursor-pointer items-center justify-between rounded border border-white/15 bg-white/[0.03] px-3 py-2 transition hover:bg-white/10"
                >
                  <span className="text-white/75">FBW [TAB]</span>
                  <span className={telemetry.fbwEnabled ? 'font-semibold text-emerald-300' : 'text-white/45'}>
                    {telemetry.fbwEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={actions.cycleCamera}
                  className="flex cursor-pointer items-center justify-between rounded border border-white/15 bg-white/[0.03] px-3 py-2 transition hover:bg-white/10"
                >
                  <span className="text-white/75">CAMERA [C]</span>
                  <span className="font-semibold uppercase text-sky-200">{cameraMode}</span>
                </button>
                <button
                  type="button"
                  onClick={actions.toggleMute}
                  className="flex cursor-pointer items-center justify-between rounded border border-white/15 bg-white/[0.03] px-3 py-2 transition hover:bg-white/10"
                >
                  <span className="text-white/75">AUDIO</span>
                  <span className={muted ? 'text-amber-300' : 'text-emerald-300'}>
                    {muted ? 'MUTED' : 'ON'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={actions.toggleInvertPitch}
                  className="flex cursor-pointer items-center justify-between rounded border border-white/15 bg-white/[0.03] px-3 py-2 transition hover:bg-white/10"
                >
                  <span className="text-white/75">INVERT PITCH</span>
                  <span className={invertPitch ? 'font-semibold text-amber-300' : 'text-white/45'}>
                    {invertPitch ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLookDevOpen(true);
                    close();
                  }}
                  className="col-span-2 flex cursor-pointer items-center justify-between rounded border border-amber-300/35 bg-amber-400/10 px-3 py-2 transition hover:border-amber-300/60 hover:bg-amber-400/20"
                >
                  <span className="text-amber-100">LOOKDEV STUDIO</span>
                  <span className="font-semibold text-amber-300">OPEN [F8]</span>
                </button>
              </div>
            </div>
          )}

          {menuTab === 'aircraft' && (
            <div className="flex flex-col gap-2">
              {catalog.map((design) => {
                const isActive = design.id === activeAircraftId;
                const metrics = metricsMap.get(design.id);
                const visualLabel = design.visual?.type === 'gltf' ? 'GLB' : 'PROCEDURAL';
                return (
                  <div
                    key={design.id}
                    className={`flex items-center justify-between gap-4 border px-3.5 py-2.5 transition ${
                      isActive
                        ? 'border-amber-300/60 bg-amber-400/10'
                        : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 font-mono">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: design.colors.accent }}
                        />
                        <span className="truncate text-xs font-semibold text-white">
                          {design.name}
                        </span>
                        <span className="border border-white/15 px-1.5 py-0.5 text-[9px] text-white/50">
                          {visualLabel}
                        </span>
                      </div>
                      {metrics && (
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-white/60 tabular-nums">
                          <span>STALL {Math.round(metrics.stallSpeedKts)} KTS</span>
                          <span>CRZ {Math.round(metrics.cruiseSpeedKts)} KTS</span>
                          <span>MAX {Math.round(metrics.maxSpeedKts)} KTS</span>
                          <span>T/W {metrics.thrustToWeight.toFixed(2)}</span>
                          <span>{design.flight.mass} KG</span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        selectAircraft(design.id);
                        close();
                      }}
                      className={`shrink-0 cursor-pointer rounded border px-3 py-1 font-mono text-[11px] font-semibold transition ${
                        isActive
                          ? 'border-amber-300/60 text-amber-200'
                          : 'border-white/25 text-white/85 hover:border-white/50 hover:bg-white/10'
                      }`}
                    >
                      {isActive ? 'ACTIVE' : 'FLY'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {menuTab === 'multiplayer' && <MultiplayerPanel onClose={close} />}

          {menuTab === 'controls' && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-xs">
              {KEYBINDS.map((item) => (
                <div
                  key={item.action}
                  className="contents"
                >
                  <span className="border-b border-white/5 pb-1.5 text-white/65">
                    {item.action}
                  </span>
                  <span className="border-b border-white/5 pb-1.5 text-right text-white/95">
                    {item.keys}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
