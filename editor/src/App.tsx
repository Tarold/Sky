import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILTIN_AIRCRAFT_DESIGNS,
  MAX_AIRCRAFT_NAME_LENGTH,
  cloneAircraftDesign,
  computeAutoBalancedFlight,
  computeCockpitEyeOffset,
  computeWingtipPositions,
  estimateFlightMetrics,
  parseAircraftDesignJson,
  sanitizeAircraftDesign,
  type AircraftDesign,
  type EngineType,
  type TailLayout,
  type Vec3,
  type WingLayout,
} from '@sky/shared';
import { StudioViewport } from './components/StudioViewport';
import {
  loadStudioGltfFile,
  type StudioGltfAsset,
} from './scene/GltfStudioInspector';
import type { OverlayVisibility } from './scene/StudioDebugOverlays';
import { WorldStudio } from './world/WorldStudio';

type StudioMode = 'aircraft' | 'world';
type StudioTab = 'visual' | 'physics' | 'export';

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}

function SliderRow({ label, value, min, max, step, unit = '', onChange }: SliderRowProps) {
  const decimals = step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0;
  return (
    <label className="flex flex-col gap-1">
      <div className="flex items-center justify-between font-mono text-[11px]">
        <span className="text-white/65">{label}</span>
        <span className="tabular-nums text-sky-200">
          {value.toFixed(decimals)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-sky-400"
      />
    </label>
  );
}

interface Vec3InputsProps {
  label: string;
  value: Vec3;
  step?: number;
  onChange: (v: Vec3) => void;
}

function Vec3Inputs({ label, value, step = 0.1, onChange }: Vec3InputsProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-mono text-[10px] uppercase tracking-wider text-white/55">
        {label}
      </span>
      <div className="grid grid-cols-3 gap-1.5">
        {(['x', 'y', 'z'] as const).map((axis) => (
          <label
            key={axis}
            className="flex items-center gap-1 rounded border border-white/15 bg-slate-900 px-1.5 py-1 font-mono text-[11px]"
          >
            <span className="text-white/40">{axis.toUpperCase()}</span>
            <input
              type="number"
              step={step}
              value={value[axis]}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                onChange({ ...value, [axis]: Number.isFinite(n) ? n : 0 });
              }}
              className="w-full min-w-0 bg-transparent text-right tabular-nums text-white outline-none"
            />
          </label>
        ))}
      </div>
    </div>
  );
}

