export function lookAt<T>(sets: readonly T[], look: number): T | undefined {
  if (sets.length === 0) return undefined;
  return sets[Math.min(Math.max(look, 0), sets.length - 1)];
}

export interface CanvasVisibility {
  frameHidden: boolean;
  plainHidden: boolean;
}

export function canvasVisibility(framePainted: boolean): CanvasVisibility {
  return { frameHidden: !framePainted, plainHidden: framePainted };
}
