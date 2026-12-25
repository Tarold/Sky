import { useRef, useState, type ReactNode } from 'react';
import {
  DEFAULT_VISUAL_THEME,
  DEFAULT_WORLD_MAP,
  cloneVisualTheme,
  cloneWorldMap,
  getVisualThemeById,
  parseVisualThemeJson,
  parseWorldMapJson,
  sanitizeVisualTheme,
  serializeWorldMap,
  type VisualTheme,
  type WorldMapDefinition,
} from '@sky/shared';
import { sampleIslandHeight } from '@client-world/IslandBuilder';
import {
  WorldStudioViewport,
  type GltfInspectionInfo,
  type WorldStudioViewportHandle,
} from './WorldStudioViewport';
import { WorldInspectorPanel, WorldOutlinerSidebar } from './WorldInspectorPanel';
import {
  commitGestureHistory,
  createDefaultGltfIsland,
  createDefaultProceduralIsland,
  createDefaultRunwayForIsland,
  createPropPlacement,
  createTreeClearZoneForIsland,
  createWorldHistory,
  pushWorldHistory,
  redoWorldHistory,
  replaceWorldPresent,
  sampleProceduralWorldGroundY,
  undoWorldHistory,
  type GizmoMode,
  type WorldSelection,
} from './worldStudioState';

interface WorldStudioProps {
  modeSwitcher: ReactNode;
}

