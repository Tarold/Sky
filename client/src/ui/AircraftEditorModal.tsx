import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Plane,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AIRCRAFT_LIVERY_COLORS,
  BUILTIN_AIRCRAFT_DESIGNS,
  MAX_AIRCRAFT_NAME_LENGTH,
  MAX_CUSTOM_PARTS,
  cloneAircraftDesign,
  computeAutoBalancedFlight,
  estimateFlightMetrics,
  parseAircraftDesignJson,
  serializeAircraftDesign,
  type AircraftDesign,
  type CustomAircraftPart,
  type EngineType,
  type PartColorSlot,
  type PartShape,
  type TailLayout,
  type WingLayout,
} from '@sky/shared';
import { useAircraftStore } from '../store/aircraftStore';
import { AircraftPreviewCanvas } from './AircraftPreviewCanvas';

type EditorTab = 'style' | 'airframe' | 'parts' | 'flight';

const WING_OPTIONS: { id: WingLayout; label: string; desc: string }[] = [
  { id: 'high', label: 'Високе', desc: 'Стабільне' },
  { id: 'mid', label: 'Середнє', desc: 'Універсальне' },
  { id: 'low', label: 'Низьке', desc: 'Маневрене' },
  { id: 'biplane', label: 'Біплан', desc: '2 крила' },
  { id: 'delta', label: 'Дельта', desc: 'Швидкісне' },
];

const TAIL_OPTIONS: { id: TailLayout; label: string }[] = [
  { id: 'conventional', label: 'Класичний' },
  { id: 't-tail', label: 'T-хвіст' },
  { id: 'v-tail', label: 'V-хвіст' },
  { id: 'twin', label: 'Подвійний' },
];

const ENGINE_OPTIONS: { id: EngineType; label: string; desc: string }[] = [
  { id: 'prop_nose', label: 'Носовий гвинт', desc: 'Поршневий' },
  { id: 'twin_prop', label: '2 гвинти', desc: 'На крилах' },
  { id: 'jet_single', label: '1 реактивний', desc: 'Швидкий' },
  { id: 'jet_twin', label: '2 реактивних', desc: 'Максимальна тяга' },
];

const SHAPE_OPTIONS: { id: PartShape; label: string }[] = [
  { id: 'box', label: 'Блок' },
  { id: 'cylinder', label: 'Циліндр' },
  { id: 'cone', label: 'Конус' },
  { id: 'sphere', label: 'Сфера' },
];

const COLOR_SLOT_OPTIONS: { id: PartColorSlot; label: string }[] = [
  { id: 'body', label: 'Корпус' },
  { id: 'accent', label: 'Акцент' },
  { id: 'secondary', label: 'Смуги' },
  { id: 'glass', label: 'Скло' },
  { id: 'dark', label: 'Темний' },
  { id: 'custom', label: 'Свій' },
];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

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
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono text-sky-200">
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
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-sky-400"
      />
    </label>
  );
}

