import { useFlightStore } from '../store/flightStore';
import { useMultiplayerStore } from '../store/multiplayerStore';
import { useMothershipStore } from '../store/mothershipStore';
import { useThemeStore } from '../store/themeStore';
import { ArtificialHorizon } from './ArtificialHorizon';
import { CompassBar } from './CompassBar';
import { MiniRadar } from './MiniRadar';
import { FriendMarkersOverlay } from './FriendMarkersOverlay';
import { RadioChat } from './RadioChat';
import { PauseMenu } from './PauseMenu';
import { LookDevPanel } from './LookDevPanel';
import { MothershipHubOverlay } from './MothershipHubOverlay';

export function HudOverlay() {
  const telemetry = useFlightStore((s) => s.telemetry);
  const hudMode = useFlightStore((s) => s.hudMode);
  const menuOpen = useFlightStore((s) => s.menuOpen);
  const ready = useFlightStore((s) => s.ready);
  const error = useFlightStore((s) => s.error);
  const actions = useFlightStore((s) => s.actions);
  const toggleMenuOpen = useFlightStore((s) => s.toggleMenuOpen);
  const openMenuToTab = useFlightStore((s) => s.openMenuToTab);

  const mpStatus = useMultiplayerStore((s) => s.status);
  const remotePlayersMap = useMultiplayerStore((s) => s.players);
  const toast = useMultiplayerStore((s) => s.toast);
  const remotePlayers = Object.values(remotePlayersMap);
  const onlineCount = remotePlayers.length + 1;

  const dockPhase = useMothershipStore((s) => s.dockPhase);
  const mothershipPos = useMothershipStore((s) => s.mothershipWorldPos);
  const mothershipHeadingDeg = useMothershipStore((s) => s.mothershipHeadingDeg);
  const approach = useMothershipStore((s) => s.approach);
  const mothershipActions = useMothershipStore((s) => s.actions);
  const lookDevOpen = useThemeStore((s) => s.panelOpen);
  const toggleLookDev = useThemeStore((s) => s.togglePanelOpen);

  const kts = telemetry.airspeedMs * 1.94384;
  const altM = telemetry.altitudeMsl;
  const aglM = telemetry.altitudeAgl;
  const vsi = telemetry.verticalSpeedMs;
  const thrPct = Math.round(telemetry.throttle * 100);

  if (error) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-950/90 p-6 text-white">
        <div className="max-w-md rounded border border-rose-500/40 bg-slate-900 p-6 text-center font-mono">
          <h2 className="text-sm font-semibold tracking-wider text-rose-400">
            ENGINE INITIALIZATION ERROR
          </h2>
          <p className="mt-2 text-xs text-slate-300">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {hudMode === 'full' && dockPhase === 'flying' && <FriendMarkersOverlay />}
      <MothershipHubOverlay />

      <div className="pointer-events-none fixed inset-0 flex flex-col justify-between px-5 py-4 text-white">
        {/* Top Bar: centered compass + compact right menu */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-4">
          <div />

          <div>
            {hudMode !== 'off' && (
              <CompassBar
                headingDeg={telemetry.headingDeg}
                worldPos={telemetry.worldPos}
                mothershipPos={mothershipPos}
              />
            )}
          </div>

          <div className="pointer-events-auto flex items-center justify-end gap-4">
            {hudMode !== 'off' && mpStatus === 'connected' && (
              <button
                type="button"
                onClick={() => openMenuToTab('multiplayer')}
                className="hud-text-shadow flex cursor-pointer items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-white/85 tabular-nums transition hover:text-white"
                title="Multiplayer Pilots"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                ONLINE {onlineCount}
              </button>
            )}
            {hudMode !== 'off' && (
              <button
                type="button"
                onClick={toggleLookDev}
                className={`hud-text-shadow cursor-pointer border-b font-mono text-[11px] font-semibold tracking-widest transition ${
                  lookDevOpen
                    ? 'border-amber-300 text-amber-300'
                    : 'border-transparent text-white/85 hover:border-amber-300 hover:text-white'
                }`}
                title="Toggle LookDev Studio (F8)"
              >
                LOOKDEV [F8]
              </button>
            )}
            {hudMode !== 'off' && (
              <button
                type="button"
                onClick={toggleMenuOpen}
                className="hud-text-shadow cursor-pointer border-b border-transparent font-mono text-[11px] font-semibold tracking-widest text-white/85 transition hover:border-amber-300 hover:text-white"
                title="Open Flight Menu (Esc)"
              >
                MENU [ESC]
              </button>
            )}
          </div>
        </div>

        {/* Center Alerts & Crash Overlay */}
        <div className="flex flex-col items-center justify-center gap-2">
          {hudMode !== 'off' && toast && (
            <div className="hud-text-shadow font-mono text-[11px] font-semibold tracking-wider text-emerald-200">
              {toast}
            </div>
          )}
          {!ready && (
            <div className="hud-text-shadow font-mono text-xs font-semibold tracking-widest text-sky-100">
              INITIALIZING PHYSICS ENGINE...
            </div>
          )}
          {telemetry.isCrashed && (
            <div className="pointer-events-auto flex flex-col items-center gap-3 rounded border border-rose-400/50 bg-slate-950/85 px-6 py-4 font-mono">
              <div className="text-sm font-bold tracking-widest text-rose-400">
                AIRCRAFT DAMAGED
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={actions.resetToRunway}
                  className="cursor-pointer rounded border border-white/30 bg-white px-4 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-slate-200"
                >
                  Runway (R)
                </button>
                <button
                  type="button"
                  onClick={actions.resetToAirStart}
                  className="cursor-pointer rounded border border-amber-300/60 bg-amber-400 px-4 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-amber-300"
                >
                  Air Start (T)
                </button>
                <button
                  type="button"
                  onClick={mothershipActions.spawnAtMothershipHub}
                  className="cursor-pointer rounded border border-red-400/60 bg-red-500/85 px-4 py-1.5 text-[11px] font-semibold text-white transition hover:bg-red-400"
                >
                  Zanbani Hub
                </button>
              </div>
            </div>
          )}
          {hudMode !== 'off' &&
            dockPhase === 'flying' &&
            approach.active &&
            !telemetry.isCrashed && (
              <div
                className={`hud-text-shadow flex flex-col items-center gap-0.5 rounded border px-4 py-1.5 font-mono backdrop-blur-[2px] ${
                  approach.aligned && !approach.tooFast
                    ? 'border-emerald-400/60 bg-emerald-950/45 text-emerald-200'
                    : 'border-amber-400/60 bg-amber-950/45 text-amber-200'
                }`}
              >
                <div className="text-[11px] font-bold tracking-widest">
                  {approach.tooFast
                    ? 'ZANBANI BAY — REDUCE SPEED'
                    : !approach.aligned
                    ? 'ZANBANI BAY — ALIGN REAR'
                    : 'ZANBANI BAY — CLEAR TO ENTER'}
                </div>
                <div className="text-[10px] tabular-nums opacity-90">
                  DIST {Math.round(approach.distanceM)}M · CLOSING{' '}
                  {Math.round(approach.closingSpeedMs * 1.94384)} KTS
                </div>
              </div>
            )}
          {hudMode !== 'off' && !telemetry.isCrashed && telemetry.isStalling && (
            <div className="hud-text-shadow animate-pulse font-mono text-xs font-bold tracking-widest text-rose-400">
              STALL — LOWER NOSE
            </div>
          )}
          {hudMode !== 'off' && !telemetry.isCrashed && telemetry.isOverspeed && (
            <div className="hud-text-shadow animate-pulse font-mono text-xs font-bold tracking-widest text-amber-300">
              OVERSPEED
            </div>
          )}
          {hudMode !== 'off' && !telemetry.isCrashed && !telemetry.isGrounded && aglM < 25 && vsi < -4 && (
            <div className="hud-text-shadow font-mono text-xs font-bold tracking-widest text-amber-400">
              PULL UP
            </div>
          )}
        </div>

        {/* Bottom Instruments Row */}
        <div className="flex items-end justify-between gap-4">
          {/* Left: borderless RadioChat stacked above minimalist telemetry */}
          <div className="flex flex-col items-start">
            {hudMode !== 'off' && <RadioChat />}

            {hudMode !== 'off' && dockPhase !== 'docked' && (
              <div className="hud-text-shadow flex items-end gap-4 font-mono">
                {/* SPD (KTS only) */}
                <div>
                  <div className="text-[9px] tracking-widest text-white/60">SPD</div>
                  <div className="flex items-baseline gap-1 leading-none">
                    <span className="text-3xl font-semibold tabular-nums">
                      {String(Math.max(0, Math.round(kts))).padStart(3, '0')}
                    </span>
                    <span className="text-[10px] text-white/70">KTS</span>
                  </div>
                </div>

                <div className="h-9 w-px bg-white/25" />

                {/* ALT (MSL + AGL + VSI) */}
                <div>
                  <div className="text-[9px] tracking-widest text-white/60">ALT</div>
                  <div className="flex items-baseline gap-1 leading-none">
                    <span className="text-3xl font-semibold tabular-nums">
                      {Math.round(altM)}
                    </span>
                    <span className="text-[10px] text-white/70">M</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] tabular-nums text-white/75">
                    <span>AGL {Math.round(aglM)}</span>
                    <span
                      className={
                        vsi > 0.5
                          ? 'text-emerald-300'
                          : vsi < -0.5
                          ? 'text-amber-300'
                          : 'text-white/70'
                      }
                    >
                      {vsi >= 0 ? '+' : ''}
                      {vsi.toFixed(1)}
                    </span>
                  </div>
                </div>

                <div className="h-9 w-px bg-white/25" />

                {/* THR + status line */}
                <div className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-4 leading-none">
                    <span className="text-[9px] tracking-widest text-white/60">THR</span>
                    <span className="text-xs font-semibold text-amber-300 tabular-nums">
                      {thrPct}%
                    </span>
                  </div>
                  <div className="h-[3px] w-24 bg-white/25">
                    <div
                      className="h-full bg-amber-300 transition-[width] duration-75"
                      style={{ width: `${thrPct}%` }}
                    />
                  </div>
                  <div className="flex items-center gap-2.5 text-[10px] tracking-wider tabular-nums">
                    <span className={telemetry.flaps > 0 ? 'font-semibold text-sky-300' : 'text-white/45'}>
                      FLP {Math.round(telemetry.flaps * 100)}%
                    </span>
                    <span className={telemetry.brakes > 0 ? 'font-semibold text-rose-300' : 'text-white/45'}>
                      BRK
                    </span>
                    <span className={telemetry.fbwEnabled ? 'font-semibold text-emerald-300' : 'text-white/45'}>
                      FBW
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Center: Artificial Horizon */}
          <div>
            {hudMode === 'full' && dockPhase !== 'docked' && (
              <ArtificialHorizon
                pitchDeg={telemetry.pitchDeg}
                rollDeg={telemetry.rollDeg}
                aoaDeg={telemetry.aoaDeg}
              />
            )}
          </div>

          {/* Right: Mini Radar */}
          <div>
            {hudMode === 'full' && dockPhase !== 'docked' && (
              <MiniRadar
                headingDeg={telemetry.headingDeg}
                worldPos={telemetry.worldPos}
                remotePlayers={remotePlayers}
                mothershipPos={mothershipPos}
                mothershipHeadingDeg={mothershipHeadingDeg}
              />
            )}
          </div>
        </div>
      </div>

      <LookDevPanel />
      {menuOpen && <PauseMenu />}
    </>
  );
}
