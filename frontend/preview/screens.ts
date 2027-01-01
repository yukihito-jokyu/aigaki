import { fit, type Size } from "../editor/canvas/view.ts";
import { within } from "../editor/panels/components.ts";
import { framesOf } from "../editor/tools/frames.ts";
import { isAt, modeIn, movedBy, overlap } from "../editor/tools/selection.ts";
import type { Contents, Page } from "../render/document.ts";
import type { LaidOut } from "../render/layout.ts";
import { type ImageNode, type Node, type Point, type Rect, resolve } from "../render/scene.ts";
import type { Design } from "./design.ts";

export type Screen = Node & { type: "frame" };
export type Direction = "vertical" | "horizontal";
export type Old = { base: Size; whole: Size };
export type Spot = { zoom: number; place: Rect };
export type Scrolled = { [frame: string]: number };
export type Scroller = { id: string; room: number };

export const firstOf = (document: Contents): string | undefined => (document.pages ?? []).flatMap((page) => framesOf(document, page))[0]?.id;

export function startOf(document: Contents, page: Page, selected: string | undefined): string | undefined {
  const frames = framesOf(document, page);
  const around = selected === undefined ? undefined : frames.find(({ id }) => within(document, [id]).includes(selected));
  return (around ?? frames[0])?.id;
}

export function screenOf(document: LaidOut, id: string): Screen {
  const elements = document.elements!;
  const above = (id: string): string[] => {
    const holder = Object.keys(elements).find((one) => elements[one]!.children?.includes(id));
    return holder === undefined ? [] : [...above(holder), holder];
  };
  const path = above(id);
  const page = document.pages!.find(({ children }) => children?.includes(path[0] ?? id));
  const shown = { ...document, elements: { ...elements, [id]: { ...elements[id]!, hidden: false } } };
  return resolve(shown, { id: "", name: "", mode: modeIn(document, page, path), children: [id] })[0] as Screen;
}

const NOTHING = { width: 1, height: 1 };

export function placed(screens: Rect[], room: Size, old: Old = { base: NOTHING, whole: NOTHING }) {
  const centered = (sizes: Size[]): Rect => {
    const [width, height] = [Math.max(...sizes.map(({ width }) => width)), Math.max(...sizes.map(({ height }) => height))];
    return { x: Math.floor((room.width - width) / 2), y: Math.floor((room.height - height) / 2), width, height };
  };
  const most = fit(screens[0], room).zoom;
  const places = screens.map((screen) => {
    const zoom = Math.min(most, fit(screen, room).zoom);
    return { zoom, place: centered([{ width: Math.max(1, Math.round(screen.width * zoom)), height: Math.max(1, Math.round(screen.height * zoom)) }]) };
  });
  const sizes = places.map(({ place }) => place);
  return {
    places: places.map((one, layer) => ({ ...one, behind: layer > 0 ? sizes.slice(0, layer) : undefined })),
    base: centered([sizes[0]!, old.base]),
    whole: centered([...sizes, old.whole]),
    leaving: centered([old.whole]),
  };
}

export const outlineOf = (rects: Rect[]): string => rects.map(({ x, y, width, height }) => `M${x} ${y}h${width}v${height}h${-width}z`).join("");

export const pointIn = (screen: Rect, { zoom, place }: Spot, at: Point): Point => ({ x: screen.x + (at.x - place.x) / zoom, y: screen.y + (at.y - place.y) / zoom });

const picturesIn = (node: Node): ImageNode[] => (node.type === "image" ? [node] : node.type === "frame" ? node.children.flatMap(picturesIn) : []);

export const scrollOf = (document: Contents, id: string) => document.elements![id]?.frame?.scroll;

function roomIn(document: Contents, frame: Screen): number {
  const scroll = scrollOf(document, frame.id);
  if (!scroll) return 0;
  const [start, length, after] = scroll === "horizontal" ? (["x", "width", "right"] as const) : (["y", "height", "bottom"] as const);
  const end = Math.max(...frame.children.map((child) => child[start] + child[length])) + (frame.spacing?.[after] ?? 0);
  return Math.max(0, end - frame[start] - frame[length]);
}

function shifted(node: Node, by: { dx: number; dy: number }): Node {
  const moved = movedBy(node, by);
  return moved.type === "frame" ? { ...moved, children: moved.children.map((child) => shifted(child, by)) } : moved;
}

export function scrolledTo<Shown extends Node>(document: Contents, node: Shown, scrolled: Scrolled = {}): Shown {
  if (node.type !== "frame") return node;
  const at = Math.min(scrolled[node.id] ?? 0, roomIn(document, node));
  const by = scrollOf(document, node.id) === "horizontal" ? { dx: -at, dy: 0 } : { dx: 0, dy: -at };
  return { ...node, children: node.children.map((child) => shifted(scrolledTo(document, child, scrolled), by)) };
}

type Seen = { node: Node; clip?: Rect };

const seenIn = (node: Node, clip?: Rect): Seen[] => [
  { node, clip },
  ...(node.type === "frame" ? node.children.flatMap((child) => seenIn(child, clip ? overlap(node, clip) : node)) : []),
];

const under = (screen: Screen, at: Point, zoom: number): Node[] => seenIn(screen).flatMap((seen) => (isAt(seen, at, zoom) ? [seen.node] : []));

function frontmostAt(document: Contents, screen: Screen, at: Point, zoom: number, wanted: (id: string) => boolean): string | undefined {
  const pointed = new Set(under(screen, at, zoom).map(({ id }) => id));
  const isPointed = (id: string) => within(document, [id]).some((inner) => pointed.has(inner));
  return within(document, [screen.id])
    .filter((id) => wanted(id) && isPointed(id))
    .at(-1);
}

export const clickAt = (document: Contents, screen: Screen, at: Point, zoom: number) => frontmostAt(document, screen, at, zoom, (id) => !!document.elements![id]!.click);

export const hoverAt = ({ hovers }: Design, document: Contents, screen: Screen, at: Point, zoom: number) => frontmostAt(document, screen, at, zoom, (id) => hovers.has(id));

export const comingIn = ({ document, allHovered }: Design, id: string): ImageNode[] => picturesIn(screenOf(allHovered, id)).filter((picture) => !document.elements![picture.id]);

export function scrollersAt(document: Contents, screen: Screen, scrolled: Scrolled | undefined, at: Point, direction: Direction): Scroller[] {
  const pointed = new Set(under(scrolledTo(document, screen, scrolled), at, Infinity).map(({ id }) => id));
  return seenIn(screen)
    .flatMap(({ node }) => (node.type === "frame" && pointed.has(node.id) && scrollOf(document, node.id) === direction ? [{ id: node.id, room: roomIn(document, node) }] : []))
    .reverse();
}
