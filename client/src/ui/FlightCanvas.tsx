import { useEffect, useRef } from 'react';
import { GameEngine } from '../engine/GameEngine';

export function FlightCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const engine = new GameEngine(el);
    void engine.init();

    return () => {
      engine.dispose();
    };
  }, []);

  return <div ref={containerRef} className="fixed inset-0 h-screen w-screen overflow-hidden" />;
}
