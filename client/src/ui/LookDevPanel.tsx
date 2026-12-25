import { useState, type ReactNode } from 'react';
import {
  serializeVisualTheme,
  serializeWorldMap,
  type IslandBiome,
  type ToneMappingMode,
} from '@sky/shared';
import { useThemeStore } from '../store/themeStore';
import { useWorldStore } from '../store/worldStore';

type SectionId =
  | 'lighting'
  | 'fog'
  | 'sky'
  | 'clouds'
  | 'ocean'
  | 'terrain'
  | 'json'
  | 'worldMap';

const TONE_MAPPINGS: readonly ToneMappingMode[] = [
  'ACESFilmic',
  'Reinhard',
  'Neutral',
  'Linear',
];

const BIOME_TABS: { id: IslandBiome; label: string }[] = [
  { id: 'hub', label: 'Hub' },
  { id: 'volcano', label: 'Volcano' },
  { id: 'lighthouse', label: 'Lighthouse' },
  { id: 'atoll', label: 'Atoll' },
];

interface SectionProps {
  id: SectionId;
  title: string;
  open: boolean;
  onToggle: (id: SectionId) => void;
  children: ReactNode;
}

function Section({ id, title, open, onToggle, children }: SectionProps) {
  return (
    <div className="border-b border-white/10">
      <button
        type="button"
        onClick={() => onToggle(id)}
        className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left font-mono text-[10px] font-semibold tracking-widest text-white/80 transition hover:bg-white/[0.05] hover:text-white"
      >
        <span>{title}</span>
        <span className="text-white/45">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="flex flex-col gap-2.5 px-3 pb-3 pt-1">{children}</div>}
    </div>
  );
}

interface ColorRowProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

function ColorRow({ label, value, onChange }: ColorRowProps) {
  return (
    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
      <span className="text-white/65">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] uppercase tabular-nums text-white/45">{value}</span>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-5 w-7 cursor-pointer rounded border border-white/20 bg-transparent p-0"
        />
      </div>
    </div>
  );
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (val: number) => void;
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
}: SliderRowProps) {
  const decimals = step < 0.0001 ? 5 : step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0;
  return (
    <label className="flex flex-col gap-1">
      <div className="flex items-center justify-between font-mono text-[10px]">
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
        onPointerUp={(e) => e.currentTarget.blur()}
        className="h-1.5 w-full cursor-pointer accent-amber-300"
      />
    </label>
  );
}

