import type { Rect } from "../../render/scene.ts";

export type View = { x: number; y: number; zoom: number };
export type Size = { width: number; height: number };

const MIN_ZOOM = 0.01;
const MAX_ZOOM = 64;
const MARGIN = 48;

export const pan = (view: View, dx: number, dy: number): View => ({
  ...view,
  x: view.x + dx / view.zoom,
  y: view.y + dy / view.zoom,
});

export function zoomTo(view: View, zoom: number, at: { x: number; y: number }): View {
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  return {
    x: view.x + at.x / view.zoom - at.x / next,
    y: view.y + at.y / view.zoom - at.y / next,
    zoom: next,
  };
}

export const toDocument = (view: View, at: { x: number; y: number }) => ({
  x: view.x + at.x / view.zoom,
  y: view.y + at.y / view.zoom,
});

export function fit(content: Rect | undefined, size: Size): View {
  const { x, y, width, height } = content ?? { x: 0, y: 0, width: 0, height: 0 };
  const zoom = Math.min(
    1,
    Math.max(1, size.width - MARGIN * 2) / width,
    Math.max(1, size.height - MARGIN * 2) / height,
  );
  return {
    x: x + width / 2 - size.width / zoom / 2,
    y: y + height / 2 - size.height / zoom / 2,
    zoom,
  };
}
