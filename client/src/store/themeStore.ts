import { create } from 'zustand';
import {
  BUILTIN_VISUAL_THEMES,
  DEFAULT_VISUAL_THEME,
  cloneVisualTheme,
  getVisualThemeById,
  parseVisualThemeJson,
  sanitizeVisualTheme,
  serializeVisualTheme,
  type VisualTheme,
} from '@sky/shared';

const PRESET_ID_KEY = 'sky_visual_theme_preset_v1';
const CUSTOM_THEME_KEY = 'sky_visual_theme_custom_v1';

function computeIsDirty(theme: VisualTheme, presetId: string): boolean {
  const preset = getVisualThemeById(presetId);
  return serializeVisualTheme(theme, false) !== serializeVisualTheme(preset, false);
}

function loadInitialThemeState(): {
  activeTheme: VisualTheme;
  selectedPresetId: string;
  isDirty: boolean;
} {
  let selectedPresetId = DEFAULT_VISUAL_THEME.id;
  try {
    const savedPreset = localStorage.getItem(PRESET_ID_KEY);
    if (savedPreset && BUILTIN_VISUAL_THEMES.some((t) => t.id === savedPreset)) {
      selectedPresetId = savedPreset;
    }
    const savedCustom = localStorage.getItem(CUSTOM_THEME_KEY);
    if (savedCustom) {
      const parsed = parseVisualThemeJson(savedCustom);
      if (parsed) {
        return {
          activeTheme: parsed,
          selectedPresetId,
          isDirty: computeIsDirty(parsed, selectedPresetId),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const activeTheme = cloneVisualTheme(getVisualThemeById(selectedPresetId));
  return {
    activeTheme,
    selectedPresetId,
    isDirty: false,
  };
}

function savePresetId(presetId: string): void {
  try {
    localStorage.setItem(PRESET_ID_KEY, presetId);
  } catch {
    // ignore storage errors
  }
}

function saveCustomTheme(theme: VisualTheme): void {
  try {
    localStorage.setItem(CUSTOM_THEME_KEY, serializeVisualTheme(theme, false));
  } catch {
    // ignore storage errors
  }
}

function clearCustomTheme(): void {
  try {
    localStorage.removeItem(CUSTOM_THEME_KEY);
  } catch {
    // ignore storage errors
  }
}

export type ApplyVisualThemeCallback = (theme: VisualTheme) => void;

interface ThemeStoreState {
  presets: VisualTheme[];
  selectedPresetId: string;
  activeTheme: VisualTheme;
  isDirty: boolean;
  panelOpen: boolean;
  applyCallback: ApplyVisualThemeCallback;
  setPanelOpen: (open: boolean) => void;
  togglePanelOpen: () => void;
  selectPreset: (presetId: string) => void;
  updateTheme: (mutator: (draft: VisualTheme) => void) => void;
  resetToPreset: () => void;
  importThemeJson: (rawJson: string) => { ok: boolean; error?: string };
  registerApplyCallback: (cb: ApplyVisualThemeCallback) => void;
}

const noop: ApplyVisualThemeCallback = () => {};
const initial = loadInitialThemeState();

export const useThemeStore = create<ThemeStoreState>((set, get) => ({
  presets: BUILTIN_VISUAL_THEMES,
  selectedPresetId: initial.selectedPresetId,
  activeTheme: initial.activeTheme,
  isDirty: initial.isDirty,
  panelOpen: false,
  applyCallback: noop,

  setPanelOpen: (panelOpen) => set({ panelOpen }),
  togglePanelOpen: () => set((s) => ({ panelOpen: !s.panelOpen })),

  selectPreset: (presetId) => {
    const preset = getVisualThemeById(presetId);
    const next = cloneVisualTheme(preset);
    savePresetId(preset.id);
    clearCustomTheme();
    set({
      selectedPresetId: preset.id,
      activeTheme: next,
      isDirty: false,
    });
    get().applyCallback(next);
  },

  updateTheme: (mutator) => {
    const draft = cloneVisualTheme(get().activeTheme);
    mutator(draft);
    delete draft.builtIn;
    const clean = sanitizeVisualTheme(draft, get().activeTheme);
    const isDirty = computeIsDirty(clean, get().selectedPresetId);
    if (isDirty) {
      saveCustomTheme(clean);
    } else {
      clearCustomTheme();
    }
    set({ activeTheme: clean, isDirty });
    get().applyCallback(clean);
  },

  resetToPreset: () => {
    const preset = getVisualThemeById(get().selectedPresetId);
    const next = cloneVisualTheme(preset);
    clearCustomTheme();
    set({ activeTheme: next, isDirty: false });
    get().applyCallback(next);
  },

  importThemeJson: (rawJson) => {
    const parsed = parseVisualThemeJson(rawJson);
    if (!parsed) {
      return { ok: false, error: 'Invalid VisualTheme JSON or size exceeds limit.' };
    }
    const matchingPreset = BUILTIN_VISUAL_THEMES.find((t) => t.id === parsed.id);
    const selectedPresetId = matchingPreset ? matchingPreset.id : get().selectedPresetId;
    const isDirty = computeIsDirty(parsed, selectedPresetId);
    savePresetId(selectedPresetId);
    if (isDirty) {
      saveCustomTheme(parsed);
    } else {
      clearCustomTheme();
    }
    set({
      selectedPresetId,
      activeTheme: parsed,
      isDirty,
    });
    get().applyCallback(parsed);
    return { ok: true };
  },

  registerApplyCallback: (applyCallback) => set({ applyCallback }),
}));
