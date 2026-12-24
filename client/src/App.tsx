import { FlightCanvas } from './ui/FlightCanvas';
import { HudOverlay } from './ui/HudOverlay';

export function App() {
  return (
    <main className="relative h-screen w-screen overflow-hidden bg-sky-900">
      <FlightCanvas />
      <HudOverlay />
    </main>
  );
}
