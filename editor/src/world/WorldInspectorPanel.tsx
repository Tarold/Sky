import { useState, type ReactNode } from 'react';
import {
  BUILTIN_VISUAL_THEMES,
  WORLD_PROP_CATALOG,
  cloneVisualTheme,
  cloneWorldMap,
  getVisualThemeById,
  parseVisualThemeJson,
  parseWorldMapJson,
  sanitizeVisualTheme,
  serializeVisualTheme,
  serializeWorldMap,
  type IslandBiome,
  type ToneMappingMode,
  type Vec3,
  type VisualTheme,
  type WorldColliderMode,
  type WorldMapDefinition,
  type WorldPropCategory,
} from '@sky/shared';
import type { GltfInspectionInfo } from './WorldStudioViewport';
import type { WorldSelection } from './worldStudioState';

type InspectorTab = 'inspector' | 'theme' | 'export';
type ThemeSectionId = 'lighting' | 'fog' | 'sky' | 'clouds' | 'ocean' | 'terrain';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;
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
const COLLIDER_MODES: readonly WorldColliderMode[] = [
  'named_collider',
  'visual_mesh',
  'none',
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function downloadTextFile(fileName: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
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
        className="h-1.5 w-full cursor-pointer accent-sky-400"
      />
    </label>
  );
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
      <span className="text-white/65">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="uppercase tabular-nums text-white/45">{value}</span>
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

function Vec3Inputs({
  label,
  value,
  step = 0.5,
  onChange,
}: {
  label: string;
  value: Vec3;
  step?: number;
  onChange: (v: Vec3) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-mono text-[10px] uppercase tracking-wider text-white/55">
        {label}
      </span>
      <div className="grid grid-cols-3 gap-1.5">
        {(['x', 'y', 'z'] as const).map((axis) => (
          <label
            key={axis}
            className="flex items-center gap-1 rounded border border-white/15 bg-slate-950 px-1.5 py-1 font-mono text-[10px]"
          >
            <span className="text-white/40">{axis.toUpperCase()}</span>
            <input
              type="number"
              step={step}
              value={round2(value[axis])}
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

function Section({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-white/10">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between px-3 py-2 font-mono text-[10px] font-semibold tracking-widest text-white/80 hover:bg-white/[0.04] hover:text-white"
      >
        <span>{title}</span>
        <span className="text-white/45">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="flex flex-col gap-2.5 px-3 pb-3 pt-1">{children}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                               OUTLINER PANEL                               */
/* -------------------------------------------------------------------------- */

interface WorldOutlinerSidebarProps {
  map: WorldMapDefinition;
  selection: WorldSelection;
  customModels: GltfInspectionInfo[];
  placeOnTargetIsland: boolean;
  onTogglePlaceOnTargetIsland: (v: boolean) => void;
  onSelect: (sel: WorldSelection, focus?: boolean) => void;
  onAddProceduralIsland: () => void;
  onAddGltfIsland: () => void;
  onAddCatalogModel: (assetId: string, modelUrl?: string) => void;
  onDeleteProp: (propId: string) => void;
  onDeleteClearZone: (islandId: string, zoneId: string) => void;
  onTriggerLoadLocalGlb: () => void;
}

const CATEGORY_FILTERS: { id: 'all' | WorldPropCategory; label: string }[] = [
  { id: 'all', label: 'ALL' },
  { id: 'airport', label: 'AIR' },
  { id: 'navigation', label: 'NAV' },
  { id: 'race', label: 'RACE' },
  { id: 'building', label: 'BLDG' },
];

export function WorldOutlinerSidebar({
  map,
  selection,
  customModels,
  placeOnTargetIsland,
  onTogglePlaceOnTargetIsland,
  onSelect,
  onAddProceduralIsland,
  onAddGltfIsland,
  onAddCatalogModel,
  onDeleteProp,
  onDeleteClearZone,
  onTriggerLoadLocalGlb,
}: WorldOutlinerSidebarProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | WorldPropCategory>('all');
  const [search, setSearch] = useState('');

  const targetIsland = (() => {
    if (!selection) return map.islands[0] ?? null;
    if (selection.kind === 'island' || selection.kind === 'runway' || selection.kind === 'clearZone') {
      return map.islands.find((i) => i.id === selection.islandId) ?? null;
    }
    const prop = map.props.find((p) => p.id === selection.propId);
    if (prop?.islandId) {
      return map.islands.find((i) => i.id === prop.islandId) ?? null;
    }
    return map.islands[0] ?? null;
  })();

  const allModels = [
    ...WORLD_PROP_CATALOG.map((a) => ({
      id: a.id,
      name: a.name,
      category: a.category,
      modelUrl: a.modelUrl,
      collidable: a.collidable,
      isCustom: false,
    })),
    ...customModels.map((c) => ({
      id: c.fileName.replace(/\.(glb|gltf)$/i, '').replace(/[^a-zA-Z0-9_-]/g, '-') || 'custom',
      name: c.fileName,
      category: 'prop' as WorldPropCategory,
      modelUrl: c.modelUrl,
      collidable: c.colliderMeshNames.length > 0,
      isCustom: true,
    })),
  ];

  const filteredModels = allModels.filter((m) => {
    if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-white/10 bg-slate-900">
      {/* Top Action Bar */}
      <div className="flex flex-col gap-1.5 border-b border-white/10 p-2.5">
        <div className="font-mono text-[9px] font-semibold tracking-widest text-white/50">
          SCENE HIERARCHY
        </div>
        <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={onAddProceduralIsland}
            className="cursor-pointer rounded border border-sky-400/45 bg-sky-500/15 py-1 font-semibold text-sky-100 hover:bg-sky-500/25"
          >
            + Island
          </button>
          <button
            type="button"
            onClick={onAddGltfIsland}
            className="cursor-pointer rounded border border-violet-400/45 bg-violet-500/15 py-1 font-semibold text-violet-100 hover:bg-violet-500/25"
          >
            + .GLB Isle
          </button>
        </div>
      </div>

      {/* Hierarchy (Top Half) */}
      <div className="min-h-0 flex-1 overflow-y-auto border-b border-white/10 p-2">
        <div className="mb-1 px-1.5 font-mono text-[9px] font-semibold tracking-widest text-white/45">
          ISLANDS ({map.islands.length})
        </div>
        <div className="mb-3 flex flex-col gap-0.5">
          {map.islands.map((isl) => {
            const isSelected = selection?.kind === 'island' && selection.islandId === isl.id;
            const rwSelected = selection?.kind === 'runway' && selection.islandId === isl.id;
            const propCount = map.props.filter((p) => p.islandId === isl.id).length;
            return (
              <div key={isl.id} className="flex flex-col">
                <button
                  type="button"
                  onClick={() => onSelect({ kind: 'island', islandId: isl.id })}
                  onDoubleClick={() => onSelect({ kind: 'island', islandId: isl.id }, true)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-mono text-[11px] transition ${
                    isSelected
                      ? 'bg-sky-500/25 text-sky-100'
                      : 'text-white/80 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: isl.color }}
                    />
                    <span className="truncate">{isl.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {propCount > 0 && (
                      <span className="rounded bg-white/10 px-1 text-[8px] tabular-nums text-white/60">
                        {propCount}
                      </span>
                    )}
                    {isl.visual?.type === 'gltf' && (
                      <span className="rounded bg-violet-500/25 px-1 py-0.5 text-[8px] font-semibold text-violet-200">
                        GLB
                      </span>
                    )}
                  </div>
                </button>
                {isl.runway && (
                  <button
                    type="button"
                    onClick={() => onSelect({ kind: 'runway', islandId: isl.id })}
                    onDoubleClick={() => onSelect({ kind: 'runway', islandId: isl.id }, true)}
                    className={`ml-5 flex cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[10px] transition ${
                      rwSelected
                        ? 'bg-amber-400/25 text-amber-200'
                        : 'text-white/55 hover:bg-white/[0.05] hover:text-white/85'
                    }`}
                  >
                    <span>Runway ({isl.runway.surface})</span>
                    <span className="tabular-nums text-[9px] opacity-70">
                      {Math.round(isl.runway.length)}m
                    </span>
                  </button>
                )}
                {(isl.treeClearZones ?? []).map((zone) => {
                  const zSel =
                    selection?.kind === 'clearZone' &&
                    selection.islandId === isl.id &&
                    selection.zoneId === zone.id;
                  return (
                    <div
                      key={zone.id}
                      className={`group ml-5 flex items-center justify-between rounded pr-1 font-mono text-[10px] transition ${
                        zSel
                          ? 'bg-orange-500/25 text-orange-200'
                          : 'text-orange-200/60 hover:bg-white/[0.05] hover:text-orange-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onSelect({ kind: 'clearZone', islandId: isl.id, zoneId: zone.id })
                        }
                        onDoubleClick={() =>
                          onSelect({ kind: 'clearZone', islandId: isl.id, zoneId: zone.id }, true)
                        }
                        className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-1 px-2 py-0.5 text-left"
                      >
                        <span className="truncate">No-Tree: {zone.id}</span>
                        <span className="tabular-nums text-[9px] opacity-75">
                          {Math.round(zone.radius)}m
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteClearZone(isl.id, zone.id)}
                        title="Delete tree-free zone"
                        className="cursor-pointer px-1 text-white/35 opacity-0 transition hover:text-rose-300 group-hover:opacity-100"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="mb-1 px-1.5 font-mono text-[9px] font-semibold tracking-widest text-white/45">
          PLACED OBJECTS ({map.props.length})
        </div>
        <div className="flex flex-col gap-0.5">
          {map.props.length === 0 ? (
            <div className="px-2 py-2 font-mono text-[10px] text-white/35">
              No models placed yet.
            </div>
          ) : (
            map.props.map((p) => {
              const isSelected = selection?.kind === 'prop' && selection.propId === p.id;
              return (
                <div
                  key={p.id}
                  className={`group flex items-center justify-between rounded pr-1 font-mono text-[10px] transition ${
                    isSelected
                      ? 'bg-emerald-500/25 text-emerald-100'
                      : 'text-white/75 hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect({ kind: 'prop', propId: p.id })}
                    onDoubleClick={() => onSelect({ kind: 'prop', propId: p.id }, true)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-2 py-1 text-left"
                  >
                    <span className="truncate">{p.id}</span>
                    {p.collidable && (
                      <span className="shrink-0 rounded bg-white/10 px-1 text-[8px] text-amber-200">
                        COL
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteProp(p.id)}
                    title="Delete object"
                    className="cursor-pointer px-1 text-white/35 opacity-0 transition hover:text-rose-300 group-hover:opacity-100"
                  >
                    ×
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Models Catalog (Bottom Half) */}
      <div className="flex h-[44%] shrink-0 flex-col bg-slate-950/55">
        <div className="flex flex-col gap-1.5 border-b border-white/10 p-2.5">
          <div className="flex items-center justify-between font-mono text-[9px]">
            <span className="font-semibold tracking-widest text-emerald-300">
              MODELS FOR ISLANDS ({allModels.length})
            </span>
            <button
              type="button"
              onClick={() => onTogglePlaceOnTargetIsland(!placeOnTargetIsland)}
              className={`cursor-pointer rounded border px-1.5 py-0.5 text-[8px] font-semibold transition ${
                placeOnTargetIsland
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/15 text-white/55'
              }`}
              title="Place on selected island vs camera focus"
            >
              {placeOnTargetIsland && targetIsland ? `ON: ${targetIsland.name.slice(0, 12)}` : 'AT CAM'}
            </button>
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search models..."
            className="w-full rounded border border-white/15 bg-slate-900 px-2 py-1 font-mono text-[10px] text-white outline-none focus:border-emerald-400"
          />
          <div className="grid grid-cols-5 gap-1">
            {CATEGORY_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCategoryFilter(f.id)}
                className={`cursor-pointer rounded border py-0.5 font-mono text-[8px] font-semibold transition ${
                  categoryFilter === f.id
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100'
                    : 'border-white/10 text-white/50 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          <div className="flex flex-col gap-1">
            {filteredModels.map((m) => (
              <div
                key={`${m.isCustom ? 'custom' : 'cat'}:${m.modelUrl}`}
                className="flex items-center justify-between gap-2 rounded border border-white/10 bg-slate-900/75 px-2 py-1.5 font-mono transition hover:border-emerald-400/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] font-semibold text-white/90">
                    {m.name}
                  </div>
                  <div className="flex items-center gap-1.5 text-[8px] uppercase text-white/45">
                    <span>{m.isCustom ? 'LOCAL GLB' : m.category}</span>
                    {m.collidable && <span className="text-amber-300/80">COL</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onAddCatalogModel(m.id, m.isCustom ? m.modelUrl : undefined)}
                  className="shrink-0 cursor-pointer rounded border border-emerald-400/50 bg-emerald-500/15 px-2 py-1 text-[9px] font-bold text-emerald-100 transition hover:bg-emerald-500/30"
                >
                  + ADD
                </button>
              </div>
            ))}
            {filteredModels.length === 0 && (
              <div className="py-3 text-center font-mono text-[10px] text-white/35">
                No matching models.
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-white/10 p-2">
          <button
            type="button"
            onClick={onTriggerLoadLocalGlb}
            className="w-full cursor-pointer rounded border border-dashed border-white/25 bg-white/[0.03] py-1 font-mono text-[9px] text-white/75 hover:border-emerald-300/60 hover:text-emerald-200"
          >
            + Load Custom .GLB Asset...
          </button>
        </div>
      </div>
    </aside>
  );
}

/* -------------------------------------------------------------------------- */
/*                               INSPECTOR PANEL                              */
/* -------------------------------------------------------------------------- */

interface WorldInspectorPanelProps {
  map: WorldMapDefinition;
  theme: VisualTheme;
  selectedPresetId: string;
  selection: WorldSelection;
  moveAttachedChildren: boolean;
  lastGltfInfo: GltfInspectionInfo | null;
  onToggleMoveChildren: (v: boolean) => void;
  onPushMapChange: (next: WorldMapDefinition) => void;
  onSelect: (sel: WorldSelection, focus?: boolean) => void;
  onSnapToTerrain: () => void;
  onAddRunway: (islandId: string) => void;
  onRemoveRunway: (islandId: string) => void;
  onAddTreeClearZone: (islandId: string) => void;
  onDeleteTreeClearZone: (islandId: string, zoneId: string) => void;
  onDuplicateSelection: () => void;
  onDeleteSelection: () => void;
  onTriggerLoadLocalGlb: () => void;
  onSelectThemePreset: (id: string) => void;
  onUpdateTheme: (mutator: (draft: VisualTheme) => void) => void;
  onResetTheme: () => void;
  onImportThemeJson: (raw: string) => { ok: boolean; error?: string };
  onImportMapJson: (raw: string) => { ok: boolean; error?: string };
  onStatus: (msg: string) => void;
}

export function WorldInspectorPanel({
  map,
  theme,
  selectedPresetId,
  selection,
  moveAttachedChildren,
  lastGltfInfo,
  onToggleMoveChildren,
  onPushMapChange,
  onSelect,
  onSnapToTerrain,
  onAddRunway,
  onRemoveRunway,
  onAddTreeClearZone,
  onDeleteTreeClearZone,
  onDuplicateSelection,
  onDeleteSelection,
  onTriggerLoadLocalGlb,
  onSelectThemePreset,
  onUpdateTheme,
  onResetTheme,
  onImportThemeJson,
  onImportMapJson,
  onStatus,
}: WorldInspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('inspector');
  const [themeSections, setThemeSections] = useState<Record<ThemeSectionId, boolean>>({
    lighting: true,
    fog: false,
    sky: false,
    clouds: false,
    ocean: false,
    terrain: false,
  });
  const [activeBiome, setActiveBiome] = useState<IslandBiome>('hub');
  const [mapDraft, setMapDraft] = useState('');
  const [themeDraft, setThemeDraft] = useState('');

  const selectedIsland =
    selection &&
    (selection.kind === 'island' ||
      selection.kind === 'runway' ||
      selection.kind === 'clearZone')
      ? map.islands.find((i) => i.id === selection.islandId) ?? null
      : null;
  const selectedClearZone =
    selection?.kind === 'clearZone' && selectedIsland
      ? selectedIsland.treeClearZones?.find((z) => z.id === selection.zoneId) ?? null
      : null;
  const selectedProp =
    selection?.kind === 'prop'
      ? map.props.find((p) => p.id === selection.propId) ?? null
      : null;

  const isThemeDirty =
    serializeVisualTheme(theme, false) !==
    serializeVisualTheme(getVisualThemeById(selectedPresetId), false);

  const toggleSection = (id: ThemeSectionId) => {
    setThemeSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const mutateIsland = (islandId: string, fn: (isl: WorldMapDefinition['islands'][number]) => void) => {
    const next = cloneWorldMap(map);
    const target = next.islands.find((i) => i.id === islandId);
    if (!target) return;
    fn(target);
    onPushMapChange(next);
  };

  const mutateProp = (propId: string, fn: (p: WorldMapDefinition['props'][number]) => void) => {
    const next = cloneWorldMap(map);
    const target = next.props.find((p) => p.id === propId);
    if (!target) return;
    fn(target);
    onPushMapChange(next);
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onStatus(`Copied ${label}`);
    } catch {
      onStatus('Clipboard blocked — copy from textarea below');
    }
  };

  const exportDefaultWorldTs = () => {
    const body = serializeWorldMap(map, true);
    const ts = `import type { WorldMapDefinition } from '../worldMap';\n\nexport const DEFAULT_WORLD_MAP: WorldMapDefinition = ${body};\n`;
    downloadTextFile('defaultWorld.ts', ts, 'text/typescript');
    onStatus('Downloaded defaultWorld.ts');
  };

  return (
    <aside className="flex w-96 shrink-0 flex-col border-l border-white/10 bg-slate-900">
      {/* Tabs */}
      <div className="flex border-b border-white/10">
        {([
          { id: 'inspector', label: 'INSPECTOR' },
          { id: 'theme', label: 'THEME' },
          { id: 'export', label: 'EXPORT' },
        ] as { id: InspectorTab; label: string }[]).map((t) => (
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

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'inspector' && (
          <div className="flex flex-col gap-3.5 p-4">
            {!selection && (
              <div className="flex flex-col gap-3 font-mono text-[11px]">
                <div className="rounded border border-white/10 bg-slate-950/70 p-3">
                  <div className="mb-1 text-[10px] tracking-widest text-sky-300">
                    {map.name.toUpperCase()}
                  </div>
                  <div className="text-[10px] text-white/60">
                    {map.islands.length} islands · {map.props.length} props · theme{' '}
                    <span className="text-amber-200">{theme.id}</span>
                  </div>
                </div>
                <div className="rounded border border-white/10 bg-slate-950/50 p-3 text-[10px] leading-relaxed text-white/60">
                  <div className="mb-1 font-semibold text-white/80">SHORTCUTS</div>
                  <div>• Click island, runway, or prop to edit with 3D gizmos</div>
                  <div>• <span className="text-amber-200">W / E / R</span> or <span className="text-amber-200">1 / 2 / 3</span>: Translate / Rotate / Scale</div>
                  <div>• <span className="text-amber-200">RMB + WASD / QE</span> + <span className="text-amber-200">Shift</span>: Free-fly</div>
                  <div>• <span className="text-amber-200">G</span>: Snap to terrain · <span className="text-amber-200">F</span>: Focus</div>
                  <div>• <span className="text-amber-200">Ctrl+Z / Ctrl+Y</span>: Undo / Redo</div>
                  <div>• Drag &amp; drop a local <span className="text-sky-200">.glb</span> anywhere on the viewport</div>
                </div>
              </div>
            )}

            {/* ISLAND INSPECTOR */}
            {selection?.kind === 'island' && selectedIsland && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between font-mono">
                  <span className="text-[10px] font-bold tracking-widest text-sky-300">
                    ISLAND
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={onDuplicateSelection}
                      className="cursor-pointer rounded border border-white/20 px-2 py-0.5 text-[10px] text-white/80 hover:bg-white/10"
                    >
                      DUP
                    </button>
                    <button
                      type="button"
                      onClick={onDeleteSelection}
                      disabled={map.islands.length <= 1}
                      className="cursor-pointer rounded border border-rose-400/40 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20 disabled:opacity-35"
                    >
                      DEL
                    </button>
                  </div>
                </div>

                <label className="flex flex-col gap-1 font-mono text-[10px]">
                  <span className="text-white/55">Name</span>
                  <input
                    type="text"
                    value={selectedIsland.name}
                    onChange={(e) =>
                      mutateIsland(selectedIsland.id, (i) => {
                        i.name = e.target.value;
                      })
                    }
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white outline-none focus:border-sky-400"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                  <label className="flex flex-col gap-1">
                    <span className="text-white/55">Biome</span>
                    <select
                      value={selectedIsland.biome}
                      onChange={(e) =>
                        mutateIsland(selectedIsland.id, (i) => {
                          i.biome = e.target.value as IslandBiome;
                        })
                      }
                      className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                    >
                      <option value="hub">Hub</option>
                      <option value="volcano">Volcano</option>
                      <option value="lighthouse">Lighthouse</option>
                      <option value="atoll">Atoll</option>
                    </select>
                  </label>
                  <div className="flex flex-col gap-1">
                    <span className="text-white/55">Map Color</span>
                    <input
                      type="color"
                      value={selectedIsland.color}
                      onChange={(e) =>
                        mutateIsland(selectedIsland.id, (i) => {
                          i.color = e.target.value;
                        })
                      }
                      className="h-7 w-full cursor-pointer rounded border border-white/15 bg-slate-950"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between font-mono text-[10px]">
                  <span className="text-white/65">Move runway &amp; attached props</span>
                  <input
                    type="checkbox"
                    checked={moveAttachedChildren}
                    onChange={(e) => onToggleMoveChildren(e.target.checked)}
                    className="h-3.5 w-3.5 cursor-pointer accent-sky-400"
                  />
                </label>

                <Vec3Inputs
                  label="World Position (m)"
                  value={selectedIsland.position}
                  step={10}
                  onChange={(pos) => {
                    const next = cloneWorldMap(map);
                    const target = next.islands.find((i) => i.id === selectedIsland.id);
                    if (!target) return;
                    const dx = pos.x - target.position.x;
                    const dy = pos.y - target.position.y;
                    const dz = pos.z - target.position.z;
                    target.position = { ...pos };
                    if (moveAttachedChildren) {
                      if (target.runway) {
                        target.runway.center.x += dx;
                        target.runway.center.z += dz;
                        target.runway.elevation += dy;
                        target.runway.center.y = target.runway.elevation;
                      }
                      for (const p of next.props) {
                        if (p.islandId === target.id) {
                          p.position.x += dx;
                          p.position.y += dy;
                          p.position.z += dz;
                        }
                      }
                      for (const z of target.treeClearZones ?? []) {
                        z.center.x += dx;
                        z.center.y += dy;
                        z.center.z += dz;
                      }
                    }
                    onPushMapChange(next);
                  }}
                />

                {/* Visual Source */}
                <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 pt-3 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() =>
                      mutateIsland(selectedIsland.id, (i) => {
                        i.visual = { type: 'procedural' };
                      })
                    }
                    className={`cursor-pointer rounded border py-1.5 ${
                      selectedIsland.visual?.type !== 'gltf'
                        ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                        : 'border-white/15 text-white/55 hover:bg-white/5'
                    }`}
                  >
                    Procedural
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      mutateIsland(selectedIsland.id, (i) => {
                        i.visual =
                          i.visual?.type === 'gltf'
                            ? i.visual
                            : {
                                type: 'gltf',
                                modelUrl: '/world/models/hangar-arch.glb',
                                scale: 1,
                                offset: { x: 0, y: 0, z: 0 },
                                rotationDeg: { x: 0, y: 0, z: 0 },
                                colliderMode: 'named_collider',
                              };
                      })
                    }
                    className={`cursor-pointer rounded border py-1.5 ${
                      selectedIsland.visual?.type === 'gltf'
                        ? 'border-violet-400 bg-violet-500/20 text-violet-100'
                        : 'border-white/15 text-white/55 hover:bg-white/5'
                    }`}
                  >
                    Blender .GLB
                  </button>
                </div>

                {selectedIsland.visual?.type !== 'gltf' ? (
                  <div className="flex flex-col gap-2.5">
                    <SliderRow
                      label="Radius"
                      value={selectedIsland.radius}
                      min={60}
                      max={1200}
                      step={5}
                      unit="m"
                      onChange={(v) =>
                        mutateIsland(selectedIsland.id, (i) => {
                          i.radius = v;
                        })
                      }
                    />
                    <SliderRow
                      label="Peak Height"
                      value={selectedIsland.peakHeight}
                      min={10}
                      max={500}
                      step={2}
                      unit="m"
                      onChange={(v) =>
                        mutateIsland(selectedIsland.id, (i) => {
                          i.peakHeight = v;
                        })
                      }
                    />
                    <div className="flex items-end gap-2">
                      <label className="flex flex-1 flex-col gap-1 font-mono text-[10px]">
                        <span className="text-white/55">Seed</span>
                        <input
                          type="number"
                          value={selectedIsland.seed}
                          onChange={(e) =>
                            mutateIsland(selectedIsland.id, (i) => {
                              i.seed = Math.max(1, Math.round(Number(e.target.value) || 1));
                            })
                          }
                          className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          mutateIsland(selectedIsland.id, (i) => {
                            i.seed = Math.floor(1 + Math.random() * 9999);
                          })
                        }
                        className="cursor-pointer rounded border border-white/20 px-2.5 py-1 font-mono text-[10px] text-white/80 hover:bg-white/10"
                      >
                        RAND
                      </button>
                    </div>
                    <label className="flex cursor-pointer items-center justify-between font-mono text-[10px]">
                      <span className="text-white/65">Auto trees &amp; biome details</span>
                      <input
                        type="checkbox"
                        checked={selectedIsland.proceduralDetails !== false}
                        onChange={(e) =>
                          mutateIsland(selectedIsland.id, (i) => {
                            i.proceduralDetails = e.target.checked;
                          })
                        }
                        className="h-3.5 w-3.5 cursor-pointer accent-sky-400"
                      />
                    </label>

                    <div className="flex flex-col gap-2 border-t border-white/10 pt-2.5">
                      <div className="font-mono text-[10px] tracking-widest text-emerald-300">
                        PROCEDURAL TREES
                      </div>
                      <SliderRow
                        label="Tree Density"
                        value={selectedIsland.treeDensity ?? 1}
                        min={0}
                        max={3.5}
                        step={0.05}
                        unit="×"
                        onChange={(v) =>
                          mutateIsland(selectedIsland.id, (i) => {
                            i.treeDensity = v;
                          })
                        }
                      />
                      <button
                        type="button"
                        onClick={() => onAddTreeClearZone(selectedIsland.id)}
                        className="cursor-pointer rounded border border-orange-400/50 bg-orange-500/15 py-1.5 font-mono text-[10px] font-semibold text-orange-100 hover:bg-orange-500/25"
                      >
                        + Add Tree-Free Zone
                      </button>
                      {(selectedIsland.treeClearZones ?? []).length > 0 && (
                        <div className="flex flex-col gap-1">
                          {(selectedIsland.treeClearZones ?? []).map((z) => (
                            <div
                              key={z.id}
                              className="flex items-center justify-between rounded border border-white/10 bg-slate-950/65 px-2 py-1 font-mono text-[10px]"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onSelect(
                                    {
                                      kind: 'clearZone',
                                      islandId: selectedIsland.id,
                                      zoneId: z.id,
                                    },
                                    true
                                  )
                                }
                                className="flex flex-1 cursor-pointer items-center justify-between gap-2 text-left text-orange-200 hover:text-orange-100"
                              >
                                <span className="truncate">{z.id}</span>
                                <span className="tabular-nums text-white/55">
                                  r={Math.round(z.radius)}m
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteTreeClearZone(selectedIsland.id, z.id)}
                                className="ml-2 cursor-pointer text-white/40 hover:text-rose-300"
                                title="Delete zone"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={onTriggerLoadLocalGlb}
                      className="cursor-pointer rounded border border-dashed border-violet-400/50 bg-violet-500/10 py-1.5 font-mono text-[10px] text-violet-100 hover:bg-violet-500/20"
                    >
                      Load / Drop Local .GLB onto Island
                    </button>
                    <label className="flex flex-col gap-1 font-mono text-[10px]">
                      <span className="text-white/55">Model URL</span>
                      <input
                        type="text"
                        value={selectedIsland.visual.modelUrl}
                        onChange={(e) =>
                          mutateIsland(selectedIsland.id, (i) => {
                            if (i.visual?.type === 'gltf') i.visual.modelUrl = e.target.value;
                          })
                        }
                        className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                      />
                    </label>
                    <label className="flex flex-col gap-1 font-mono text-[10px]">
                      <span className="text-white/55">Collider Mode</span>
                      <select
                        value={selectedIsland.visual.colliderMode ?? 'named_collider'}
                        onChange={(e) =>
                          mutateIsland(selectedIsland.id, (i) => {
                            if (i.visual?.type === 'gltf') {
                              i.visual.colliderMode = e.target.value as WorldColliderMode;
                            }
                          })
                        }
                        className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                      >
                        {COLLIDER_MODES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Vec3Inputs
                      label="Model Offset (m)"
                      value={selectedIsland.visual.offset ?? { x: 0, y: 0, z: 0 }}
                      step={0.5}
                      onChange={(v) =>
                        mutateIsland(selectedIsland.id, (i) => {
                          if (i.visual?.type === 'gltf') i.visual.offset = v;
                        })
                      }
                    />
                    <Vec3Inputs
                      label="Model Rotation (deg)"
                      value={selectedIsland.visual.rotationDeg ?? { x: 0, y: 0, z: 0 }}
                      step={1}
                      onChange={(v) =>
                        mutateIsland(selectedIsland.id, (i) => {
                          if (i.visual?.type === 'gltf') i.visual.rotationDeg = v;
                        })
                      }
                    />
                    <Vec3Inputs
                      label="Model Scale"
                      value={
                        typeof selectedIsland.visual.scale === 'number'
                          ? {
                              x: selectedIsland.visual.scale,
                              y: selectedIsland.visual.scale,
                              z: selectedIsland.visual.scale,
                            }
                          : selectedIsland.visual.scale ?? { x: 1, y: 1, z: 1 }
                      }
                      step={0.1}
                      onChange={(v) =>
                        mutateIsland(selectedIsland.id, (i) => {
                          if (i.visual?.type === 'gltf') i.visual.scale = v;
                        })
                      }
                    />
                    {lastGltfInfo && (
                      <div className="rounded border border-white/10 bg-slate-950/80 p-2 font-mono text-[10px] text-white/70">
                        <div className="font-semibold text-violet-200">{lastGltfInfo.fileName}</div>
                        <div>
                          {lastGltfInfo.visualMeshCount} meshes · {lastGltfInfo.triangleCount} tris
                        </div>
                        <div>
                          _collider:{' '}
                          <span className="text-emerald-300">
                            {lastGltfInfo.colliderMeshNames.length > 0
                              ? lastGltfInfo.colliderMeshNames.join(', ')
                              : 'none'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Runway controls */}
                <div className="border-t border-white/10 pt-3">
                  <div className="mb-1.5 font-mono text-[10px] tracking-widest text-white/50">
                    RUNWAY
                  </div>
                  {selectedIsland.runway ? (
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                      <button
                        type="button"
                        onClick={() => onSelect({ kind: 'runway', islandId: selectedIsland.id })}
                        className="cursor-pointer rounded border border-amber-300/50 bg-amber-400/15 py-1.5 font-semibold text-amber-200 hover:bg-amber-400/25"
                      >
                        Edit Runway
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveRunway(selectedIsland.id)}
                        className="cursor-pointer rounded border border-rose-400/40 py-1.5 text-rose-200 hover:bg-rose-500/20"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onAddRunway(selectedIsland.id)}
                      className="w-full cursor-pointer rounded border border-amber-300/45 bg-amber-400/10 py-1.5 font-mono text-[10px] font-semibold text-amber-200 hover:bg-amber-400/20"
                    >
                      + Add Runway
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* RUNWAY INSPECTOR */}
            {selection?.kind === 'runway' && selectedIsland?.runway && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between font-mono">
                  <button
                    type="button"
                    onClick={() => onSelect({ kind: 'island', islandId: selectedIsland.id })}
                    className="cursor-pointer text-[10px] text-sky-300 hover:underline"
                  >
                    ← {selectedIsland.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRunway(selectedIsland.id)}
                    className="cursor-pointer rounded border border-rose-400/40 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20"
                  >
                    REMOVE
                  </button>
                </div>

                <div className="font-mono text-[10px] font-bold tracking-widest text-amber-300">
                  RUNWAY
                </div>

                <Vec3Inputs
                  label="Center Position (m)"
                  value={selectedIsland.runway.center}
                  step={1}
                  onChange={(v) =>
                    mutateIsland(selectedIsland.id, (i) => {
                      if (!i.runway) return;
                      i.runway.center = { x: v.x, y: v.y, z: v.z };
                      i.runway.elevation = v.y;
                    })
                  }
                />

                <button
                  type="button"
                  onClick={onSnapToTerrain}
                  className="cursor-pointer rounded border border-emerald-400/45 bg-emerald-500/15 py-1.5 font-mono text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/25"
                >
                  Snap Elevation to Terrain [G]
                </button>

                <SliderRow
                  label="Heading"
                  value={(((selectedIsland.runway.headingRad * RAD2DEG) % 360) + 360) % 360}
                  min={0}
                  max={360}
                  step={1}
                  unit="°"
                  onChange={(deg) =>
                    mutateIsland(selectedIsland.id, (i) => {
                      if (i.runway) i.runway.headingRad = deg * DEG2RAD;
                    })
                  }
                />
                <SliderRow
                  label="Length"
                  value={selectedIsland.runway.length}
                  min={100}
                  max={1200}
                  step={5}
                  unit="m"
                  onChange={(v) =>
                    mutateIsland(selectedIsland.id, (i) => {
                      if (i.runway) i.runway.length = v;
                    })
                  }
                />
                <SliderRow
                  label="Width"
                  value={selectedIsland.runway.width}
                  min={10}
                  max={80}
                  step={1}
                  unit="m"
                  onChange={(v) =>
                    mutateIsland(selectedIsland.id, (i) => {
                      if (i.runway) i.runway.width = v;
                    })
                  }
                />
                <label className="flex flex-col gap-1 font-mono text-[10px]">
                  <span className="text-white/55">Surface</span>
                  <select
                    value={selectedIsland.runway.surface}
                    onChange={(e) =>
                      mutateIsland(selectedIsland.id, (i) => {
                        if (i.runway) i.runway.surface = e.target.value as 'paved' | 'dirt';
                      })
                    }
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  >
                    <option value="paved">Paved</option>
                    <option value="dirt">Dirt</option>
                  </select>
                </label>
              </div>
            )}

            {/* TREE-FREE ZONE INSPECTOR */}
            {selection?.kind === 'clearZone' && selectedIsland && selectedClearZone && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between font-mono">
                  <button
                    type="button"
                    onClick={() => onSelect({ kind: 'island', islandId: selectedIsland.id })}
                    className="cursor-pointer text-[10px] text-sky-300 hover:underline"
                  >
                    ← {selectedIsland.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTreeClearZone(selectedIsland.id, selectedClearZone.id)}
                    className="cursor-pointer rounded border border-rose-400/40 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20"
                  >
                    DELETE
                  </button>
                </div>

                <div className="font-mono text-[10px] font-bold tracking-widest text-orange-300">
                  TREE-FREE ZONE
                </div>

                <label className="flex flex-col gap-1 font-mono text-[10px]">
                  <span className="text-white/55">Zone ID</span>
                  <input
                    type="text"
                    value={selectedClearZone.id}
                    onChange={(e) => {
                      const nextId = e.target.value.trim();
                      if (!nextId) return;
                      mutateIsland(selectedIsland.id, (i) => {
                        const z = i.treeClearZones?.find((x) => x.id === selectedClearZone.id);
                        if (z) z.id = nextId;
                      });
                      onSelect({
                        kind: 'clearZone',
                        islandId: selectedIsland.id,
                        zoneId: nextId,
                      });
                    }}
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  />
                </label>

                <Vec3Inputs
                  label="Zone Center (m)"
                  value={selectedClearZone.center}
                  step={2}
                  onChange={(v) =>
                    mutateIsland(selectedIsland.id, (i) => {
                      const z = i.treeClearZones?.find((x) => x.id === selectedClearZone.id);
                      if (z) z.center = v;
                    })
                  }
                />

                <SliderRow
                  label="Radius"
                  value={selectedClearZone.radius}
                  min={10}
                  max={500}
                  step={2}
                  unit="m"
                  onChange={(r) =>
                    mutateIsland(selectedIsland.id, (i) => {
                      const z = i.treeClearZones?.find((x) => x.id === selectedClearZone.id);
                      if (z) z.radius = r;
                    })
                  }
                />
                <div className="rounded border border-white/10 bg-slate-950/60 p-2 font-mono text-[10px] text-white/60">
                  Drag the gizmo (<span className="text-amber-200">W</span>) to move this circle or scale (<span className="text-amber-200">R</span>) to resize it — procedural trees clear immediately.
                </div>
              </div>
            )}

            {/* PROP INSPECTOR */}
            {selection?.kind === 'prop' && selectedProp && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between font-mono">
                  <span className="text-[10px] font-bold tracking-widest text-emerald-300">
                    PROP
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={onDuplicateSelection}
                      className="cursor-pointer rounded border border-white/20 px-2 py-0.5 text-[10px] text-white/80 hover:bg-white/10"
                    >
                      DUP
                    </button>
                    <button
                      type="button"
                      onClick={onDeleteSelection}
                      className="cursor-pointer rounded border border-rose-400/40 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20"
                    >
                      DEL
                    </button>
                  </div>
                </div>

                <label className="flex flex-col gap-1 font-mono text-[10px]">
                  <span className="text-white/55">Prop ID</span>
                  <input
                    type="text"
                    value={selectedProp.id}
                    onChange={(e) => {
                      const nextId = e.target.value.trim();
                      if (!nextId) return;
                      const next = cloneWorldMap(map);
                      const p = next.props.find((x) => x.id === selectedProp.id);
                      if (!p) return;
                      p.id = nextId;
                      onPushMapChange(next);
                      onSelect({ kind: 'prop', propId: nextId });
                    }}
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  />
                </label>

                <label className="flex flex-col gap-1 font-mono text-[10px]">
                  <span className="text-white/55">Catalog Asset</span>
                  <select
                    value={
                      WORLD_PROP_CATALOG.some((a) => a.id === selectedProp.assetId)
                        ? selectedProp.assetId
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value === '__custom__') return;
                      mutateProp(selectedProp.id, (p) => {
                        p.assetId = e.target.value;
                        delete p.modelUrl;
                      });
                    }}
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  >
                    {WORLD_PROP_CATALOG.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                    <option value="__custom__">Custom ({selectedProp.assetId})</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 font-mono text-[10px]">
                  <span className="text-white/55">Override Model URL (optional)</span>
                  <input
                    type="text"
                    value={selectedProp.modelUrl ?? ''}
                    placeholder="/world/models/custom.glb"
                    onChange={(e) =>
                      mutateProp(selectedProp.id, (p) => {
                        const v = e.target.value.trim();
                        if (v) p.modelUrl = v;
                        else delete p.modelUrl;
                      })
                    }
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  />
                </label>

                <label className="flex flex-col gap-1 font-mono text-[10px]">
                  <span className="text-white/55">Parent Island</span>
                  <select
                    value={selectedProp.islandId ?? ''}
                    onChange={(e) =>
                      mutateProp(selectedProp.id, (p) => {
                        if (e.target.value) p.islandId = e.target.value;
                        else delete p.islandId;
                      })
                    }
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  >
                    <option value="">None (World Free)</option>
                    {map.islands.map((isl) => (
                      <option key={isl.id} value={isl.id}>
                        {isl.name}
                      </option>
                    ))}
                  </select>
                </label>

                <Vec3Inputs
                  label="Position (m)"
                  value={selectedProp.position}
                  step={0.5}
                  onChange={(v) =>
                    mutateProp(selectedProp.id, (p) => {
                      p.position = v;
                    })
                  }
                />
                <button
                  type="button"
                  onClick={onSnapToTerrain}
                  className="cursor-pointer rounded border border-emerald-400/45 bg-emerald-500/15 py-1.5 font-mono text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/25"
                >
                  Snap to Terrain [G]
                </button>

                <Vec3Inputs
                  label="Rotation (deg)"
                  value={selectedProp.rotationDeg}
                  step={1}
                  onChange={(v) =>
                    mutateProp(selectedProp.id, (p) => {
                      p.rotationDeg = v;
                    })
                  }
                />
                <SliderRow
                  label="Uniform Scale"
                  value={selectedProp.scale.x}
                  min={0.1}
                  max={10}
                  step={0.05}
                  unit="×"
                  onChange={(v) =>
                    mutateProp(selectedProp.id, (p) => {
                      p.scale = { x: v, y: v, z: v };
                    })
                  }
                />
                <Vec3Inputs
                  label="Scale XYZ"
                  value={selectedProp.scale}
                  step={0.05}
                  onChange={(v) =>
                    mutateProp(selectedProp.id, (p) => {
                      p.scale = {
                        x: Math.max(0.02, v.x),
                        y: Math.max(0.02, v.y),
                        z: Math.max(0.02, v.z),
                      };
                    })
                  }
                />

                <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
                  <label className="flex cursor-pointer items-center justify-between font-mono text-[10px]">
                    <span className="text-white/65">Collidable (Rapier Trimesh)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedProp.collidable)}
                      onChange={(e) =>
                        mutateProp(selectedProp.id, (p) => {
                          p.collidable = e.target.checked;
                        })
                      }
                      className="h-3.5 w-3.5 cursor-pointer accent-amber-300"
                    />
                  </label>
                  <label className="flex flex-col gap-1 font-mono text-[10px]">
                    <span className="text-white/55">Collider Mode</span>
                    <select
                      value={selectedProp.colliderMode ?? 'named_collider'}
                      onChange={(e) =>
                        mutateProp(selectedProp.id, (p) => {
                          p.colliderMode = e.target.value as WorldColliderMode;
                        })
                      }
                      className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                    >
                      {COLLIDER_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        {/* THEME TAB */}
        {tab === 'theme' && (
          <div className="flex flex-col">
            <div className="flex flex-col gap-2 border-b border-white/10 p-3">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="tracking-widest text-white/50">VISUAL THEME</span>
                {isThemeDirty && (
                  <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] text-amber-300">
                    MODIFIED
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <select
                  value={selectedPresetId}
                  onChange={(e) => onSelectThemePreset(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-white/15 bg-slate-950 px-2 py-1 font-mono text-[11px] text-white"
                >
                  {BUILTIN_VISUAL_THEMES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={onResetTheme}
                  disabled={!isThemeDirty}
                  className="cursor-pointer rounded border border-white/20 px-2.5 py-1 font-mono text-[10px] text-white/80 hover:bg-white/10 disabled:opacity-35"
                >
                  RESET
                </button>
              </div>
            </div>

            <Section
              title="SUN & LIGHTING"
              open={themeSections.lighting}
              onToggle={() => toggleSection('lighting')}
            >
              <label className="flex items-center justify-between font-mono text-[10px]">
                <span className="text-white/65">Tone Mapping</span>
                <select
                  value={theme.renderer.toneMapping}
                  onChange={(e) =>
                    onUpdateTheme((d) => {
                      d.renderer.toneMapping = e.target.value as ToneMappingMode;
                    })
                  }
                  className="rounded border border-white/15 bg-slate-950 px-2 py-0.5 text-white"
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
                value={theme.renderer.exposure}
                min={0.4}
                max={2.2}
                step={0.01}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.renderer.exposure = v;
                  })
                }
              />
              <SliderRow
                label="Sun Azimuth"
                value={theme.lighting.sunAzimuthDeg}
                min={0}
                max={360}
                step={1}
                unit="°"
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.lighting.sunAzimuthDeg = v;
                  })
                }
              />
              <SliderRow
                label="Sun Elevation"
                value={theme.lighting.sunElevationDeg}
                min={-5}
                max={89}
                step={0.5}
                unit="°"
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.lighting.sunElevationDeg = v;
                  })
                }
              />
              <ColorRow
                label="Sun Color"
                value={theme.lighting.sunColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.lighting.sunColor = c;
                  })
                }
              />
              <SliderRow
                label="Sun Intensity"
                value={theme.lighting.sunIntensity}
                min={0}
                max={4.5}
                step={0.05}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.lighting.sunIntensity = v;
                  })
                }
              />
              <ColorRow
                label="Hemi Sky"
                value={theme.lighting.hemiSkyColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.lighting.hemiSkyColor = c;
                  })
                }
              />
              <ColorRow
                label="Hemi Ground"
                value={theme.lighting.hemiGroundColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.lighting.hemiGroundColor = c;
                  })
                }
              />
              <SliderRow
                label="Hemi Intensity"
                value={theme.lighting.hemiIntensity}
                min={0}
                max={2.5}
                step={0.05}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.lighting.hemiIntensity = v;
                  })
                }
              />
            </Section>

            <Section title="FOG" open={themeSections.fog} onToggle={() => toggleSection('fog')}>
              <ColorRow
                label="Fog Color"
                value={theme.fog.color}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.fog.color = c;
                  })
                }
              />
              <SliderRow
                label="Fog Density"
                value={theme.fog.density}
                min={0}
                max={0.0015}
                step={0.00001}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.fog.density = v;
                  })
                }
              />
            </Section>

            <Section title="SKY" open={themeSections.sky} onToggle={() => toggleSection('sky')}>
              <ColorRow
                label="Zenith"
                value={theme.sky.zenithColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.sky.zenithColor = c;
                  })
                }
              />
              <ColorRow
                label="Mid Sky"
                value={theme.sky.midColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.sky.midColor = c;
                  })
                }
              />
              <ColorRow
                label="Horizon"
                value={theme.sky.horizonColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.sky.horizonColor = c;
                  })
                }
              />
              <ColorRow
                label="Below Horizon"
                value={theme.sky.belowHorizonColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.sky.belowHorizonColor = c;
                  })
                }
              />
              <ColorRow
                label="Sun Glow"
                value={theme.sky.sunGlowColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.sky.sunGlowColor = c;
                  })
                }
              />
              <SliderRow
                label="Sun Glow Power"
                value={theme.sky.sunGlowPower}
                min={1}
                max={48}
                step={0.5}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.sky.sunGlowPower = v;
                  })
                }
              />
              <SliderRow
                label="Sun Glow Intensity"
                value={theme.sky.sunGlowIntensity}
                min={0}
                max={1.5}
                step={0.02}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.sky.sunGlowIntensity = v;
                  })
                }
              />
            </Section>

            <Section
              title="CLOUDS"
              open={themeSections.clouds}
              onToggle={() => toggleSection('clouds')}
            >
              <ColorRow
                label="Color"
                value={theme.clouds.color}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.clouds.color = c;
                  })
                }
              />
              <ColorRow
                label="Emissive"
                value={theme.clouds.emissiveColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.clouds.emissiveColor = c;
                  })
                }
              />
              <SliderRow
                label="Emissive Intensity"
                value={theme.clouds.emissiveIntensity}
                min={0}
                max={1.5}
                step={0.02}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.clouds.emissiveIntensity = v;
                  })
                }
              />
              <SliderRow
                label="Opacity"
                value={theme.clouds.opacity}
                min={0.1}
                max={1}
                step={0.01}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.clouds.opacity = v;
                  })
                }
              />
              <SliderRow
                label="Scale"
                value={theme.clouds.scaleMultiplier}
                min={0.4}
                max={2.2}
                step={0.02}
                unit="×"
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.clouds.scaleMultiplier = v;
                  })
                }
              />
            </Section>

            <Section
              title="OCEAN"
              open={themeSections.ocean}
              onToggle={() => toggleSection('ocean')}
            >
              <ColorRow
                label="Deep"
                value={theme.ocean.deepColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.ocean.deepColor = c;
                  })
                }
              />
              <ColorRow
                label="Shallow"
                value={theme.ocean.shallowColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.ocean.shallowColor = c;
                  })
                }
              />
              <ColorRow
                label="Foam"
                value={theme.ocean.foamColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.ocean.foamColor = c;
                  })
                }
              />
              <ColorRow
                label="Sun Tint"
                value={theme.ocean.sunColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.ocean.sunColor = c;
                  })
                }
              />
              <SliderRow
                label="Specular"
                value={theme.ocean.specularStrength}
                min={0}
                max={2.5}
                step={0.05}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.ocean.specularStrength = v;
                  })
                }
              />
              <SliderRow
                label="Cel Diffuse"
                value={theme.ocean.celDiffuseStrength}
                min={0}
                max={0.8}
                step={0.01}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.ocean.celDiffuseStrength = v;
                  })
                }
              />
              <SliderRow
                label="Wave Scale"
                value={theme.ocean.waveAmplitudeScale}
                min={0}
                max={2.5}
                step={0.05}
                unit="×"
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.ocean.waveAmplitudeScale = v;
                  })
                }
              />
            </Section>

            <Section
              title="TERRAIN & BIOMES"
              open={themeSections.terrain}
              onToggle={() => toggleSection('terrain')}
            >
              <label className="flex cursor-pointer items-center justify-between font-mono text-[10px]">
                <span className="text-white/65">Flat Shading</span>
                <input
                  type="checkbox"
                  checked={theme.terrain.flatShading}
                  onChange={(e) =>
                    onUpdateTheme((d) => {
                      d.terrain.flatShading = e.target.checked;
                    })
                  }
                  className="h-3.5 w-3.5 accent-sky-400"
                />
              </label>
              <SliderRow
                label="Roughness"
                value={theme.terrain.roughness}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.terrain.roughness = v;
                  })
                }
              />
              <SliderRow
                label="Metalness"
                value={theme.terrain.metalness}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.terrain.metalness = v;
                  })
                }
              />
              <ColorRow
                label="Foam Ring"
                value={theme.terrain.foamRingColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.terrain.foamRingColor = c;
                  })
                }
              />
              <SliderRow
                label="Foam Opacity"
                value={theme.terrain.foamRingOpacity}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) =>
                  onUpdateTheme((d) => {
                    d.terrain.foamRingOpacity = v;
                  })
                }
              />
              <ColorRow
                label="Shore Deep"
                value={theme.terrain.deepWaterColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.terrain.deepWaterColor = c;
                  })
                }
              />
              <ColorRow
                label="Shore Shallow"
                value={theme.terrain.shallowWaterColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.terrain.shallowWaterColor = c;
                  })
                }
              />
              <ColorRow
                label="Sand"
                value={theme.terrain.sandColor}
                onChange={(c) =>
                  onUpdateTheme((d) => {
                    d.terrain.sandColor = c;
                  })
                }
              />

              <div className="mt-1 grid grid-cols-4 gap-1 border-t border-white/10 pt-2">
                {BIOME_TABS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setActiveBiome(b.id)}
                    className={`cursor-pointer rounded border py-1 font-mono text-[9px] font-semibold ${
                      activeBiome === b.id
                        ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                        : 'border-white/10 text-white/50 hover:text-white'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              {activeBiome === 'hub' && (
                <>
                  <ColorRow label="Low" value={theme.terrain.biomes.hub.lowColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.hub.lowColor = c; })} />
                  <ColorRow label="Mid" value={theme.terrain.biomes.hub.midColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.hub.midColor = c; })} />
                  <ColorRow label="High" value={theme.terrain.biomes.hub.highColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.hub.highColor = c; })} />
                </>
              )}
              {activeBiome === 'volcano' && (
                <>
                  <ColorRow label="Low" value={theme.terrain.biomes.volcano.lowColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.volcano.lowColor = c; })} />
                  <ColorRow label="Mid" value={theme.terrain.biomes.volcano.midColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.volcano.midColor = c; })} />
                  <ColorRow label="High" value={theme.terrain.biomes.volcano.highColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.volcano.highColor = c; })} />
                  <ColorRow label="Crater" value={theme.terrain.biomes.volcano.craterColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.volcano.craterColor = c; })} />
                </>
              )}
              {activeBiome === 'lighthouse' && (
                <>
                  <ColorRow label="Low" value={theme.terrain.biomes.lighthouse.lowColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.lighthouse.lowColor = c; })} />
                  <ColorRow label="Mid" value={theme.terrain.biomes.lighthouse.midColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.lighthouse.midColor = c; })} />
                  <ColorRow label="High" value={theme.terrain.biomes.lighthouse.highColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.lighthouse.highColor = c; })} />
                </>
              )}
              {activeBiome === 'atoll' && (
                <>
                  <ColorRow label="Dunes" value={theme.terrain.biomes.atoll.duneColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.atoll.duneColor = c; })} />
                  <ColorRow label="Foliage" value={theme.terrain.biomes.atoll.foliageColor} onChange={(c) => onUpdateTheme((d) => { d.terrain.biomes.atoll.foliageColor = c; })} />
                </>
              )}
            </Section>
          </div>
        )}

        {/* EXPORT / IMPORT TAB */}
        {tab === 'export' && (
          <div className="flex flex-col gap-4 p-4 font-mono text-[10px]">
            <div className="flex flex-col gap-2">
              <div className="font-semibold tracking-widest text-sky-300">WORLD MAP</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-white/55">Map ID</span>
                  <input
                    type="text"
                    value={map.id}
                    onChange={(e) => {
                      const next = cloneWorldMap(map);
                      next.id = e.target.value;
                      onPushMapChange(next);
                    }}
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-white/55">Display Name</span>
                  <input
                    type="text"
                    value={map.name}
                    onChange={(e) => {
                      const next = cloneWorldMap(map);
                      next.name = e.target.value;
                      onPushMapChange(next);
                    }}
                    className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void copyText(serializeWorldMap(map, true), 'WorldMap JSON')}
                  className="cursor-pointer rounded border border-sky-400/45 bg-sky-500/15 py-1.5 font-semibold text-sky-100 hover:bg-sky-500/25"
                >
                  COPY MAP JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadTextFile(`${map.id || 'world'}.world.json`, serializeWorldMap(map, true));
                    onStatus(`Exported ${map.id}.world.json`);
                  }}
                  className="cursor-pointer rounded border border-amber-300/60 bg-amber-400/15 py-1.5 font-semibold text-amber-200 hover:bg-amber-400/25"
                >
                  DOWNLOAD .JSON
                </button>
              </div>
              <button
                type="button"
                onClick={exportDefaultWorldTs}
                className="cursor-pointer rounded border border-white/20 bg-white/[0.04] py-1.5 text-white/85 hover:bg-white/10"
              >
                DOWNLOAD defaultWorld.ts
              </button>
              <textarea
                value={mapDraft}
                onChange={(e) => setMapDraft(e.target.value)}
                rows={6}
                spellCheck={false}
                placeholder="Paste WorldMapDefinition JSON to import..."
                className="w-full rounded border border-white/15 bg-slate-950 p-2 text-sky-100 outline-none focus:border-sky-400"
              />
              <button
                type="button"
                onClick={() => {
                  const res = onImportMapJson(mapDraft);
                  if (res.ok) onStatus('Imported WorldMap JSON');
                  else onStatus(res.error ?? 'Invalid WorldMap JSON');
                }}
                className="cursor-pointer rounded border border-emerald-400/50 bg-emerald-500/15 py-1.5 font-semibold text-emerald-100 hover:bg-emerald-500/25"
              >
                IMPORT MAP JSON
              </button>
            </div>

            <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
              <div className="font-semibold tracking-widest text-amber-300">VISUAL THEME</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void copyText(serializeVisualTheme(theme, true), 'Theme JSON')}
                  className="cursor-pointer rounded border border-sky-400/45 bg-sky-500/15 py-1.5 font-semibold text-sky-100 hover:bg-sky-500/25"
                >
                  COPY THEME
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadTextFile(
                      `${theme.id || 'theme'}.theme.json`,
                      serializeVisualTheme(theme, true)
                    );
                    onStatus(`Exported ${theme.id}.theme.json`);
                  }}
                  className="cursor-pointer rounded border border-amber-300/60 bg-amber-400/15 py-1.5 font-semibold text-amber-200 hover:bg-amber-400/25"
                >
                  DOWNLOAD .JSON
                </button>
              </div>
              <textarea
                value={themeDraft}
                onChange={(e) => setThemeDraft(e.target.value)}
                rows={5}
                spellCheck={false}
                placeholder="Paste VisualTheme JSON to import..."
                className="w-full rounded border border-white/15 bg-slate-950 p-2 text-amber-100 outline-none focus:border-amber-300"
              />
              <button
                type="button"
                onClick={() => {
                  const res = onImportThemeJson(themeDraft);
                  if (res.ok) onStatus('Imported VisualTheme JSON');
                  else onStatus(res.error ?? 'Invalid VisualTheme JSON');
                }}
                className="cursor-pointer rounded border border-emerald-400/50 bg-emerald-500/15 py-1.5 font-semibold text-emerald-100 hover:bg-emerald-500/25"
              >
                IMPORT THEME JSON
              </button>
            </div>

            <div className="border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => {
                  const parsed = parseWorldMapJson(serializeWorldMap(map, false));
                  const tParsed = parseVisualThemeJson(
                    serializeVisualTheme(sanitizeVisualTheme(cloneVisualTheme(theme)), false)
                  );
                  if (parsed && tParsed) {
                    onStatus(
                      `Schema OK: ${parsed.islands.length} islands, ${parsed.props.length} props`
                    );
                  }
                }}
                className="w-full cursor-pointer rounded border border-white/15 py-1.5 text-white/70 hover:bg-white/10"
              >
                VALIDATE SCHEMA
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
