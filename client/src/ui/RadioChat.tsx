import { useEffect, useRef, useState } from 'react';
import { MAX_CHAT_LENGTH } from '@sky/shared';
import { useMultiplayerStore } from '../store/multiplayerStore';

export function RadioChat() {
  const status = useMultiplayerStore((s) => s.status);
  const messages = useMultiplayerStore((s) => s.messages);
  const chatOpen = useMultiplayerStore((s) => s.chatOpen);
  const setChatOpen = useMultiplayerStore((s) => s.setChatOpen);
  const sendChat = useMultiplayerStore((s) => s.actions.sendChat);

  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [chatOpen]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (trimmed) {
      sendChat(trimmed);
      setDraft('');
    }
    setChatOpen(false);
    inputRef.current?.blur();
  };

  const recent = messages.slice(-5);
  const isActive = chatOpen || focused;

  if (!isActive && recent.length === 0) return null;

  return (
    <div className="mb-3 flex w-72 flex-col gap-1 text-[11px] sm:w-80">
      {recent.length > 0 && (
        <div
          ref={listRef}
          className="pointer-events-none flex max-h-24 flex-col gap-0.5 overflow-hidden leading-snug"
        >
          {recent.map((m) => (
            <div key={m.id} className="hud-text-shadow break-words font-mono text-[11px]">
              {m.channel === 'system' ? (
                <span className="text-sky-200/85">{m.text}</span>
              ) : (
                <>
                  <span
                    className="mr-1.5 font-semibold"
                    style={{ color: m.senderColor }}
                  >
                    {m.senderName}
                  </span>
                  <span className="text-white/95">{m.text}</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {isActive && (
        <form
          onSubmit={handleSubmit}
          className="pointer-events-auto flex items-center gap-2 border-b border-sky-300/75 bg-slate-950/70 px-2.5 py-1.5"
        >
          <span className="shrink-0 font-mono text-[10px] font-semibold tracking-wider text-sky-300">
            RADIO &gt;
          </span>
          <input
            ref={inputRef}
            type="text"
            value={draft}
            maxLength={MAX_CHAT_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => {
              setFocused(true);
              setChatOpen(true);
            }}
            onBlur={() => {
              setFocused(false);
              setChatOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setDraft('');
                setChatOpen(false);
                inputRef.current?.blur();
              }
            }}
            disabled={status !== 'connected'}
            placeholder={status === 'connected' ? 'Transmit message...' : 'Radio offline'}
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-white placeholder-slate-400 outline-none disabled:opacity-50"
          />
          <span className="shrink-0 font-mono text-[9px] text-white/45">
            ENTER · ESC
          </span>
        </form>
      )}
    </div>
  );
}