export function AircraftEditorModal() {
  const customDesigns = useAircraftStore((s) => s.customDesigns);
  const activeAircraftId = useAircraftStore((s) => s.activeAircraftId);
  const closeEditor = useAircraftStore((s) => s.closeEditor);
  const saveCustomDesign = useAircraftStore((s) => s.saveCustomDesign);
  const deleteCustomDesign = useAircraftStore((s) => s.deleteCustomDesign);
  const applyDesign = useAircraftStore((s) => s.applyDesign);

  const allDesigns = useMemo(
    () => [...BUILTIN_AIRCRAFT_DESIGNS, ...customDesigns],
    [customDesigns]
  );

  const [draft, setDraft] = useState<AircraftDesign>(() => {
    const initial =
      BUILTIN_AIRCRAFT_DESIGNS.find((d) => d.id === activeAircraftId) ??
      customDesigns.find((d) => d.id === activeAircraftId) ??
      BUILTIN_AIRCRAFT_DESIGNS[0];
    return cloneAircraftDesign(initial);
  });
  const [tab, setTab] = useState<EditorTab>('style');
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isBuiltIn = BUILTIN_AIRCRAFT_DESIGNS.some((d) => d.id === draft.id);
  const selectedPart = draft.customParts.find((p) => p.id === selectedPartId) ?? null;
  const metrics = useMemo(() => estimateFlightMetrics(draft), [draft]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeEditor();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeEditor]);

  const showStatus = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 2800);
  };

  // Auto-fork built-in preset into a custom copy when user modifies it
  const mutateDraft = (updater: (next: AircraftDesign) => void) => {
    setDraft((prev) => {
      const copy = cloneAircraftDesign(prev);
      if (copy.builtIn || BUILTIN_AIRCRAFT_DESIGNS.some((d) => d.id === copy.id)) {
        copy.id = makeId('custom');
        copy.builtIn = false;
        copy.name = `${copy.name} Custom`.slice(0, MAX_AIRCRAFT_NAME_LENGTH);
      }
      updater(copy);
      return copy;
    });
  };

  const handleSelectDesign = (design: AircraftDesign) => {
    setDraft(cloneAircraftDesign(design));
    setSelectedPartId(design.customParts[0]?.id ?? null);
  };

  const handleNew = () => {
    const next = cloneAircraftDesign(BUILTIN_AIRCRAFT_DESIGNS[0]);
    next.id = makeId('custom');
    next.builtIn = false;
    next.name = `Новий літак ${customDesigns.length + 1}`.slice(0, MAX_AIRCRAFT_NAME_LENGTH);
    next.colors.accent =
      AIRCRAFT_LIVERY_COLORS[customDesigns.length % AIRCRAFT_LIVERY_COLORS.length];
    saveCustomDesign(next);
    setDraft(next);
    setSelectedPartId(null);
    showStatus('Створено новий літак');
  };

  const handleClone = () => {
    const next = cloneAircraftDesign(draft);
    next.id = makeId('custom');
    next.builtIn = false;
    next.name = `${draft.name} Копія`.slice(0, MAX_AIRCRAFT_NAME_LENGTH);
    saveCustomDesign(next);
    setDraft(next);
    showStatus('Скопійовано у власні літаки');
  };

  const handleDelete = () => {
    if (isBuiltIn) return;
    deleteCustomDesign(draft.id);
    const fallback = cloneAircraftDesign(BUILTIN_AIRCRAFT_DESIGNS[0]);
    setDraft(fallback);
    setSelectedPartId(null);
    showStatus('Літак видалено');
  };

  const handleExport = () => {
    const json = serializeAircraftDesign(draft);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = draft.name.toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/gi, '-').replace(/^-|-$/g, '') || 'aircraft';
    a.download = `${slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus('Експортовано JSON');
  };

  const handleImportFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseAircraftDesignJson(String(reader.result ?? ''));
      if (!parsed) {
        showStatus('Помилка: некоректний JSON файл');
        return;
      }
      parsed.id = makeId('import');
      parsed.builtIn = false;
      saveCustomDesign(parsed);
      setDraft(parsed);
      setSelectedPartId(parsed.customParts[0]?.id ?? null);
      showStatus(`Імпортовано: ${parsed.name}`);
    };
    reader.readAsText(file);
  };

  const handleApply = (resetToRunway: boolean) => {
    applyDesign(draft, { resetToRunway });
    closeEditor();
  };

  const addPart = (partTemplate: Omit<CustomAircraftPart, 'id'>) => {
    if (draft.customParts.length >= MAX_CUSTOM_PARTS) {
      showStatus(`Максимум ${MAX_CUSTOM_PARTS} деталей`);
      return;
    }
    const id = makeId('part');
    const part: CustomAircraftPart = { id, ...partTemplate };
    mutateDraft((d) => {
      d.customParts.push(part);
    });
    setSelectedPartId(id);
  };

  const updateSelectedPart = (updater: (p: CustomAircraftPart) => void) => {
    if (!selectedPartId) return;
    mutateDraft((d) => {
      const target = d.customParts.find((p) => p.id === selectedPartId);
      if (target) updater(target);
    });
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-md sm:p-5">
      <div className="flex h-full max-h-[860px] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-slate-950/92 text-white shadow-2xl">
        {/* Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 pr-2">
              <Plane className="h-4 w-4 text-amber-400" />
              <span className="text-sm font-bold tracking-wider">АНГАР · РЕДАКТОР ЛІТАКІВ</span>
            </div>

            <select
              value={draft.id}
              onChange={(e) => {
                const found = allDesigns.find((d) => d.id === e.target.value);
                if (found) handleSelectDesign(found);
              }}
              className="max-w-[200px] cursor-pointer rounded-xl border border-white/20 bg-slate-900 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
            >
              <optgroup label="Стандартні">
                {BUILTIN_AIRCRAFT_DESIGNS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
              {customDesigns.length > 0 && (
                <optgroup label="Мої літаки">
                  {customDesigns.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <button
              type="button"
              onClick={handleNew}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-medium hover:bg-white/20"
              title="Створити новий літак"
            >
              <Plus className="h-3.5 w-3.5" />
              Новий
            </button>
            <button
              type="button"
              onClick={handleClone}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-medium hover:bg-white/20"
              title="Копіювати поточний"
            >
              <Copy className="h-3.5 w-3.5" />
              Копіювати
            </button>
            {!isBuiltIn && (
              <button
                type="button"
                onClick={handleDelete}
                className="flex cursor-pointer items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/30"
                title="Видалити літак"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleExport}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/15"
              title="Експортувати JSON"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/15"
              title="Імпортувати JSON"
            >
              <Upload className="h-3.5 w-3.5" />
              Імпорт
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                handleImportFile(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
          </div>

          <div className="flex items-center gap-2">
            {statusMsg && (
              <span className="rounded-full bg-sky-500/20 px-2.5 py-1 text-[10px] font-medium text-sky-200">
                {statusMsg}
              </span>
            )}
            <button
              type="button"
              onClick={() => handleApply(true)}
              className="cursor-pointer rounded-xl border border-amber-300/40 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/35"
            >
              На смугу
            </button>
            <button
              type="button"
              onClick={() => handleApply(false)}
              className="cursor-pointer rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              Летіти
            </button>
            <button
              type="button"
              onClick={closeEditor}
              className="cursor-pointer rounded-xl border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
              title="Закрити (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Split Content */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 lg:flex-row">
          {/* Left: 3D Studio Preview + Metrics */}
          <div className="flex min-h-[280px] flex-1 flex-col gap-2.5 lg:w-[55%]">
            <div className="min-h-0 flex-1">
              <AircraftPreviewCanvas design={draft} />
            </div>

            {/* Estimated flight metrics bar */}
            <div className="grid grid-cols-5 gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-center font-mono text-[10px]">
              <div>
                <div className="text-slate-400">ЗВАЛ.</div>
                <div className="text-xs font-bold text-white">{Math.round(metrics.stallSpeedKts)} kt</div>
              </div>
              <div>
                <div className="text-slate-400">КРЕЙС.</div>
                <div className="text-xs font-bold text-sky-300">{Math.round(metrics.cruiseSpeedKts)} kt</div>
              </div>
              <div>
                <div className="text-slate-400">МАКС.</div>
                <div className="text-xs font-bold text-amber-300">{Math.round(metrics.maxSpeedKts)} kt</div>
              </div>
              <div>
                <div className="text-slate-400">НАВАНТ.</div>
                <div className="text-xs font-bold text-white">{metrics.wingLoadingKgM2.toFixed(0)} kg/m²</div>
              </div>
              <div>
                <div className="text-slate-400">ТЯГА/ВАГА</div>
                <div className="text-xs font-bold text-emerald-300">{metrics.thrustToWeight.toFixed(2)}</div>
              </div>
            </div>
          </div>

          {/* Right: Inspector */}
          <div className="flex min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60 lg:w-[45%]">
            {/* Name + Built-in notice */}
            <div className="border-b border-white/10 p-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draft.name}
                  maxLength={MAX_AIRCRAFT_NAME_LENGTH}
                  onChange={(e) => {
                    const name = e.target.value;
                    mutateDraft((d) => {
                      d.name = name;
                    });
                  }}
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-950/80 px-3 py-1.5 text-sm font-semibold text-white outline-none focus:border-sky-400"
                  placeholder="Назва літака"
                />
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    isBuiltIn
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'bg-emerald-500/20 text-emerald-200'
                  }`}
                >
                  {isBuiltIn ? 'Пресет' : 'Власний'}
                </span>
              </div>
              {isBuiltIn && (
                <p className="mt-1 text-[10px] text-slate-400">
                  При першій зміні пресет автоматично збережеться як власна копія.
                </p>
              )}

              {/* Tabs */}
              <div className="mt-2.5 grid grid-cols-4 gap-1 rounded-xl bg-slate-950/70 p-1 text-[11px] font-semibold">
                {([
                  ['style', 'Стиль'],
                  ['airframe', 'Геометрія'],
                  ['parts', `Деталі (${draft.customParts.length})`],
                  ['flight', 'Фізика'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`cursor-pointer rounded-lg py-1.5 transition ${
                      tab === id
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-3.5">
              {tab === 'style' && (
                <div className="flex flex-col gap-4">
                  {/* Wing layout */}
                  <div>
                    <div className="mb-1.5 text-[10px] font-bold tracking-widest text-sky-200/80">
                      ТИП КРИЛА
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                      {WING_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => mutateDraft((d) => { d.airframe.wingLayout = opt.id; })}
                          className={`cursor-pointer rounded-xl border p-2 text-center transition ${
                            draft.airframe.wingLayout === opt.id
                              ? 'border-sky-400 bg-sky-500/25 text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <div className="text-[11px] font-semibold">{opt.label}</div>
                          <div className="text-[9px] text-slate-400">{opt.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Tail layout */}
                  <div>
                    <div className="mb-1.5 text-[10px] font-bold tracking-widest text-sky-200/80">
                      ХВІСТ
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {TAIL_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => mutateDraft((d) => { d.airframe.tailLayout = opt.id; })}
                          className={`cursor-pointer rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                            draft.airframe.tailLayout === opt.id
                              ? 'border-sky-400 bg-sky-500/25 text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Engine type */}
                  <div>
                    <div className="mb-1.5 text-[10px] font-bold tracking-widest text-sky-200/80">
                      ДВИГУН
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ENGINE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => mutateDraft((d) => { d.airframe.engineType = opt.id; })}
                          className={`cursor-pointer rounded-xl border p-2 text-left transition ${
                            draft.airframe.engineType === opt.id
                              ? 'border-amber-400 bg-amber-500/20 text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <div className="text-[11px] font-semibold">{opt.label}</div>
                          <div className="text-[9px] text-slate-400">{opt.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Colors */}
                  <div>
                    <div className="mb-1.5 text-[10px] font-bold tracking-widest text-sky-200/80">
                      КОЛЬОРИ ЛІВРЕЇ
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        ['body', 'Корпус'],
                        ['accent', 'Акцент / Ліврея'],
                        ['secondary', 'Смуги / Хвіст'],
                        ['glass', 'Скло кабіни'],
                      ] as const).map(([key, label]) => (
                        <label
                          key={key}
                          className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-[11px]"
                        >
                          <span className="text-slate-200">{label}</span>
                          <input
                            type="color"
                            value={draft.colors[key]}
                            onChange={(e) => {
                              const hex = e.target.value;
                              mutateDraft((d) => {
                                d.colors[key] = hex;
                              });
                            }}
                            className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
                          />
                        </label>
                      ))}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-[10px] text-slate-400">Швидкий акцент:</span>
                      {AIRCRAFT_LIVERY_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => mutateDraft((d) => { d.colors.accent = hex; })}
                          className={`h-5 w-5 cursor-pointer rounded-full border-2 transition ${
                            draft.colors.accent.toLowerCase() === hex
                              ? 'scale-110 border-white'
                              : 'border-transparent hover:scale-105'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'airframe' && (
                <div className="flex flex-col gap-3">
                  <div className="text-[10px] font-bold tracking-widest text-sky-200/80">
                    ФЮЗЕЛЯЖ
                  </div>
                  <SliderRow
                    label="Довжина фюзеляжу"
                    value={draft.airframe.fuselageLength}
                    min={4.5}
                    max={14}
                    step={0.1}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.fuselageLength = v; })}
                  />
                  <SliderRow
                    label="Ширина фюзеляжу"
                    value={draft.airframe.fuselageWidth}
                    min={0.7}
                    max={2.4}
                    step={0.05}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.fuselageWidth = v; })}
                  />
                  <SliderRow
                    label="Висота фюзеляжу"
                    value={draft.airframe.fuselageHeight}
                    min={0.7}
                    max={2.2}
                    step={0.05}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.fuselageHeight = v; })}
                  />

                  <div className="mt-2 text-[10px] font-bold tracking-widest text-sky-200/80">
                    КРИЛА
                  </div>
                  <SliderRow
                    label="Розмах крил"
                    value={draft.airframe.wingspan}
                    min={6}
                    max={22}
                    step={0.2}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.wingspan = v; })}
                  />
                  <SliderRow
                    label="Хорда крила (ширина)"
                    value={draft.airframe.wingChord}
                    min={1}
                    max={3.8}
                    step={0.05}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.wingChord = v; })}
                  />
                  <SliderRow
                    label="Стрілоподібність"
                    value={draft.airframe.wingSweepDeg}
                    min={-10}
                    max={45}
                    step={1}
                    unit="°"
                    onChange={(v) => mutateDraft((d) => { d.airframe.wingSweepDeg = v; })}
                  />
                  <SliderRow
                    label="Кут V-подібності"
                    value={draft.airframe.wingDihedralDeg}
                    min={-8}
                    max={12}
                    step={0.5}
                    unit="°"
                    onChange={(v) => mutateDraft((d) => { d.airframe.wingDihedralDeg = v; })}
                  />

                  <div className="mt-2 text-[10px] font-bold tracking-widest text-sky-200/80">
                    ХВІСТ ТА ШАСІ
                  </div>
                  <SliderRow
                    label="Розмах хвоста"
                    value={draft.airframe.tailSpan}
                    min={2}
                    max={7}
                    step={0.1}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.tailSpan = v; })}
                  />
                  <SliderRow
                    label="Висота кіля"
                    value={draft.airframe.tailHeight}
                    min={0.8}
                    max={3.2}
                    step={0.05}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.tailHeight = v; })}
                  />
                  <SliderRow
                    label="Висота шасі"
                    value={draft.airframe.gearHeight}
                    min={0.6}
                    max={2.0}
                    step={0.05}
                    unit=" м"
                    onChange={(v) => mutateDraft((d) => { d.airframe.gearHeight = v; })}
                  />
                </div>
              )}

              {tab === 'parts' && (
                <div className="flex flex-col gap-3">
                  <div>
                    <div className="mb-1.5 text-[10px] font-bold tracking-widest text-sky-200/80">
                      ДОДАТИ ПРИМІТИВ ({draft.customParts.length}/{MAX_CUSTOM_PARTS})
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {SHAPE_OPTIONS.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() =>
                            addPart({
                              name: s.label,
                              shape: s.id,
                              position: { x: 0, y: 0.9, z: 0 },
                              rotationDeg: { x: 0, y: 0, z: 0 },
                              scale: { x: 0.6, y: 0.6, z: 1.0 },
                              colorSlot: 'accent',
                              mirrorX: false,
                            })
                          }
                          className="cursor-pointer rounded-lg border border-white/15 bg-white/5 py-1.5 text-[11px] font-medium hover:bg-sky-500/25"
                        >
                          + {s.label}
                        </button>
                      ))}
                    </div>

                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          addPart({
                            name: 'Бак',
                            shape: 'cylinder',
                            position: { x: 2.6, y: -0.25, z: -0.1 },
                            rotationDeg: { x: 90, y: 0, z: 0 },
                            scale: { x: 0.42, y: 2.2, z: 0.42 },
                            colorSlot: 'accent',
                            mirrorX: true,
                          })
                        }
                        className="cursor-pointer rounded-lg border border-amber-300/25 bg-amber-500/10 py-1 text-[10px] text-amber-100 hover:bg-amber-500/25"
                      >
                        + Паливний бак
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          addPart({
                            name: 'Поплавок',
                            shape: 'box',
                            position: { x: 1.45, y: -1.35, z: -0.2 },
                            rotationDeg: { x: 0, y: 0, z: 0 },
                            scale: { x: 0.55, y: 0.45, z: 4.8 },
                            colorSlot: 'body',
                            mirrorX: true,
                          })
                        }
                        className="cursor-pointer rounded-lg border border-sky-300/25 bg-sky-500/10 py-1 text-[10px] text-sky-100 hover:bg-sky-500/25"
                      >
                        + Поплавок
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          addPart({
                            name: 'Радар',
                            shape: 'cylinder',
                            position: { x: 0, y: 1.45, z: 0.6 },
                            rotationDeg: { x: 0, y: 0, z: 0 },
                            scale: { x: 2.4, y: 0.22, z: 2.4 },
                            colorSlot: 'secondary',
                            mirrorX: false,
                          })
                        }
                        className="cursor-pointer rounded-lg border border-emerald-300/25 bg-emerald-500/10 py-1 text-[10px] text-emerald-100 hover:bg-emerald-500/25"
                      >
                        + Радар
                      </button>
                    </div>
                  </div>

                  {/* Parts list */}
                  {draft.customParts.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/15 p-4 text-center text-[11px] text-slate-400">
                      Немає власних деталей. Додай баки, поплавки, антени або будь-які 3D-примітиви!
                    </div>
                  ) : (
                    <div className="flex max-h-36 flex-col gap-1 overflow-y-auto pr-0.5">
                      {draft.customParts.map((part) => (
                        <div
                          key={part.id}
                          onClick={() => setSelectedPartId(part.id)}
                          className={`flex cursor-pointer items-center justify-between rounded-xl border px-2.5 py-1.5 text-[11px] transition ${
                            part.id === selectedPartId
                              ? 'border-sky-400 bg-sky-500/20 text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <span className="truncate font-medium">
                            {part.name} {part.mirrorX ? '(×2)' : ''}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                addPart({
                                  ...cloneAircraftDesign({ ...draft, customParts: [part] }).customParts[0],
                                  name: `${part.name}*`.slice(0, 24),
                                  position: {
                                    x: part.position.x,
                                    y: Math.min(14, part.position.y + 0.3),
                                    z: part.position.z,
                                  },
                                });
                              }}
                              className="cursor-pointer rounded p-1 text-slate-300 hover:bg-white/15"
                              title="Дублювати"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                mutateDraft((d) => {
                                  d.customParts = d.customParts.filter((p) => p.id !== part.id);
                                });
                                if (selectedPartId === part.id) setSelectedPartId(null);
                              }}
                              className="cursor-pointer rounded p-1 text-rose-300 hover:bg-rose-500/25"
                              title="Видалити"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Selected part inspector */}
                  {selectedPart && (
                    <div className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={selectedPart.name}
                          maxLength={24}
                          onChange={(e) => updateSelectedPart((p) => { p.name = e.target.value; })}
                          className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs outline-none focus:border-sky-400"
                        />
                        <select
                          value={selectedPart.shape}
                          onChange={(e) =>
                            updateSelectedPart((p) => {
                              p.shape = e.target.value as PartShape;
                            })
                          }
                          className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs outline-none"
                        >
                          {SHAPE_OPTIONS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={selectedPart.colorSlot}
                            onChange={(e) =>
                              updateSelectedPart((p) => {
                                p.colorSlot = e.target.value as PartColorSlot;
                                if (p.colorSlot === 'custom' && !p.customColor) {
                                  p.customColor = '#f59e0b';
                                }
                              })
                            }
                            className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-[11px]"
                          >
                            {COLOR_SLOT_OPTIONS.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          {selectedPart.colorSlot === 'custom' && (
                            <input
                              type="color"
                              value={selectedPart.customColor ?? '#f59e0b'}
                              onChange={(e) =>
                                updateSelectedPart((p) => {
                                  p.customColor = e.target.value;
                                })
                              }
                              className="h-6 w-8 cursor-pointer bg-transparent"
                            />
                          )}
                        </div>
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-200">
                          <input
                            type="checkbox"
                            checked={selectedPart.mirrorX}
                            onChange={(e) =>
                              updateSelectedPart((p) => {
                                p.mirrorX = e.target.checked;
                              })
                            }
                            className="accent-sky-400"
                          />
                          Симетрія X (×2)
                        </label>
                      </div>

                      <div className="text-[10px] font-semibold tracking-wider text-slate-400">
                        ПОЗИЦІЯ (м)
                      </div>
                      <SliderRow label="X (вліво/вправо)" value={selectedPart.position.x} min={-12} max={12} step={0.1} onChange={(v) => updateSelectedPart((p) => { p.position.x = v; })} />
                      <SliderRow label="Y (вгору/вниз)" value={selectedPart.position.y} min={-5} max={5} step={0.1} onChange={(v) => updateSelectedPart((p) => { p.position.y = v; })} />
                      <SliderRow label="Z (ніс-/хвіст+)" value={selectedPart.position.z} min={-10} max={10} step={0.1} onChange={(v) => updateSelectedPart((p) => { p.position.z = v; })} />

                      <div className="text-[10px] font-semibold tracking-wider text-slate-400">
                        РОЗМІР (м)
                      </div>
                      <SliderRow label="Ширина X" value={selectedPart.scale.x} min={0.1} max={8} step={0.05} onChange={(v) => updateSelectedPart((p) => { p.scale.x = v; })} />
                      <SliderRow label="Висота Y" value={selectedPart.scale.y} min={0.1} max={8} step={0.05} onChange={(v) => updateSelectedPart((p) => { p.scale.y = v; })} />
                      <SliderRow label="Довжина Z" value={selectedPart.scale.z} min={0.1} max={10} step={0.05} onChange={(v) => updateSelectedPart((p) => { p.scale.z = v; })} />

                      <div className="text-[10px] font-semibold tracking-wider text-slate-400">
                        ПОВОРОТ (°)
                      </div>
                      <SliderRow label="Поворот X" value={selectedPart.rotationDeg.x} min={-180} max={180} step={5} unit="°" onChange={(v) => updateSelectedPart((p) => { p.rotationDeg.x = v; })} />
                      <SliderRow label="Поворот Y" value={selectedPart.rotationDeg.y} min={-180} max={180} step={5} unit="°" onChange={(v) => updateSelectedPart((p) => { p.rotationDeg.y = v; })} />
                      <SliderRow label="Поворот Z" value={selectedPart.rotationDeg.z} min={-180} max={180} step={5} unit="°" onChange={(v) => updateSelectedPart((p) => { p.rotationDeg.z = v; })} />
                    </div>
                  )}
                </div>
              )}

              {tab === 'flight' && (
                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      mutateDraft((d) => {
                        d.flight = computeAutoBalancedFlight(d.airframe);
                      });
                      showStatus('Параметри збалансовано під геометрію');
                    }}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-300/40 bg-amber-500/20 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/35"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Авто-баланс під розміри крил і двигун
                  </button>

                  <SliderRow
                    label="Маса"
                    value={draft.flight.mass}
                    min={450}
                    max={6000}
                    step={50}
                    unit=" кг"
                    onChange={(v) => mutateDraft((d) => { d.flight.mass = v; })}
                  />
                  <SliderRow
                    label="Макс. тяга"
                    value={draft.flight.maxThrust}
                    min={2500}
                    max={45000}
                    step={200}
                    unit=" Н"
                    onChange={(v) => mutateDraft((d) => { d.flight.maxThrust = v; })}
                  />
                  <SliderRow
                    label={`Макс. швидкість (${Math.round(draft.flight.maxSpeedMs * 3.6)} км/год)`}
                    value={draft.flight.maxSpeedMs}
                    min={65}
                    max={260}
                    step={5}
                    unit=" м/с"
                    onChange={(v) => mutateDraft((d) => { d.flight.maxSpeedMs = v; })}
                  />
                  <SliderRow
                    label="Підйомна сила (CL0)"
                    value={draft.flight.cl0}
                    min={0.15}
                    max={0.65}
                    step={0.01}
                    onChange={(v) => mutateDraft((d) => { d.flight.cl0 = v; })}
                  />
                  <SliderRow
                    label="Аеродинамічний опір (CD0)"
                    value={draft.flight.cd0}
                    min={0.014}
                    max={0.065}
                    step={0.001}
                    onChange={(v) => mutateDraft((d) => { d.flight.cd0 = v; })}
                  />
                  <SliderRow
                    label="Кут звалювання"
                    value={draft.flight.stallAngleDeg}
                    min={11}
                    max={24}
                    step={1}
                    unit="°"
                    onChange={(v) => mutateDraft((d) => { d.flight.stallAngleDeg = v; })}
                  />

                  <div className="mt-2 text-[10px] font-bold tracking-widest text-sky-200/80">
                    КЕРОВАНІСТЬ (РУЛІ)
                  </div>
                  <SliderRow
                    label="Тангаж (Pitch)"
                    value={draft.flight.pitchAuthority}
                    min={800}
                    max={14000}
                    step={100}
                    onChange={(v) => mutateDraft((d) => { d.flight.pitchAuthority = v; })}
                  />
                  <SliderRow
                    label="Крен (Roll)"
                    value={draft.flight.rollAuthority}
                    min={800}
                    max={14000}
                    step={100}
                    onChange={(v) => mutateDraft((d) => { d.flight.rollAuthority = v; })}
                  />
                  <SliderRow
                    label="Рыскання (Yaw)"
                    value={draft.flight.yawAuthority}
                    min={800}
                    max={14000}
                    step={100}
                    onChange={(v) => mutateDraft((d) => { d.flight.yawAuthority = v; })}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