export function LookDevPanel() {
  const panelOpen = useThemeStore((s) => s.panelOpen);
  const presets = useThemeStore((s) => s.presets);
  const selectedPresetId = useThemeStore((s) => s.selectedPresetId);
  const activeTheme = useThemeStore((s) => s.activeTheme);
  const isDirty = useThemeStore((s) => s.isDirty);
  const setPanelOpen = useThemeStore((s) => s.setPanelOpen);
  const selectPreset = useThemeStore((s) => s.selectPreset);
  const updateTheme = useThemeStore((s) => s.updateTheme);
  const resetToPreset = useThemeStore((s) => s.resetToPreset);
  const importThemeJson = useThemeStore((s) => s.importThemeJson);
  const activeMap = useWorldStore((s) => s.activeMap);
  const isCustomMap = useWorldStore((s) => s.isCustomMap);
  const importWorldMapJson = useWorldStore((s) => s.importWorldMapJson);
  const resetWorldMap = useWorldStore((s) => s.resetWorldMap);

  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>({
    lighting: true,
    fog: false,
    sky: false,
    clouds: false,
    ocean: false,
    terrain: false,
    json: false,
    worldMap: false,
  });
  const [activeBiome, setActiveBiome] = useState<IslandBiome>('hub');
  const [importOpen, setImportOpen] = useState(false);
  const [jsonDraft, setJsonDraft] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [mapImportOpen, setMapImportOpen] = useState(false);
  const [mapJsonDraft, setMapJsonDraft] = useState('');
  const [mapStatusMsg, setMapStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!panelOpen) return null;

  const toggleSection = (id: SectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const flashStatus = (kind: 'ok' | 'err', text: string) => {
    setStatusMsg({ kind, text });
    window.setTimeout(() => {
      setStatusMsg((curr) => (curr?.text === text ? null : curr));
    }, 3000);
  };

  const handleCopyJson = async () => {
    const json = serializeVisualTheme(activeTheme, true);
    try {
      await navigator.clipboard.writeText(json);
      flashStatus('ok', 'Copied theme JSON to clipboard.');
    } catch {
      setJsonDraft(json);
      setImportOpen(true);
      flashStatus('err', 'Clipboard blocked — JSON placed in editor below.');
    }
  };

  const handleApplyJson = () => {
    const res = importThemeJson(jsonDraft);
    if (res.ok) {
      flashStatus('ok', 'Imported theme JSON.');
    } else {
      flashStatus('err', res.error ?? 'Failed to parse JSON.');
    }
  };

  const flashMapStatus = (kind: 'ok' | 'err', text: string) => {
    setMapStatusMsg({ kind, text });
    window.setTimeout(() => {
      setMapStatusMsg((curr) => (curr?.text === text ? null : curr));
    }, 3000);
  };

  const handleCopyMapJson = async () => {
    const json = serializeWorldMap(activeMap, true);
    try {
      await navigator.clipboard.writeText(json);
      flashMapStatus('ok', 'Copied WorldMap JSON to clipboard.');
    } catch {
      setMapJsonDraft(json);
      setMapImportOpen(true);
      flashMapStatus('err', 'Clipboard blocked — JSON placed in editor below.');
    }
  };

  const handleApplyMapJson = () => {
    const res = importWorldMapJson(mapJsonDraft);
    if (res.ok) {
      flashMapStatus('ok', 'Applied WorldMap JSON live.');
    } else {
      flashMapStatus('err', res.error ?? 'Failed to parse WorldMap JSON.');
    }
  };

  return (
    <aside
      data-ui-panel="lookdev"
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto fixed top-12 right-4 bottom-4 z-30 flex w-88 max-w-[calc(100vw-2rem)] flex-col rounded border border-white/15 bg-slate-950/90 text-white shadow-2xl backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-bold tracking-widest text-amber-300">
            LOOKDEV STUDIO
          </span>
          <span className="rounded border border-white/15 px-1 py-0.5 font-mono text-[9px] text-white/50">
            F8
          </span>
        </div>
        <button
          type="button"
          onClick={() => setPanelOpen(false)}
          className="cursor-pointer rounded border border-white/20 px-2 py-0.5 font-mono text-[10px] text-white/75 transition hover:border-white/45 hover:bg-white/10 hover:text-white"
        >
          CLOSE
        </button>
      </div>

      {/* Preset Toolbar */}
      <div className="flex flex-col gap-2 border-b border-white/10 px-3 py-2.5">
        <div className="flex items-center justify-between font-mono text-[10px]">
          <span className="tracking-wider text-white/50">PRESET</span>
          {isDirty && (
            <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
              MODIFIED
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedPresetId}
            onChange={(e) => {
              selectPreset(e.target.value);
              e.currentTarget.blur();
            }}
            className="min-w-0 flex-1 cursor-pointer rounded border border-white/20 bg-slate-900 px-2 py-1 font-mono text-[11px] text-white outline-none focus:border-amber-300"
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={resetToPreset}
            disabled={!isDirty}
            className="cursor-pointer rounded border border-white/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-white/85 transition hover:border-white/45 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            RESET
          </button>
        </div>
      </div>

      {/* Scrollable Sections */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Section
          id="lighting"
          title="SUN & LIGHTING"
          open={openSections.lighting}
          onToggle={toggleSection}
        >
          <label className="flex items-center justify-between gap-2 font-mono text-[10px]">
            <span className="text-white/65">Tone Mapping</span>
            <select
              value={activeTheme.renderer.toneMapping}
              onChange={(e) => {
                const mode = e.target.value as ToneMappingMode;
                updateTheme((d) => {
                  d.renderer.toneMapping = mode;
                });
                e.currentTarget.blur();
              }}
              className="cursor-pointer rounded border border-white/20 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-white outline-none focus:border-amber-300"
            >
              {TONE_MAPPINGS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <SliderRow
            label="Exposure"
            value={activeTheme.renderer.exposure}
            min={0.4}
            max={2.2}
            step={0.01}
            onChange={(v) =>
              updateTheme((d) => {
                d.renderer.exposure = v;
              })
            }
          />
          <SliderRow
            label="Sun Azimuth"
            value={activeTheme.lighting.sunAzimuthDeg}
            min={0}
            max={360}
            step={1}
            unit="°"
            onChange={(v) =>
              updateTheme((d) => {
                d.lighting.sunAzimuthDeg = v;
              })
            }
          />
          <SliderRow
            label="Sun Elevation"
            value={activeTheme.lighting.sunElevationDeg}
            min={-5}
            max={89}
            step={0.5}
            unit="°"
            onChange={(v) =>
              updateTheme((d) => {
                d.lighting.sunElevationDeg = v;
              })
            }
          />
          <ColorRow
            label="Sun Color"
            value={activeTheme.lighting.sunColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.lighting.sunColor = c;
              })
            }
          />
          <SliderRow
            label="Sun Intensity"
            value={activeTheme.lighting.sunIntensity}
            min={0}
            max={4.5}
            step={0.05}
            onChange={(v) =>
              updateTheme((d) => {
                d.lighting.sunIntensity = v;
              })
            }
          />
          <ColorRow
            label="Hemi Sky"
            value={activeTheme.lighting.hemiSkyColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.lighting.hemiSkyColor = c;
              })
            }
          />
          <ColorRow
            label="Hemi Ground"
            value={activeTheme.lighting.hemiGroundColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.lighting.hemiGroundColor = c;
              })
            }
          />
          <SliderRow
            label="Hemi Intensity"
            value={activeTheme.lighting.hemiIntensity}
            min={0}
            max={2.5}
            step={0.05}
            onChange={(v) =>
              updateTheme((d) => {
                d.lighting.hemiIntensity = v;
              })
            }
          />
        </Section>

        <Section id="fog" title="FOG" open={openSections.fog} onToggle={toggleSection}>
          <ColorRow
            label="Fog Color"
            value={activeTheme.fog.color}
            onChange={(c) =>
              updateTheme((d) => {
                d.fog.color = c;
              })
            }
          />
          <SliderRow
            label="Fog Density"
            value={activeTheme.fog.density}
            min={0}
            max={0.0015}
            step={0.00001}
            onChange={(v) =>
              updateTheme((d) => {
                d.fog.density = v;
              })
            }
          />
        </Section>

        <Section id="sky" title="SKY" open={openSections.sky} onToggle={toggleSection}>
          <ColorRow
            label="Zenith"
            value={activeTheme.sky.zenithColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.sky.zenithColor = c;
              })
            }
          />
          <ColorRow
            label="Mid Sky"
            value={activeTheme.sky.midColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.sky.midColor = c;
              })
            }
          />
          <ColorRow
            label="Horizon"
            value={activeTheme.sky.horizonColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.sky.horizonColor = c;
              })
            }
          />
          <ColorRow
            label="Below Horizon"
            value={activeTheme.sky.belowHorizonColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.sky.belowHorizonColor = c;
              })
            }
          />
          <ColorRow
            label="Sun Glow Color"
            value={activeTheme.sky.sunGlowColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.sky.sunGlowColor = c;
              })
            }
          />
          <SliderRow
            label="Sun Glow Power"
            value={activeTheme.sky.sunGlowPower}
            min={1}
            max={48}
            step={0.5}
            onChange={(v) =>
              updateTheme((d) => {
                d.sky.sunGlowPower = v;
              })
            }
          />
          <SliderRow
            label="Sun Glow Intensity"
            value={activeTheme.sky.sunGlowIntensity}
            min={0}
            max={1.5}
            step={0.02}
            onChange={(v) =>
              updateTheme((d) => {
                d.sky.sunGlowIntensity = v;
              })
            }
          />
        </Section>

        <Section id="clouds" title="CLOUDS" open={openSections.clouds} onToggle={toggleSection}>
          <ColorRow
            label="Color"
            value={activeTheme.clouds.color}
            onChange={(c) =>
              updateTheme((d) => {
                d.clouds.color = c;
              })
            }
          />
          <ColorRow
            label="Emissive"
            value={activeTheme.clouds.emissiveColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.clouds.emissiveColor = c;
              })
            }
          />
          <SliderRow
            label="Emissive Intensity"
            value={activeTheme.clouds.emissiveIntensity}
            min={0}
            max={1.5}
            step={0.02}
            onChange={(v) =>
              updateTheme((d) => {
                d.clouds.emissiveIntensity = v;
              })
            }
          />
          <SliderRow
            label="Opacity"
            value={activeTheme.clouds.opacity}
            min={0.1}
            max={1}
            step={0.01}
            onChange={(v) =>
              updateTheme((d) => {
                d.clouds.opacity = v;
              })
            }
          />
          <SliderRow
            label="Scale Multiplier"
            value={activeTheme.clouds.scaleMultiplier}
            min={0.4}
            max={2.2}
            step={0.02}
            unit="×"
            onChange={(v) =>
              updateTheme((d) => {
                d.clouds.scaleMultiplier = v;
              })
            }
          />
        </Section>

        <Section id="ocean" title="OCEAN" open={openSections.ocean} onToggle={toggleSection}>
          <ColorRow
            label="Deep Water"
            value={activeTheme.ocean.deepColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.ocean.deepColor = c;
              })
            }
          />
          <ColorRow
            label="Shallow Water"
            value={activeTheme.ocean.shallowColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.ocean.shallowColor = c;
              })
            }
          />
          <ColorRow
            label="Crest Foam"
            value={activeTheme.ocean.foamColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.ocean.foamColor = c;
              })
            }
          />
          <ColorRow
            label="Sun Tint"
            value={activeTheme.ocean.sunColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.ocean.sunColor = c;
              })
            }
          />
          <SliderRow
            label="Specular Strength"
            value={activeTheme.ocean.specularStrength}
            min={0}
            max={2.5}
            step={0.05}
            onChange={(v) =>
              updateTheme((d) => {
                d.ocean.specularStrength = v;
              })
            }
          />
          <SliderRow
            label="Cel Diffuse"
            value={activeTheme.ocean.celDiffuseStrength}
            min={0}
            max={0.8}
            step={0.01}
            onChange={(v) =>
              updateTheme((d) => {
                d.ocean.celDiffuseStrength = v;
              })
            }
          />
          <SliderRow
            label="Wave Amplitude"
            value={activeTheme.ocean.waveAmplitudeScale}
            min={0}
            max={2.5}
            step={0.05}
            unit="×"
            onChange={(v) =>
              updateTheme((d) => {
                d.ocean.waveAmplitudeScale = v;
              })
            }
          />
        </Section>

        <Section
          id="terrain"
          title="TERRAIN & BIOMES"
          open={openSections.terrain}
          onToggle={toggleSection}
        >
          <label className="flex cursor-pointer items-center justify-between font-mono text-[10px]">
            <span className="text-white/65">Flat Shading</span>
            <input
              type="checkbox"
              checked={activeTheme.terrain.flatShading}
              onChange={(e) => {
                const checked = e.target.checked;
                updateTheme((d) => {
                  d.terrain.flatShading = checked;
                });
              }}
              className="h-3.5 w-3.5 cursor-pointer accent-amber-300"
            />
          </label>
          <SliderRow
            label="Roughness"
            value={activeTheme.terrain.roughness}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) =>
              updateTheme((d) => {
                d.terrain.roughness = v;
              })
            }
          />
          <SliderRow
            label="Metalness"
            value={activeTheme.terrain.metalness}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) =>
              updateTheme((d) => {
                d.terrain.metalness = v;
              })
            }
          />
          <ColorRow
            label="Foam Ring Color"
            value={activeTheme.terrain.foamRingColor}
            onChange={(c) =>
              updateTheme((d) => {
                d.terrain.foamRingColor = c;
              })
            }
          />
          <SliderRow
            label="Foam Ring Opacity"
            value={activeTheme.terrain.foamRingOpacity}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) =>
              updateTheme((d) => {
                d.terrain.foamRingOpacity = v;
              })
            }
          />

          <div className="mt-1 border-t border-white/10 pt-2">
            <div className="mb-1.5 font-mono text-[9px] tracking-widest text-white/45">
              SHORE BANDS
            </div>
            <div className="flex flex-col gap-2">
              <ColorRow
                label="Deep Water"
                value={activeTheme.terrain.deepWaterColor}
                onChange={(c) =>
                  updateTheme((d) => {
                    d.terrain.deepWaterColor = c;
                  })
                }
              />
              <ColorRow
                label="Shallow Water"
                value={activeTheme.terrain.shallowWaterColor}
                onChange={(c) =>
                  updateTheme((d) => {
                    d.terrain.shallowWaterColor = c;
                  })
                }
              />
              <ColorRow
                label="Sand"
                value={activeTheme.terrain.sandColor}
                onChange={(c) =>
                  updateTheme((d) => {
                    d.terrain.sandColor = c;
                  })
                }
              />
            </div>
          </div>

          <div className="mt-1 border-t border-white/10 pt-2">
            <div className="mb-2 grid grid-cols-4 gap-1">
              {BIOME_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveBiome(tab.id)}
                  className={`cursor-pointer rounded border px-1 py-1 font-mono text-[9px] font-semibold transition ${
                    activeBiome === tab.id
                      ? 'border-amber-300/70 bg-amber-400/15 text-amber-200'
                      : 'border-white/10 bg-white/[0.03] text-white/55 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeBiome === 'hub' && (
              <div className="flex flex-col gap-2">
                <ColorRow
                  label="Low Grass"
                  value={activeTheme.terrain.biomes.hub.lowColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.hub.lowColor = c;
                    })
                  }
                />
                <ColorRow
                  label="Mid Hills"
                  value={activeTheme.terrain.biomes.hub.midColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.hub.midColor = c;
                    })
                  }
                />
                <ColorRow
                  label="High Rock"
                  value={activeTheme.terrain.biomes.hub.highColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.hub.highColor = c;
                    })
                  }
                />
              </div>
            )}

            {activeBiome === 'volcano' && (
              <div className="flex flex-col gap-2">
                <ColorRow
                  label="Low Jungle"
                  value={activeTheme.terrain.biomes.volcano.lowColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.volcano.lowColor = c;
                    })
                  }
                />
                <ColorRow
                  label="Mid Slope"
                  value={activeTheme.terrain.biomes.volcano.midColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.volcano.midColor = c;
                    })
                  }
                />
                <ColorRow
                  label="High Basalt"
                  value={activeTheme.terrain.biomes.volcano.highColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.volcano.highColor = c;
                    })
                  }
                />
                <ColorRow
                  label="Crater"
                  value={activeTheme.terrain.biomes.volcano.craterColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.volcano.craterColor = c;
                    })
                  }
                />
              </div>
            )}

            {activeBiome === 'lighthouse' && (
              <div className="flex flex-col gap-2">
                <ColorRow
                  label="Low Cliff"
                  value={activeTheme.terrain.biomes.lighthouse.lowColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.lighthouse.lowColor = c;
                    })
                  }
                />
                <ColorRow
                  label="Mid Stone"
                  value={activeTheme.terrain.biomes.lighthouse.midColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.lighthouse.midColor = c;
                    })
                  }
                />
                <ColorRow
                  label="High Turf"
                  value={activeTheme.terrain.biomes.lighthouse.highColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.lighthouse.highColor = c;
                    })
                  }
                />
              </div>
            )}

            {activeBiome === 'atoll' && (
              <div className="flex flex-col gap-2">
                <ColorRow
                  label="Sand Dunes"
                  value={activeTheme.terrain.biomes.atoll.duneColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.atoll.duneColor = c;
                    })
                  }
                />
                <ColorRow
                  label="Foliage"
                  value={activeTheme.terrain.biomes.atoll.foliageColor}
                  onChange={(c) =>
                    updateTheme((d) => {
                      d.terrain.biomes.atoll.foliageColor = c;
                    })
                  }
                />
              </div>
            )}
          </div>
        </Section>

        <Section
          id="json"
          title="JSON EXPORT / IMPORT"
          open={openSections.json}
          onToggle={toggleSection}
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopyJson}
              className="cursor-pointer rounded border border-sky-400/40 bg-sky-500/15 px-2.5 py-1.5 font-mono text-[10px] font-semibold text-sky-100 transition hover:border-sky-300 hover:bg-sky-500/25"
            >
              COPY JSON
            </button>
            <button
              type="button"
              onClick={() => {
                if (!importOpen && !jsonDraft) {
                  setJsonDraft(serializeVisualTheme(activeTheme, true));
                }
                setImportOpen((v) => !v);
              }}
              className="cursor-pointer rounded border border-white/20 bg-white/[0.04] px-2.5 py-1.5 font-mono text-[10px] font-semibold text-white/85 transition hover:border-white/40 hover:bg-white/10"
            >
              {importOpen ? 'HIDE PASTE' : 'PASTE / IMPORT'}
            </button>
          </div>

          {importOpen && (
            <div className="flex flex-col gap-2">
              <textarea
                value={jsonDraft}
                onChange={(e) => setJsonDraft(e.target.value)}
                rows={7}
                spellCheck={false}
                placeholder="Paste VisualTheme JSON here..."
                className="w-full rounded border border-white/20 bg-slate-900 p-2 font-mono text-[10px] text-sky-100 outline-none focus:border-amber-300"
              />
              <button
                type="button"
                onClick={handleApplyJson}
                className="cursor-pointer rounded border border-amber-300/60 bg-amber-400/20 px-3 py-1.5 font-mono text-[10px] font-semibold text-amber-200 transition hover:bg-amber-400/30"
              >
                APPLY JSON
              </button>
            </div>
          )}

          {statusMsg && (
            <div
              className={`font-mono text-[10px] ${
                statusMsg.kind === 'ok' ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {statusMsg.text}
            </div>
          )}
        </Section>

        <Section
          id="worldMap"
          title="WORLD MAP JSON"
          open={openSections.worldMap}
          onToggle={toggleSection}
        >
          <div className="flex items-center justify-between font-mono text-[10px] text-white/65">
            <span className="truncate">{activeMap.name}</span>
            <span className="shrink-0 tabular-nums text-sky-200">
              {activeMap.islands.length} isl · {activeMap.props.length} props
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={handleCopyMapJson}
              className="cursor-pointer rounded border border-sky-400/40 bg-sky-500/15 px-2 py-1.5 font-mono text-[9px] font-semibold text-sky-100 transition hover:border-sky-300 hover:bg-sky-500/25"
            >
              COPY
            </button>
            <button
              type="button"
              onClick={() => {
                if (!mapImportOpen && !mapJsonDraft) {
                  setMapJsonDraft(serializeWorldMap(activeMap, true));
                }
                setMapImportOpen((v) => !v);
              }}
              className="cursor-pointer rounded border border-white/20 bg-white/[0.04] px-2 py-1.5 font-mono text-[9px] font-semibold text-white/85 transition hover:border-white/40 hover:bg-white/10"
            >
              {mapImportOpen ? 'HIDE' : 'IMPORT'}
            </button>
            <button
              type="button"
              onClick={() => {
                resetWorldMap();
                flashMapStatus('ok', 'Reset to default archipelago.');
              }}
              disabled={!isCustomMap}
              className="cursor-pointer rounded border border-white/20 px-2 py-1.5 font-mono text-[9px] font-semibold text-white/85 transition hover:border-white/45 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              RESET
            </button>
          </div>

          {mapImportOpen && (
            <div className="flex flex-col gap-2">
              <textarea
                value={mapJsonDraft}
                onChange={(e) => setMapJsonDraft(e.target.value)}
                rows={7}
                spellCheck={false}
                placeholder="Paste WorldMapDefinition JSON here..."
                className="w-full rounded border border-white/20 bg-slate-900 p-2 font-mono text-[10px] text-sky-100 outline-none focus:border-amber-300"
              />
              <button
                type="button"
                onClick={handleApplyMapJson}
                className="cursor-pointer rounded border border-amber-300/60 bg-amber-400/20 px-3 py-1.5 font-mono text-[10px] font-semibold text-amber-200 transition hover:bg-amber-400/30"
              >
                APPLY MAP JSON
              </button>
            </div>
          )}

          {mapStatusMsg && (
            <div
              className={`font-mono text-[10px] ${
                mapStatusMsg.kind === 'ok' ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {mapStatusMsg.text}
            </div>
          )}
        </Section>
      </div>
    </aside>
  );
}
