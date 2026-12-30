import type { Rect } from "../../render/scene.ts";
import type { Zoom } from "./zooming.ts";

export type View = { x: number; y: number; zoom: number };
export type Size = { width: number; height: number };
export type Point = { x: number; y: number };

const MIN_ZOOM = 0.01;
const MAX_ZOOM = 64;
const STEPS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48].flatMap((step) => [step, 1 / step]);
const MARGIN = 48;
const EDGE = 40;
const ABOVE_ZOOM = 96;
const WHEEL_REACH = 30;

export const pan = (view: View, dx: number, dy: number): View => ({
  ...view,
  x: view.x + dx / view.zoom,
  y: view.y + dy / view.zoom,
});

export function zoomTo(view: View, zoom: number, at: Point): View {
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

export const nextZoom = (zoom: number, direction: Zoom): number =>
  direction === "zoomIn"
    ? Math.min(...STEPS.filter((step) => step > zoom))
    : Math.max(...STEPS.filter((step) => step < zoom));

export const wheelZoom = (deltaY: number): number => Math.exp(Math.min(WHEEL_REACH, Math.max(-WHEEL_REACH, -deltaY)) / 100);

export const center = ({ width, height }: Size): Point => ({ x: width / 2, y: height / 2 });

export function bring({ x, y, width, height }: Rect, view: View, size: Size): View {
  const room = { width: size.width / view.zoom, height: size.height / view.zoom };
  const gapsIn = (room: number, length: number, after: number) => {
    const part = Math.min(1 / view.zoom, Math.max(0, room - length) / (EDGE + after));
    return [EDGE * part, after * part] as const;
  };
  const [left, right] = gapsIn(room.width, width, EDGE);
  const [above, below] = gapsIn(room.height, height, ABOVE_ZOOM);
  const isSeen = x >= view.x && y >= view.y && x + width <= view.x + room.width && y + height + below <= view.y + room.height;
  if (isSeen) return view;
  const near = (from: number, room: number, start: number, end: number) => Math.min(start, Math.max(from, end - room));
  return { ...view, x: near(view.x, room.width, x - left, x + width + right), y: near(view.y, room.height, y - above, y + height + below) };
}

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
