import { useEffect, useRef, useState } from 'react';
import { Radio, Send } from 'lucide-react';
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

  const recent = messages.slice(-6);
  const isActive = focused || chatOpen;

  if (status !== 'connected' && recent.length === 0) return null;

  return (
    <div
      className={`pointer-events-auto mb-2.5 flex w-72 flex-col gap-1.5 rounded-2xl border p-2.5 text-[11px] transition duration-200 sm:w-80 ${
        isActive
          ? 'border-sky-300/45 bg-slate-950/75 shadow-xl backdrop-blur-md'
          : 'border-white/10 bg-slate-950/35 opacity-80 backdrop-blur-sm hover:opacity-100'
      }`}
    >
      <div className="flex items-center justify-between text-[9px] font-bold tracking-widest text-sky-200/80">
        <span className="flex items-center gap-1">
          <Radio className="h-3 w-3" />
          RADIO · GLOBAL
        </span>
        <span className="font-mono text-white/45">ENTER</span>
      </div>

      {recent.length > 0 && (
        <div
          ref={listRef}
          className="flex max-h-28 flex-col gap-1 overflow-y-auto pr-1 leading-snug"
        >
          {recent.map((m) => (
            <div key={m.id} className="break-words">
              {m.channel === 'system' ? (
                <span className="italic text-sky-200/80">{m.text}</span>
              ) : (
                <>
                  <span
                    className="mr-1.5 font-semibold"
                    style={{ color: m.senderColor }}
                  >
                    {m.senderName}:
                  </span>
                  <span className="text-white/95">{m.text}</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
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
              setChatOpen(false);
              inputRef.current?.blur();
            }
          }}
          disabled={status !== 'connected'}
          placeholder={status === 'connected' ? 'Transmit radio message...' : 'Radio offline'}
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900/70 px-2.5 py-1 text-[11px] text-white placeholder-slate-400 outline-none focus:border-sky-400 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={status !== 'connected' || draft.trim().length === 0}
          className="cursor-pointer rounded-lg bg-sky-500/80 p-1.5 text-white transition hover:bg-sky-400 disabled:cursor-default disabled:opacity-35"
          title="Send Radio Message"
        >
          <Send className="h-3 w-3" />
        </button>
      </form>
    </div>
  );
}
