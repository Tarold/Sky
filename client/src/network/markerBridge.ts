export interface ProjectedFriendMarker {
  sessionId: string;
  nickname: string;
  color: string;
  screenX: number;
  screenY: number;
  distanceM: number;
  altDiffM: number;
  onScreen: boolean;
  inAoi: boolean;
  angleRad: number;
  kind?: 'pilot' | 'mothership';
}

type MarkerListener = (markers: ProjectedFriendMarker[]) => void;

const listeners = new Set<MarkerListener>();

export function publishMarkers(markers: ProjectedFriendMarker[]): void {
  for (const listener of listeners) {
    listener(markers);
  }
}

export function subscribeMarkers(listener: MarkerListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
