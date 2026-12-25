import {
  Camera,
  HelpCircle,
  Plane,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
} from 'lucide-react';
import { WORLD_ISLANDS } from '@sky/shared';
import { useFlightStore } from '../store/flightStore';
import { useMultiplayerStore } from '../store/multiplayerStore';
import { useAircraftStore } from '../store/aircraftStore';
import { ArtificialHorizon } from './ArtificialHorizon';
import { CompassBar } from './CompassBar';
import { MiniRadar } from './MiniRadar';
import { FriendMarkersOverlay } from './FriendMarkersOverlay';
import { MultiplayerPanel } from './MultiplayerPanel';
import { RadioChat } from './RadioChat';
import { AircraftEditorModal } from './AircraftEditorModal';

export function HudOverlay() {
  const telemetry = useFlightStore((s) => s.telemetry);
  const cameraMode = useFlightStore((s) => s.cameraMode);
  const invertPitch = useFlightStore((s) => s.invertPitch);
  const muted = useFlightStore((s) => s.muted);
  const showControls = useFlightStore((s) => s.showControls);
  const ready = useFlightStore((s) => s.ready);
  const error = useFlightStore((s) => s.error);
  const actions = useFlightStore((s) => s.actions);
  const toggleShowControls = useFlightStore((s) => s.toggleShowControls);
  const remotePlayersMap = useMultiplayerStore((s) => s.players);
  const toast = useMultiplayerStore((s) => s.toast);
  const editorOpen = useAircraftStore((s) => s.editorOpen);
  const openEditor = useAircraftStore((s) => s.openEditor);
  const remotePlayers = Object.values(remotePlayersMap);

  const kts = telemetry.airspeedMs * 1.94384;
  const kmh = telemetry.airspeedMs * 3.6;
  const altM = telemetry.altitudeMsl;
  const aglM = telemetry.altitudeAgl;
  const vsi = telemetry.verticalSpeedMs;

  // Nearest island for distance indicator
  let nearestName = 'Ocean';
  let nearestDistKm = Infinity;
  for (const isl of WORLD_ISLANDS) {
    const d = Math.hypot(isl.position.x - telemetry.worldPos.x, isl.position.z - telemetry.worldPos.z);
    if (d < nearestDistKm) {
      nearestDistKm = d;
      nearestName = isl.name;
    }
  }
  const distKm = nearestDistKm / 1000;

  if (error) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-950/90 p-6 text-white">
        <div className="max-w-md rounded-2xl border border-rose-500/40 bg-slate-900 p-6 text-center shadow-2xl">
          <h2 className="text-lg font-semibold text-rose-400">Engine Initialization Error</h2>
          <p className="mt-2 text-sm text-slate-300">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <FriendMarkersOverlay />
      <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4 text-white">
        {/* Top Bar: Branding, Multiplayer Pill, Compass, Quick Action Controls */}
        <div className="flex items-start justify-between gap-4">
          {/* Left badge + multiplayer status pill */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="pointer-events-auto flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-full border border-white/20 bg-slate-950/45 px-3.5 py-1.5 shadow-lg backdrop-blur-md">
              <Plane className="h-4 w-4 shrink-0 text-amber-400" />
              <div className="leading-tight">
                <div className="text-xs font-bold tracking-wider text-white">HORIZON SKY</div>
                <div className="text-[10px] text-sky-200/80">
                  {nearestName} · {distKm.toFixed(1)} km
                </div>
              </div>
            </div>
            <MultiplayerPanel />
          </div>

        {/* Center compass */}
        <CompassBar headingDeg={telemetry.headingDeg} worldPos={telemetry.worldPos} />

        {/* Right quick-action pills + anchored controls drawer */}
        <div className="pointer-events-auto relative flex flex-wrap justify-end gap-1.5">
          <button
            onClick={openEditor}
            className="flex cursor-pointer items-center gap-1 rounded-full border border-sky-300/45 bg-sky-500/25 px-3 py-1.5 text-xs font-medium text-sky-100 backdrop-blur-md transition hover:bg-sky-500/40"
            title="Aircraft Editor / Hangar (G)"
          >
            <Wrench className="h-3.5 w-3.5" />
            Редактор
          </button>
          <button
            onClick={actions.resetToAirStart}
            className="flex cursor-pointer items-center gap-1 rounded-full border border-amber-300/40 bg-amber-500/25 px-3 py-1.5 text-xs font-medium text-amber-100 backdrop-blur-md transition hover:bg-amber-500/40"
            title="Air Start (T)"
          >
            <Plane className="h-3.5 w-3.5" />
            Air Start
          </button>
          <button
            onClick={actions.resetToRunway}
            className="flex cursor-pointer items-center gap-1 rounded-full border border-white/20 bg-slate-950/45 px-3 py-1.5 text-xs font-medium text-white/90 backdrop-blur-md transition hover:bg-slate-800/70"
            title="Reset to Runway (R)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Runway
          </button>
          <button
            onClick={actions.toggleFbw}
            className={`flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition ${
              telemetry.fbwEnabled
                ? 'border-emerald-400/50 bg-emerald-500/25 text-emerald-100'
                : 'border-white/20 bg-slate-950/45 text-white/65'
            }`}
            title="Toggle Fly-by-Wire (Tab)"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            FBW {telemetry.fbwEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={actions.cycleCamera}
            className="flex cursor-pointer items-center gap-1 rounded-full border border-white/20 bg-slate-950/45 px-3 py-1.5 text-xs font-medium capitalize text-white/90 backdrop-blur-md transition hover:bg-slate-800/70"
            title="Cycle Camera (C)"
          >
            <Camera className="h-3.5 w-3.5" />
            {cameraMode}
          </button>
          <button
            onClick={actions.toggleMute}
            className="cursor-pointer rounded-full border border-white/20 bg-slate-950/45 p-1.5 text-white/90 backdrop-blur-md transition hover:bg-slate-800/70"
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={toggleShowControls}
            className={`cursor-pointer rounded-full border p-1.5 backdrop-blur-md transition ${
              showControls
                ? 'border-sky-300/60 bg-sky-500/35 text-white'
                : 'border-white/20 bg-slate-950/45 text-white/90 hover:bg-slate-800/70'
            }`}
            title="Controls Guide (H)"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>

          {/* Collapsible Controls Drawer anchored directly below action buttons */}
          {showControls && (
            <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-2xl border border-white/20 bg-slate-950/80 p-4 text-xs shadow-2xl backdrop-blur-md">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold tracking-wider text-sky-200">FLIGHT CONTROLS</span>
                <button
                  onClick={actions.toggleInvertPitch}
                  className={`cursor-pointer rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                    invertPitch ? 'bg-amber-400 text-slate-950' : 'bg-white/15 text-white/80'
                  }`}
                >
                  Invert Pitch: {invertPitch ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 text-[11px] text-slate-200">
                <span className="text-slate-400">Pitch</span>
                <span className="font-mono text-right">W / S · ↑ / ↓</span>
                <span className="text-slate-400">Roll</span>
                <span className="font-mono text-right">A / D · ← / →</span>
                <span className="text-slate-400">Rudder / Steer</span>
                <span className="font-mono text-right">Q / E</span>
                <span className="text-slate-400">Throttle</span>
                <span className="font-mono text-right">Shift / Ctrl / Wheel</span>
                <span className="text-slate-400">Flaps</span>
                <span className="font-mono text-right">F (0 / 50 / 100%)</span>
                <span className="text-slate-400">Brakes</span>
                <span className="font-mono text-right">Space / B</span>
                <span className="text-slate-400">FBW Assist</span>
                <span className="font-mono text-right">Tab</span>
                <span className="text-slate-400">Camera</span>
                <span className="font-mono text-right">C (+ Drag to look)</span>
                <span className="text-slate-400">Runway / Air</span>
                <span className="font-mono text-right">R / T</span>
                <span className="text-slate-400">Radio Chat</span>
                <span className="font-mono text-right">Enter</span>
                <span className="text-slate-400">Aircraft Editor</span>
                <span className="font-mono text-right">G</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center Warning Alerts & Toast */}
      <div className="flex flex-col items-center justify-center gap-2">
        {toast && (
          <div className="rounded-full border border-emerald-300/50 bg-slate-950/75 px-4 py-1.5 text-xs font-semibold tracking-wide text-emerald-200 shadow-lg backdrop-blur-md">
            {toast}
          </div>
        )}
        {!ready && (
          <div className="rounded-full border border-white/20 bg-slate-950/60 px-4 py-1.5 text-xs font-medium tracking-wider text-sky-200 backdrop-blur-md">
            INITIALIZING PHYSICS ENGINE...
          </div>
        )}
        {telemetry.isCrashed && (
          <div className="pointer-events-auto flex flex-col items-center gap-3 rounded-2xl border border-rose-400/50 bg-slate-950/75 px-6 py-4 shadow-2xl backdrop-blur-md">
            <div className="text-lg font-bold tracking-widest text-rose-400">AIRCRAFT DAMAGED</div>
            <div className="flex gap-2">
              <button
                onClick={actions.resetToRunway}
                className="cursor-pointer rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-slate-900 transition hover:bg-slate-200"
              >
                Reset Runway (R)
              </button>
              <button
                onClick={actions.resetToAirStart}
                className="cursor-pointer rounded-full bg-amber-400 px-4 py-1.5 text-xs font-semibold text-slate-900 transition hover:bg-amber-300"
              >
                Air Start (T)
              </button>
            </div>
          </div>
        )}
        {!telemetry.isCrashed && telemetry.isStalling && (
          <div className="animate-pulse rounded-full border border-rose-400/70 bg-rose-600/70 px-4 py-1 font-mono text-xs font-bold tracking-widest text-white shadow-lg backdrop-blur-sm">
            ⚠ STALL — LOWER NOSE &amp; ADD THROTTLE
          </div>
        )}
        {!telemetry.isCrashed && telemetry.isOverspeed && (
          <div className="animate-pulse rounded-full border border-amber-300/70 bg-amber-500/70 px-4 py-1 font-mono text-xs font-bold tracking-widest text-slate-950 shadow-lg backdrop-blur-sm">
            ⚠ OVERSPEED
          </div>
        )}
        {!telemetry.isCrashed && !telemetry.isGrounded && aglM < 25 && vsi < -4 && (
          <div className="rounded-full border border-amber-400/70 bg-amber-600/70 px-4 py-1 font-mono text-xs font-bold tracking-widest text-white shadow-lg backdrop-blur-sm">
            PULL UP
          </div>
        )}
      </div>

      {/* Bottom Instruments Row */}
      <div className="flex items-end justify-between gap-4">
        {/* Left: Radio Chat stacked cleanly above Airspeed, Altitude, Throttle */}
        <div className="flex flex-col items-start">
          <RadioChat />
          <div className="flex items-end gap-2.5">
          {/* Speed */}
          <div className="rounded-2xl border border-white/20 bg-slate-950/45 px-3.5 py-2.5 shadow-lg backdrop-blur-md">
            <div className="text-[9px] font-semibold tracking-widest text-sky-200/80">AIRSPEED</div>
            <div className="flex items-baseline gap-1 font-mono">
              <span className="text-2xl font-bold tabular-nums">{Math.round(kts)}</span>
              <span className="text-[10px] text-white/65">KTS</span>
            </div>
            <div className="font-mono text-[10px] text-white/60">{Math.round(kmh)} km/h</div>
          </div>

          {/* Altitude */}
          <div className="rounded-2xl border border-white/20 bg-slate-950/45 px-3.5 py-2.5 shadow-lg backdrop-blur-md">
            <div className="text-[9px] font-semibold tracking-widest text-sky-200/80">ALTITUDE</div>
            <div className="flex items-baseline gap-1 font-mono">
              <span className="text-2xl font-bold tabular-nums">{Math.round(altM)}</span>
              <span className="text-[10px] text-white/65">M</span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[10px] text-white/65">
              <span>AGL {Math.round(aglM)}m</span>
              <span className={vsi > 0.5 ? 'text-emerald-300' : vsi < -0.5 ? 'text-amber-300' : ''}>
                {vsi >= 0 ? '+' : ''}
                {vsi.toFixed(1)} m/s
              </span>
            </div>
          </div>

          {/* Throttle & Status */}
          <div className="flex flex-col gap-1.5 rounded-2xl border border-white/20 bg-slate-950/45 px-3 py-2.5 shadow-lg backdrop-blur-md">
            <div className="flex items-center justify-between gap-4 font-mono text-[10px]">
              <span className="text-sky-200/80">THR</span>
              <span className="font-bold text-amber-300">{Math.round(telemetry.throttle * 100)}%</span>
            </div>
            <div className="h-2 w-24 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-orange-500 transition-[width] duration-75"
                style={{ width: `${Math.round(telemetry.throttle * 100)}%` }}
              />
            </div>
            <div className="flex items-center gap-2 font-mono text-[10px]">
              <span className={telemetry.flaps > 0 ? 'text-sky-300 font-semibold' : 'text-white/45'}>
                FLP {Math.round(telemetry.flaps * 100)}%
              </span>
              <span className={telemetry.brakes > 0 ? 'text-rose-300 font-semibold' : 'text-white/45'}>
                BRK
              </span>
              <span className="text-white/65">{telemetry.gLoad.toFixed(1)}G</span>
            </div>
          </div>
        </div>
        </div>

        {/* Center: Artificial Horizon */}
        <ArtificialHorizon
          pitchDeg={telemetry.pitchDeg}
          rollDeg={telemetry.rollDeg}
          aoaDeg={telemetry.aoaDeg}
        />

        {/* Right: Wind + Mini Radar */}
        <div className="flex items-end gap-3">
          <div className="hidden flex-col items-end gap-1 rounded-2xl border border-white/20 bg-slate-950/45 px-3 py-2 font-mono text-[10px] text-white/80 backdrop-blur-md sm:flex">
            <div className="flex items-center gap-1 text-sky-200/85">
              <Wind className="h-3 w-3" />
              <span>{telemetry.windSpeedMs.toFixed(1)} m/s</span>
            </div>
            <div className="text-white/55">
              {telemetry.isGrounded
                ? 'GROUND'
                : telemetry.isOnWater
                ? 'WATER'
                : 'AIRBORNE'}
            </div>
          </div>
          <MiniRadar
            headingDeg={telemetry.headingDeg}
            worldPos={telemetry.worldPos}
            remotePlayers={remotePlayers}
          />
        </div>
      </div>
    </div>
    {editorOpen && <AircraftEditorModal />}
    </>
  );
}
