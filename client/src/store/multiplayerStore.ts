import { create } from 'zustand';
import { AIRCRAFT_LIVERY_COLORS } from '@sky/shared';
import type { MultiplayerStatus, RadioMessage, RemotePlayerInfo } from '@sky/shared';

const NICKNAME_KEY = 'sky_nickname';
const COLOR_KEY = 'sky_color';
const MAX_CHAT_HISTORY = 50;

function getInitialNickname(): string {
  try {
    const saved = localStorage.getItem(NICKNAME_KEY);
    if (saved && saved.trim().length > 0) return saved.trim();
  } catch {
    // ignore storage errors
  }
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `Pilot-${suffix}`;
}

function getInitialColor(): string {
  try {
    const saved = localStorage.getItem(COLOR_KEY);
    if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) return saved.toLowerCase();
  } catch {
    // ignore storage errors
  }
  return AIRCRAFT_LIVERY_COLORS[Math.floor(Math.random() * AIRCRAFT_LIVERY_COLORS.length)];
}

export interface MultiplayerActions {
  reconnect: () => void;
  sendChat: (text: string) => void;
  joinFriend: (sessionId: string) => void;
  updateProfile: (nickname: string, color: string) => void;
}

interface MultiplayerStoreState {
  status: MultiplayerStatus;
  sessionId: string | null;
  nickname: string;
  liveryColor: string;
  players: Record<string, RemotePlayerInfo>;
  messages: RadioMessage[];
  rosterOpen: boolean;
  chatOpen: boolean;
  toast: string | null;
  actions: MultiplayerActions;
  setStatus: (status: MultiplayerStatus) => void;
  setSessionId: (sessionId: string | null) => void;
  setProfile: (nickname: string, liveryColor: string) => void;
  upsertPlayer: (player: RemotePlayerInfo) => void;
  removePlayer: (sessionId: string) => void;
  clearPlayers: () => void;
  addMessage: (message: RadioMessage) => void;
  clearMessages: () => void;
  setRosterOpen: (open: boolean) => void;
  toggleRosterOpen: () => void;
  setChatOpen: (open: boolean) => void;
  setToast: (toast: string | null) => void;
  registerActions: (actions: MultiplayerActions) => void;
}

const noop = () => {};

export const useMultiplayerStore = create<MultiplayerStoreState>((set) => ({
  status: 'disconnected',
  sessionId: null,
  nickname: getInitialNickname(),
  liveryColor: getInitialColor(),
  players: {},
  messages: [],
  rosterOpen: false,
  chatOpen: false,
  toast: null,
  actions: {
    reconnect: noop,
    sendChat: noop,
    joinFriend: noop,
    updateProfile: noop,
  },
  setStatus: (status) => set({ status }),
  setSessionId: (sessionId) => set({ sessionId }),
  setProfile: (nickname, liveryColor) => {
    try {
      localStorage.setItem(NICKNAME_KEY, nickname);
      localStorage.setItem(COLOR_KEY, liveryColor);
    } catch {
      // ignore storage errors
    }
    set({ nickname, liveryColor });
  },
  upsertPlayer: (player) =>
    set((s) => ({
      players: {
        ...s.players,
        [player.sessionId]: player,
      },
    })),
  removePlayer: (sessionId) =>
    set((s) => {
      if (!(sessionId in s.players)) return s;
      const next = { ...s.players };
      delete next[sessionId];
      return { players: next };
    }),
  clearPlayers: () => set({ players: {} }),
  addMessage: (message) =>
    set((s) => {
      if (s.messages.some((m) => m.id === message.id)) return s;
      const next = [...s.messages, message];
      if (next.length > MAX_CHAT_HISTORY) next.splice(0, next.length - MAX_CHAT_HISTORY);
      return { messages: next };
    }),
  clearMessages: () => set({ messages: [] }),
  setRosterOpen: (rosterOpen) => set({ rosterOpen }),
  toggleRosterOpen: () => set((s) => ({ rosterOpen: !s.rosterOpen })),
  setChatOpen: (chatOpen) => set({ chatOpen }),
  setToast: (toast) => set({ toast }),
  registerActions: (actions) => set({ actions }),
}));