export function WorldStudio({ modeSwitcher }: WorldStudioProps) {
  const [history, setHistory] = useState(() => createWorldHistory(DEFAULT_WORLD_MAP));
  const [selectedPresetId, setSelectedPresetId] = useState(DEFAULT_VISUAL_THEME.id);
  const [theme, setTheme] = useState<VisualTheme>(() => cloneVisualTheme(DEFAULT_VISUAL_THEME));
  const [selection, setSelection] = useState<WorldSelection>({
    kind: 'island',
    islandId: DEFAULT_WORLD_MAP.islands[0].id,
  });
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('translate');
  const [freeFlyMode, setFreeFlyMode] = useState(false);
  const [moveAttachedChildren, setMoveAttachedChildren] = useState(true);
  const [showScaleGhost, setShowScaleGhost] = useState(true);
  const [lastGltfInfo, setLastGltfInfo] = useState<GltfInspectionInfo | null>(null);
  const [customModels, setCustomModels] = useState<GltfInspectionInfo[]>([]);
  const [placeOnTargetIsland, setPlaceOnTargetIsland] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const viewportRef = useRef<WorldStudioViewportHandle | null>(null);
  const glbFileInputRef = useRef<HTMLInputElement | null>(null);

  const map = history.present;

  const flash = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const pushMap = (next: WorldMapDefinition) => {
    setHistory((h) => pushWorldHistory(h, next));
  };

  const handleSelect = (sel: WorldSelection, focus = false) => {
    setSelection(sel);
    if (focus && sel) {
      window.requestAnimationFrame(() => {
        viewportRef.current?.focusSelection(sel);
      });
    }
  };

  const handleAddProceduralIsland = () => {
    const focus = viewportRef.current?.getCameraGroundTarget() ?? { x: 600, y: 0, z: 600 };
    const next = cloneWorldMap(map);
    const island = createDefaultProceduralIsland(next.islands.length, {
      x: focus.x,
      z: focus.z,
    });
    next.islands.push(island);
    pushMap(next);
    handleSelect({ kind: 'island', islandId: island.id }, true);
    flash(`Added ${island.name}`);
  };

  const handleAddGltfIsland = () => {
    const focus = viewportRef.current?.getCameraGroundTarget() ?? { x: 600, y: 0, z: -600 };
    const next = cloneWorldMap(map);
    const island = createDefaultGltfIsland(next.islands.length, { x: focus.x, z: focus.z });
    next.islands.push(island);
    pushMap(next);
    handleSelect({ kind: 'island', islandId: island.id }, true);
    flash(`Added ${island.name} (drop a .glb onto viewport to replace)`);
  };

  const handleAddCatalogModel = (assetId: string, modelUrl?: string) => {
    const targetIsland = (() => {
      if (!placeOnTargetIsland) return null;
      if (
        selection?.kind === 'island' ||
        selection?.kind === 'runway' ||
        selection?.kind === 'clearZone'
      ) {
        return map.islands.find((i) => i.id === selection.islandId) ?? null;
      }
      if (selection?.kind === 'prop') {
        const p = map.props.find((x) => x.id === selection.propId);
        if (p?.islandId) return map.islands.find((i) => i.id === p.islandId) ?? null;
      }
      return map.islands[0] ?? null;
    })();

    const target = targetIsland
      ? (() => {
          // Place offset slightly from center/runway so new models are immediately visible
          const offsetAngle = (map.props.length * 1.15) % (Math.PI * 2);
          const dist = Math.min(targetIsland.radius * 0.35, 65);
          return {
            x: targetIsland.position.x + Math.cos(offsetAngle) * dist,
            z: targetIsland.position.z + Math.sin(offsetAngle) * dist,
          };
        })()
      : (() => {
          const cam = viewportRef.current?.getCameraGroundTarget() ?? { x: 0, y: 12, z: 0 };
          return { x: cam.x, z: cam.z };
        })();

    const ground = sampleProceduralWorldGroundY(
      map.islands,
      target.x,
      target.z,
      sampleIslandHeight
    );
    const next = cloneWorldMap(map);
    const placement = createPropPlacement(
      assetId,
      { x: target.x, y: ground.y, z: target.z },
      next.props.length,
      {
        ...(modelUrl ? { modelUrl } : {}),
        islandId: targetIsland?.id ?? ground.islandId,
      }
    );
    next.props.push(placement);
    pushMap(next);
    handleSelect({ kind: 'prop', propId: placement.id }, true);
    flash(
      targetIsland
        ? `Added ${placement.id} to ${targetIsland.name}`
        : `Placed ${placement.id}`
    );
  };

  const handleAddTreeClearZone = (islandId: string) => {
    const next = cloneWorldMap(map);
    const isl = next.islands.find((i) => i.id === islandId);
    if (!isl) return;
    const camTarget = viewportRef.current?.getCameraGroundTarget();
    const useCam =
      camTarget &&
      Math.hypot(camTarget.x - isl.position.x, camTarget.z - isl.position.z) < isl.radius * 1.1;
    const cx = useCam ? camTarget.x : isl.position.x;
    const cz = useCam ? camTarget.z : isl.position.z;
    const groundY =
      isl.visual?.type === 'gltf'
        ? isl.position.y + 4
        : sampleIslandHeight(isl, cx - isl.position.x, cz - isl.position.z) + isl.position.y;
    const zone = createTreeClearZoneForIsland(isl, { x: cx, z: cz }, groundY);
    if (!isl.treeClearZones) isl.treeClearZones = [];
    isl.treeClearZones.push(zone);
    pushMap(next);
    handleSelect({ kind: 'clearZone', islandId, zoneId: zone.id });
    flash(`Added tree-free zone ${zone.id} on ${isl.name}`);
  };

  const handleDeleteTreeClearZone = (islandId: string, zoneId: string) => {
    const next = cloneWorldMap(map);
    const isl = next.islands.find((i) => i.id === islandId);
    if (!isl || !isl.treeClearZones) return;
    isl.treeClearZones = isl.treeClearZones.filter((z) => z.id !== zoneId);
    pushMap(next);
    if (
      selection?.kind === 'clearZone' &&
      selection.islandId === islandId &&
      selection.zoneId === zoneId
    ) {
      setSelection({ kind: 'island', islandId });
    }
    flash(`Removed tree-free zone ${zoneId}`);
  };

  const handleDeleteProp = (propId: string) => {
    const next = cloneWorldMap(map);
    next.props = next.props.filter((p) => p.id !== propId);
    pushMap(next);
    if (selection?.kind === 'prop' && selection.propId === propId) {
      setSelection(null);
    }
    flash(`Deleted ${propId}`);
  };

  const handleAddRunway = (islandId: string) => {
    const next = cloneWorldMap(map);
    const isl = next.islands.find((i) => i.id === islandId);
    if (!isl) return;
    const groundY =
      isl.visual?.type === 'gltf'
        ? isl.position.y + 4
        : sampleIslandHeight(isl, 0, 0) + isl.position.y;
    isl.runway = createDefaultRunwayForIsland(isl, groundY);
    pushMap(next);
    setSelection({ kind: 'runway', islandId });
    flash(`Added runway on ${isl.name}`);
  };

  const handleRemoveRunway = (islandId: string) => {
    const next = cloneWorldMap(map);
    const isl = next.islands.find((i) => i.id === islandId);
    if (!isl || !isl.runway) return;
    delete isl.runway;
    pushMap(next);
    setSelection({ kind: 'island', islandId });
    flash(`Removed runway from ${isl.name}`);
  };

  const handleDeleteSelection = () => {
    if (!selection) return;
    if (selection.kind === 'prop') {
      handleDeleteProp(selection.propId);
      return;
    }
    if (selection.kind === 'runway') {
      handleRemoveRunway(selection.islandId);
      return;
    }
    if (selection.kind === 'clearZone') {
      handleDeleteTreeClearZone(selection.islandId, selection.zoneId);
      return;
    }
    if (selection.kind === 'island' && map.islands.length > 1) {
      const next = cloneWorldMap(map);
      next.islands = next.islands.filter((i) => i.id !== selection.islandId);
      pushMap(next);
      setSelection({ kind: 'island', islandId: next.islands[0].id });
      flash(`Removed island ${selection.islandId}`);
    }
  };

  const handleDuplicateSelection = () => {
    if (!selection) return;
    const next = cloneWorldMap(map);
    if (selection.kind === 'prop') {
      const src = next.props.find((p) => p.id === selection.propId);
      if (!src) return;
      const copy = {
        ...src,
        id: `${src.assetId}-copy-${next.props.length + 1}`,
        position: { x: src.position.x + 18, y: src.position.y, z: src.position.z },
        rotationDeg: { ...src.rotationDeg },
        scale: { ...src.scale },
      };
      next.props.push(copy);
      pushMap(next);
      setSelection({ kind: 'prop', propId: copy.id });
      flash(`Duplicated ${copy.id}`);
    } else if (selection.kind === 'island') {
      const src = next.islands.find((i) => i.id === selection.islandId);
      if (!src) return;
      const shiftX = src.radius * 2.2;
      const copyId = `${src.id}-copy-${next.islands.length + 1}`;
      const copy = {
        ...src,
        id: copyId,
        name: `${src.name} Copy`,
        position: { x: src.position.x + shiftX, y: src.position.y, z: src.position.z },
        ...(src.runway
          ? {
              runway: {
                ...src.runway,
                center: {
                  x: src.runway.center.x + shiftX,
                  y: src.runway.center.y,
                  z: src.runway.center.z,
                },
              },
            }
          : {}),
      };
      next.islands.push(copy);
      pushMap(next);
      handleSelect({ kind: 'island', islandId: copyId }, true);
      flash(`Duplicated ${copy.name}`);
    }
  };

  const handleExportQuick = () => {
    const json = serializeWorldMap(map, true);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${map.id || 'world'}.world.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash(`Exported ${map.id}.world.json`);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-white">
      <input
        ref={glbFileInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void viewportRef.current?.registerDroppedGltf(f);
          e.target.value = '';
        }}
      />

      {/* Top Studio Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-slate-900 px-4">
        <div className="flex items-center gap-3">
          {modeSwitcher}
          <div className="h-5 w-px bg-white/15" />
          <div className="flex items-center gap-1 font-mono text-[10px]">
            {([
              { id: 'translate', label: 'MOVE [W]' },
              { id: 'rotate', label: 'ROT [E]' },
              { id: 'scale', label: 'SCL [R]' },
            ] as { id: GizmoMode; label: string }[]).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setGizmoMode(m.id)}
                className={`cursor-pointer rounded border px-2 py-1 transition ${
                  gizmoMode === m.id
                    ? 'border-amber-300/70 bg-amber-400/20 text-amber-200'
                    : 'border-white/15 text-white/55 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          {statusMessage && (
            <span className="truncate font-mono text-[10px] text-emerald-300">
              {statusMessage}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => viewportRef.current?.snapSelectedToTerrain()}
            className="cursor-pointer rounded border border-white/15 px-2 py-1 text-white/80 hover:bg-white/10"
          >
            SNAP [G]
          </button>
          <button
            type="button"
            onClick={() => viewportRef.current?.focusSelection()}
            className="cursor-pointer rounded border border-white/15 px-2 py-1 text-white/80 hover:bg-white/10"
          >
            FOCUS [F]
          </button>
          <button
            type="button"
            onClick={() => setFreeFlyMode((v) => !v)}
            className={`cursor-pointer rounded border px-2 py-1 transition ${
              freeFlyMode
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                : 'border-white/15 text-white/70 hover:bg-white/10'
            }`}
          >
            FLY [V]
          </button>
          <button
            type="button"
            onClick={() => setShowScaleGhost((v) => !v)}
            className={`cursor-pointer rounded border px-2 py-1 transition ${
              showScaleGhost
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                : 'border-white/15 text-white/55 hover:bg-white/10'
            }`}
          >
            GHOST
          </button>
          <div className="mx-1 h-4 w-px bg-white/15" />
          <button
            type="button"
            onClick={() => setHistory(undoWorldHistory)}
            disabled={history.past.length === 0}
            className="cursor-pointer rounded border border-white/15 px-2 py-1 text-white/80 hover:bg-white/10 disabled:opacity-35"
          >
            UNDO
          </button>
          <button
            type="button"
            onClick={() => setHistory(redoWorldHistory)}
            disabled={history.future.length === 0}
            className="cursor-pointer rounded border border-white/15 px-2 py-1 text-white/80 hover:bg-white/10 disabled:opacity-35"
          >
            REDO
          </button>
          <button
            type="button"
            onClick={handleExportQuick}
            className="ml-1 cursor-pointer rounded border border-amber-300/60 bg-amber-400/15 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-400/25"
          >
            EXPORT JSON
          </button>
        </div>
      </header>

      {/* Main 3-column Studio Workspace */}
      <div className="flex min-h-0 flex-1">
        <WorldOutlinerSidebar
          map={map}
          selection={selection}
          customModels={customModels}
          placeOnTargetIsland={placeOnTargetIsland}
          onTogglePlaceOnTargetIsland={setPlaceOnTargetIsland}
          onSelect={handleSelect}
          onAddProceduralIsland={handleAddProceduralIsland}
          onAddGltfIsland={handleAddGltfIsland}
          onAddCatalogModel={handleAddCatalogModel}
          onDeleteProp={handleDeleteProp}
          onDeleteClearZone={handleDeleteTreeClearZone}
          onTriggerLoadLocalGlb={() => glbFileInputRef.current?.click()}
        />

        <div className="min-w-0 flex-1">
          <WorldStudioViewport
            ref={viewportRef}
            map={map}
            theme={theme}
            selection={selection}
            gizmoMode={gizmoMode}
            freeFlyMode={freeFlyMode}
            moveAttachedChildren={moveAttachedChildren}
            showScaleGhost={showScaleGhost}
            onSelect={(sel) => setSelection(sel)}
            onGizmoModeChange={setGizmoMode}
            onToggleFreeFly={() => setFreeFlyMode((v) => !v)}
            onLiveMapChange={(next) => setHistory((h) => replaceWorldPresent(h, next))}
            onCommitGesture={(startMap, finalMap) =>
              setHistory((h) => commitGestureHistory(h, startMap, finalMap))
            }
            onPushMapChange={pushMap}
            onDeleteSelection={handleDeleteSelection}
            onUndo={() => setHistory(undoWorldHistory)}
            onRedo={() => setHistory(redoWorldHistory)}
            onGltfLoaded={(info) => {
              setLastGltfInfo(info);
              setCustomModels((prev) =>
                prev.some((m) => m.modelUrl === info.modelUrl) ? prev : [...prev, info]
              );
            }}
            onStatus={flash}
          />
        </div>

        <WorldInspectorPanel
          map={map}
          theme={theme}
          selectedPresetId={selectedPresetId}
          selection={selection}
          moveAttachedChildren={moveAttachedChildren}
          lastGltfInfo={lastGltfInfo}
          onToggleMoveChildren={setMoveAttachedChildren}
          onPushMapChange={pushMap}
          onSelect={handleSelect}
          onSnapToTerrain={() => viewportRef.current?.snapSelectedToTerrain()}
          onAddRunway={handleAddRunway}
          onRemoveRunway={handleRemoveRunway}
          onAddTreeClearZone={handleAddTreeClearZone}
          onDeleteTreeClearZone={handleDeleteTreeClearZone}
          onDuplicateSelection={handleDuplicateSelection}
          onDeleteSelection={handleDeleteSelection}
          onTriggerLoadLocalGlb={() => glbFileInputRef.current?.click()}
          onSelectThemePreset={(id) => {
            setSelectedPresetId(id);
            setTheme(cloneVisualTheme(getVisualThemeById(id)));
            flash(`Theme preset: ${id}`);
          }}
          onUpdateTheme={(mutator) => {
            setTheme((curr) => {
              const draft = cloneVisualTheme(curr);
              mutator(draft);
              delete draft.builtIn;
              return sanitizeVisualTheme(draft, curr);
            });
          }}
          onResetTheme={() => {
            setTheme(cloneVisualTheme(getVisualThemeById(selectedPresetId)));
            flash('Reset theme to preset');
          }}
          onImportThemeJson={(raw) => {
            const parsed = parseVisualThemeJson(raw);
            if (!parsed) return { ok: false, error: 'Invalid VisualTheme JSON' };
            const presetMatch = BUILTIN_VISUAL_THEMES_IDS.has(parsed.id)
              ? parsed.id
              : selectedPresetId;
            setSelectedPresetId(presetMatch);
            setTheme(parsed);
            return { ok: true };
          }}
          onImportMapJson={(raw) => {
            const parsed = parseWorldMapJson(raw);
            if (!parsed) return { ok: false, error: 'Invalid WorldMap JSON' };
            pushMap(parsed);
            setSelection(
              parsed.islands[0] ? { kind: 'island', islandId: parsed.islands[0].id } : null
            );
            return { ok: true };
          }}
          onStatus={flash}
        />
      </div>
    </div>
  );
}

const BUILTIN_VISUAL_THEMES_IDS = new Set([
  'azure-day',
  'golden-hour',
  'pastel-ghibli',
  'stormy-dusk',
]);