export function App() {
  const [studioMode, setStudioMode] = useState<StudioMode>('aircraft');
  const [design, setDesign] = useState<AircraftDesign>(() =>
    cloneAircraftDesign(BUILTIN_AIRCRAFT_DESIGNS[0])
  );
  const [tab, setTab] = useState<StudioTab>('visual');
  const [overlays, setOverlays] = useState<OverlayVisibility>({
    axes: true,
    com: true,
    gear: true,
    anchors: true,
  });
  const [gltfAsset, setGltfAsset] = useState<StudioGltfAsset | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const glbInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      gltfAsset?.dispose();
    };
  }, [gltfAsset]);

  const metrics = useMemo(() => estimateFlightMetrics(design), [design]);
  const cleanJson = useMemo(
    () => JSON.stringify(sanitizeAircraftDesign(design), null, 2),
    [design]
  );

  const flash = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleLoadGltfFile = async (file: File) => {
    try {
      const overrides = design.visual?.type === 'gltf' ? design.visual.nodes : undefined;
      const asset = await loadStudioGltfFile(file, overrides);
      setGltfAsset((prev) => {
        prev?.dispose();
        return asset;
      });
      setDesign((d) => ({
        ...d,
        visual: {
          type: 'gltf',
          modelUrl: `/aircraft/models/${file.name}`,
          scale: d.visual?.type === 'gltf' ? d.visual.scale ?? 1 : 1,
          offset: d.visual?.type === 'gltf' ? d.visual.offset ?? { x: 0, y: 0, z: 0 } : { x: 0, y: 0, z: 0 },
          rotationDeg:
            d.visual?.type === 'gltf'
              ? d.visual.rotationDeg ?? { x: 0, y: 0, z: 0 }
              : { x: 0, y: 0, z: 0 },
          ...(overrides ? { nodes: overrides } : {}),
        },
      }));
      setTab('visual');
      flash(`Loaded ${file.name}`);
    } catch (err) {
      flash(`GLB error: ${err instanceof Error ? err.message : 'failed to parse'}`);
    }
  };

  const handleImportJson = async (file: File) => {
    const text = await file.text();
    const parsed = parseAircraftDesignJson(text);
    if (!parsed) {
      flash('Invalid aircraft JSON file');
      return;
    }
    setDesign(parsed);
    flash(`Imported ${parsed.name}`);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([cleanJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${design.id || 'aircraft'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash(`Exported ${design.id}.json`);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(cleanJson);
      flash('Copied JSON to clipboard');
    } catch {
      flash('Clipboard permission denied');
    }
  };

  const updateAirframe = <K extends keyof AircraftDesign['airframe']>(
    key: K,
    value: AircraftDesign['airframe'][K]
  ) => {
    setDesign((d) => ({ ...d, airframe: { ...d.airframe, [key]: value } }));
  };

  const updateFlight = <K extends keyof AircraftDesign['flight']>(
    key: K,
    value: AircraftDesign['flight'][K]
  ) => {
    setDesign((d) => ({ ...d, flight: { ...d.flight, [key]: value } }));
  };

  const isGltf = design.visual?.type === 'gltf';
  const gltfVisual = design.visual?.type === 'gltf' ? design.visual : null;
  const computedTips = computeWingtipPositions(design);
  const computedEye = computeCockpitEyeOffset(design);

  const modeSwitcher = (
    <div className="flex items-center rounded border border-white/15 bg-slate-950 p-0.5 font-mono text-[10px] font-bold tracking-wider">
      <button
        type="button"
        onClick={() => setStudioMode('aircraft')}
        className={`cursor-pointer rounded px-2.5 py-1 transition ${
          studioMode === 'aircraft'
            ? 'bg-sky-500/25 text-sky-200'
            : 'text-white/50 hover:text-white/85'
        }`}
      >
        AIRCRAFT
      </button>
      <button
        type="button"
        onClick={() => setStudioMode('world')}
        className={`cursor-pointer rounded px-2.5 py-1 transition ${
          studioMode === 'world'
            ? 'bg-amber-400/25 text-amber-200'
            : 'text-white/50 hover:text-white/85'
        }`}
      >
        WORLD
      </button>
    </div>
  );

  if (studioMode === 'world') {
    return <WorldStudio modeSwitcher={modeSwitcher} />;
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-white">
      {/* Hidden file inputs */}
      <input
        ref={glbInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleLoadGltfFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportJson(f);
          e.target.value = '';
        }}
      />

      {/* Top Studio Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-slate-900 px-4">
        <div className="flex items-center gap-4">
          {modeSwitcher}
          <div className="font-mono text-xs font-bold tracking-widest text-white">
            HORIZON SKY <span className="text-sky-400">AIRCRAFT STUDIO</span>
          </div>
          <select
            value={
              BUILTIN_AIRCRAFT_DESIGNS.some((p) => p.id === design.id) ? design.id : ''
            }
            onChange={(e) => {
              const preset = BUILTIN_AIRCRAFT_DESIGNS.find((p) => p.id === e.target.value);
              if (preset) {
                setDesign(cloneAircraftDesign(preset));
                flash(`Preset: ${preset.name}`);
              }
            }}
            className="rounded border border-white/15 bg-slate-950 px-2.5 py-1 font-mono text-xs text-white outline-none focus:border-sky-400"
          >
            <option value="" disabled>
              Select preset...
            </option>
            {BUILTIN_AIRCRAFT_DESIGNS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {statusMessage && (
            <span className="font-mono text-[11px] text-emerald-300">
              {statusMessage}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          {/* Debug Overlay Toggles */}
          <div className="mr-2 flex items-center gap-1 border-r border-white/10 pr-3">
            {(['axes', 'com', 'gear', 'anchors'] as (keyof OverlayVisibility)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setOverlays((o) => ({ ...o, [k]: !o[k] }))}
                className={`cursor-pointer rounded border px-2 py-1 uppercase transition ${
                  overlays[k]
                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                    : 'border-white/15 text-white/45 hover:text-white/80'
                }`}
              >
                {k}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => glbInputRef.current?.click()}
            className="cursor-pointer rounded border border-sky-400/50 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-100 transition hover:bg-sky-500/30"
          >
            LOAD .GLB
          </button>
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="cursor-pointer rounded border border-white/20 px-2.5 py-1 text-white/85 transition hover:bg-white/10"
          >
            IMPORT JSON
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="cursor-pointer rounded border border-amber-300/60 bg-amber-400/15 px-2.5 py-1 font-semibold text-amber-200 transition hover:bg-amber-400/30"
          >
            EXPORT JSON
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1">
        {/* 3D Viewport */}
        <div className="min-w-0 flex-1">
          <StudioViewport
            design={design}
            gltfAsset={gltfAsset}
            overlays={overlays}
            onDropGltfFile={(file) => void handleLoadGltfFile(file)}
          />
        </div>

        {/* Right Inspector Sidebar */}
        <aside className="flex w-96 shrink-0 flex-col border-l border-white/10 bg-slate-900">
          {/* Tabs */}
          <div className="flex border-b border-white/10">
            {([
              { id: 'visual', label: 'VISUAL / GLB' },
              { id: 'physics', label: 'PHYSICS' },
              { id: 'export', label: 'JSON EXPORT' },
            ] as { id: StudioTab; label: string }[]).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex-1 cursor-pointer border-b-2 py-2.5 font-mono text-[10px] font-semibold tracking-wider transition ${
                  tab === t.id
                    ? 'border-sky-400 text-sky-200'
                    : 'border-transparent text-white/50 hover:text-white/85'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {tab === 'visual' && (
              <div className="flex flex-col gap-4">
                {/* Visual Mode Toggle */}
                <div>
                  <div className="mb-1.5 font-mono text-[10px] tracking-widest text-white/50">
                    VISUAL SOURCE
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, visual: { type: 'procedural' } }))}
                      className={`cursor-pointer rounded border py-1.5 transition ${
                        !isGltf
                          ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                          : 'border-white/15 text-white/60 hover:bg-white/5'
                      }`}
                    >
                      Procedural
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDesign((d) => ({
                          ...d,
                          visual:
                            d.visual?.type === 'gltf'
                              ? d.visual
                              : {
                                  type: 'gltf',
                                  modelUrl: '/aircraft/models/my-plane.glb',
                                  scale: 1,
                                  offset: { x: 0, y: 0, z: 0 },
                                  rotationDeg: { x: 0, y: 0, z: 0 },
                                },
                        }))
                      }
                      className={`cursor-pointer rounded border py-1.5 transition ${
                        isGltf
                          ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                          : 'border-white/15 text-white/60 hover:bg-white/5'
                      }`}
                    >
                      Blender GLB
                    </button>
                  </div>
                </div>

                {/* Livery Accent Color */}
                <label className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-white/65">Accent / Livery</span>
                  <input
                    type="color"
                    value={design.colors.accent}
                    onChange={(e) =>
                      setDesign((d) => ({
                        ...d,
                        colors: { ...d.colors, accent: e.target.value },
                      }))
                    }
                    className="h-6 w-12 cursor-pointer rounded border border-white/20 bg-transparent"
                  />
                </label>

                {!isGltf ? (
                  <div className="flex flex-col gap-3 border-t border-white/10 pt-3">
                    <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                      <label className="flex flex-col gap-1">
                        <span className="text-white/55">Wing Layout</span>
                        <select
                          value={design.airframe.wingLayout}
                          onChange={(e) => updateAirframe('wingLayout', e.target.value as WingLayout)}
                          className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                        >
                          <option value="high">High</option>
                          <option value="mid">Mid</option>
                          <option value="low">Low</option>
                          <option value="biplane">Biplane</option>
                          <option value="delta">Delta</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-white/55">Tail Layout</span>
                        <select
                          value={design.airframe.tailLayout}
                          onChange={(e) => updateAirframe('tailLayout', e.target.value as TailLayout)}
                          className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                        >
                          <option value="conventional">Conventional</option>
                          <option value="t-tail">T-Tail</option>
                          <option value="v-tail">V-Tail</option>
                          <option value="twin">Twin</option>
                        </select>
                      </label>
                    </div>

                    <label className="flex flex-col gap-1 font-mono text-[11px]">
                      <span className="text-white/55">Engine Type</span>
                      <select
                        value={design.airframe.engineType}
                        onChange={(e) => updateAirframe('engineType', e.target.value as EngineType)}
                        className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                      >
                        <option value="prop_nose">Single Prop</option>
                        <option value="twin_prop">Twin Prop</option>
                        <option value="jet_single">Single Jet</option>
                        <option value="jet_twin">Twin Jet</option>
                      </select>
                    </label>

                    <SliderRow label="Fuselage Length" value={design.airframe.fuselageLength} min={4.5} max={14} step={0.1} unit="m" onChange={(v) => updateAirframe('fuselageLength', v)} />
                    <SliderRow label="Wingspan" value={design.airframe.wingspan} min={6} max={22} step={0.2} unit="m" onChange={(v) => updateAirframe('wingspan', v)} />
                    <SliderRow label="Wing Chord" value={design.airframe.wingChord} min={1} max={3.8} step={0.05} unit="m" onChange={(v) => updateAirframe('wingChord', v)} />
                    <SliderRow label="Wing Sweep" value={design.airframe.wingSweepDeg} min={-10} max={45} step={1} unit="°" onChange={(v) => updateAirframe('wingSweepDeg', v)} />
                    <SliderRow label="Gear Height" value={design.airframe.gearHeight} min={0.6} max={2.0} step={0.05} unit="m" onChange={(v) => updateAirframe('gearHeight', v)} />
                  </div>
                ) : (
                  gltfVisual && (
                    <div className="flex flex-col gap-3 border-t border-white/10 pt-3">
                      <button
                        type="button"
                        onClick={() => glbInputRef.current?.click()}
                        className="cursor-pointer rounded border border-dashed border-sky-400/50 bg-sky-500/10 px-3 py-2.5 font-mono text-[11px] text-sky-100 transition hover:bg-sky-500/20"
                      >
                        {gltfAsset ? `Replace GLB (${gltfAsset.report.fileName})` : 'Browse or Drop Local .GLB / .GLTF'}
                      </button>

                      <label className="flex flex-col gap-1 font-mono text-[11px]">
                        <span className="text-white/55">Model URL (in game)</span>
                        <input
                          type="text"
                          value={gltfVisual.modelUrl}
                          onChange={(e) =>
                            setDesign((d) => ({
                              ...d,
                              visual:
                                d.visual?.type === 'gltf'
                                  ? { ...d.visual, modelUrl: e.target.value }
                                  : d.visual,
                            }))
                          }
                          className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white outline-none focus:border-sky-400"
                        />
                      </label>

                      <SliderRow
                        label="Uniform Scale"
                        value={typeof gltfVisual.scale === 'number' ? gltfVisual.scale : 1}
                        min={0.1}
                        max={5}
                        step={0.05}
                        unit="x"
                        onChange={(v) =>
                          setDesign((d) => ({
                            ...d,
                            visual:
                              d.visual?.type === 'gltf' ? { ...d.visual, scale: v } : d.visual,
                          }))
                        }
                      />

                      <Vec3Inputs
                        label="Offset (m)"
                        value={gltfVisual.offset ?? { x: 0, y: 0, z: 0 }}
                        step={0.05}
                        onChange={(v) =>
                          setDesign((d) => ({
                            ...d,
                            visual:
                              d.visual?.type === 'gltf' ? { ...d.visual, offset: v } : d.visual,
                          }))
                        }
                      />

                      <Vec3Inputs
                        label="Rotation (deg)"
                        value={gltfVisual.rotationDeg ?? { x: 0, y: 0, z: 0 }}
                        step={1}
                        onChange={(v) =>
                          setDesign((d) => ({
                            ...d,
                            visual:
                              d.visual?.type === 'gltf'
                                ? { ...d.visual, rotationDeg: v }
                                : d.visual,
                          }))
                        }
                      />

                      {gltfAsset && (
                        <div className="rounded border border-white/10 bg-slate-950/70 p-2.5 font-mono text-[10px]">
                          <div className="mb-1.5 font-semibold tracking-wider text-sky-300">
                            GLB INSPECTION
                          </div>
                          <div className="mb-2 flex justify-between text-white/70 tabular-nums">
                            <span>
                              {gltfAsset.report.dimensions.spanX}×
                              {gltfAsset.report.dimensions.heightY}×
                              {gltfAsset.report.dimensions.lengthZ}m
                            </span>
                            <span>
                              {gltfAsset.report.meshCount} meshes · {gltfAsset.report.triangleCount} tris
                            </span>
                          </div>
                          <div className="flex flex-col gap-1">
                            {gltfAsset.report.matches.map((m) => (
                              <div key={m.slot} className="flex items-center justify-between">
                                <span className="text-white/60">{m.expected}</span>
                                <span
                                  className={
                                    m.matched.length > 0
                                      ? 'font-semibold text-emerald-300'
                                      : 'text-white/30'
                                  }
                                >
                                  {m.matched.length > 0 ? m.matched.join(', ') : '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                )}

                {/* Attachment Overrides */}
                <div className="flex flex-col gap-2.5 border-t border-white/10 pt-3">
                  <div className="font-mono text-[10px] tracking-widest text-white/50">
                    ATTACHMENTS (OPTIONAL)
                  </div>
                  <Vec3Inputs
                    label="Cockpit Eye Offset"
                    value={computedEye}
                    step={0.05}
                    onChange={(v) =>
                      setDesign((d) => ({
                        ...d,
                        attachments: { ...d.attachments, cockpitEyeOffset: v },
                      }))
                    }
                  />
                  <Vec3Inputs
                    label="Wingtip Left Trail"
                    value={computedTips.left}
                    step={0.1}
                    onChange={(v) =>
                      setDesign((d) => ({
                        ...d,
                        attachments: { ...d.attachments, wingtipLeft: v },
                      }))
                    }
                  />
                  <Vec3Inputs
                    label="Wingtip Right Trail"
                    value={computedTips.right}
                    step={0.1}
                    onChange={(v) =>
                      setDesign((d) => ({
                        ...d,
                        attachments: { ...d.attachments, wingtipRight: v },
                      }))
                    }
                  />
                </div>
              </div>
            )}

            {tab === 'physics' && (
              <div className="flex flex-col gap-3.5">
                {/* Live Estimated Metrics */}
                <div className="grid grid-cols-3 gap-2 rounded border border-white/10 bg-slate-950/75 p-2.5 font-mono">
                  <div>
                    <div className="text-[9px] text-white/45">STALL</div>
                    <div className="text-sm font-semibold tabular-nums text-rose-300">
                      {Math.round(metrics.stallSpeedKts)} <span className="text-[9px]">KTS</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/45">CRUISE</div>
                    <div className="text-sm font-semibold tabular-nums text-sky-300">
                      {Math.round(metrics.cruiseSpeedKts)} <span className="text-[9px]">KTS</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/45">MAX</div>
                    <div className="text-sm font-semibold tabular-nums text-amber-300">
                      {Math.round(metrics.maxSpeedKts)} <span className="text-[9px]">KTS</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/45">WING LOAD</div>
                    <div className="text-xs tabular-nums text-white/85">
                      {metrics.wingLoadingKgM2.toFixed(0)} kg/m²
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/45">T/W</div>
                    <div className="text-xs tabular-nums text-white/85">
                      {metrics.thrustToWeight.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-white/45">AREA</div>
                    <div className="text-xs tabular-nums text-white/85">
                      {metrics.wingAreaM2.toFixed(1)} m²
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const balanced = computeAutoBalancedFlight(design.airframe);
                    setDesign((d) => ({ ...d, flight: balanced }));
                    flash('Applied auto-balanced flight physics');
                  }}
                  className="cursor-pointer rounded border border-sky-400/45 bg-sky-500/15 py-1.5 font-mono text-[11px] font-semibold text-sky-100 transition hover:bg-sky-500/30"
                >
                  AUTO-BALANCE FROM AIRFRAME
                </button>

                <SliderRow label="Mass" value={design.flight.mass} min={450} max={6000} step={10} unit=" kg" onChange={(v) => updateFlight('mass', v)} />
                <SliderRow label="Max Thrust" value={design.flight.maxThrust} min={2500} max={45000} step={100} unit=" N" onChange={(v) => updateFlight('maxThrust', v)} />
                <SliderRow label="Max Speed" value={design.flight.maxSpeedMs} min={65} max={260} step={1} unit=" m/s" onChange={(v) => updateFlight('maxSpeedMs', v)} />
                <SliderRow label="Wingspan" value={design.airframe.wingspan} min={6} max={22} step={0.2} unit=" m" onChange={(v) => updateAirframe('wingspan', v)} />
                <SliderRow label="Wing Chord" value={design.airframe.wingChord} min={1} max={3.8} step={0.05} unit=" m" onChange={(v) => updateAirframe('wingChord', v)} />
                <SliderRow label="CL₀ (Base Lift)" value={design.flight.cl0} min={0.15} max={0.65} step={0.01} onChange={(v) => updateFlight('cl0', v)} />
                <SliderRow label="CD₀ (Drag)" value={design.flight.cd0} min={0.014} max={0.065} step={0.001} onChange={(v) => updateFlight('cd0', v)} />
                <SliderRow label="Stall Angle" value={design.flight.stallAngleDeg} min={11} max={24} step={0.5} unit="°" onChange={(v) => updateFlight('stallAngleDeg', v)} />
                <SliderRow label="Gear Height" value={design.airframe.gearHeight} min={0.6} max={2.0} step={0.05} unit=" m" onChange={(v) => updateAirframe('gearHeight', v)} />
                <SliderRow label="Pitch Authority" value={design.flight.pitchAuthority} min={800} max={14000} step={100} onChange={(v) => updateFlight('pitchAuthority', v)} />
                <SliderRow label="Roll Authority" value={design.flight.rollAuthority} min={800} max={14000} step={100} onChange={(v) => updateFlight('rollAuthority', v)} />
                <SliderRow label="Yaw Authority" value={design.flight.yawAuthority} min={800} max={14000} step={100} onChange={(v) => updateFlight('yawAuthority', v)} />
              </div>
            )}

            {tab === 'export' && (
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 font-mono text-[11px]">
                  <span className="text-white/55">Aircraft ID</span>
                  <input
                    type="text"
                    value={design.id}
                    maxLength={40}
                    onChange={(e) => setDesign((d) => ({ ...d, id: e.target.value }))}
                    className="rounded border border-white/15 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-sky-400"
                  />
                </label>
                <label className="flex flex-col gap-1 font-mono text-[11px]">
                  <span className="text-white/55">Display Name</span>
                  <input
                    type="text"
                    value={design.name}
                    maxLength={MAX_AIRCRAFT_NAME_LENGTH}
                    onChange={(e) => setDesign((d) => ({ ...d, name: e.target.value }))}
                    className="rounded border border-white/15 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-sky-400"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="cursor-pointer rounded border border-white/20 bg-white/5 py-1.5 text-white/90 transition hover:bg-white/10"
                  >
                    COPY JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="cursor-pointer rounded border border-amber-300/60 bg-amber-400/15 py-1.5 font-semibold text-amber-200 transition hover:bg-amber-400/30"
                  >
                    DOWNLOAD .JSON
                  </button>
                </div>

                <pre className="max-h-[46vh] overflow-auto rounded border border-white/10 bg-slate-950 p-3 font-mono text-[10px] leading-relaxed text-sky-100/85">
                  {cleanJson}
                </pre>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
