export function mountScene(canvas: HTMLCanvasElement, o: { theme: string; font: string; get: () => unknown; at?: number; still?: boolean }): { redraw: () => void; stop: () => void };
