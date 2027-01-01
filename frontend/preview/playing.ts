import type { Click } from "../render/document.ts";
import type { LaidOut } from "../render/layout.ts";
import type { Design } from "./design.ts";
import { type Direction, type Scrolled, type Scroller, scrollOf } from "./screens.ts";

export type Motion = { way: "replace" | "open" | "close"; effect: string; seconds: number };
type Held = { [direction in Direction]?: string };
type Phase = { is: "starting" } | { is: "ready"; pressed?: string; hovered?: { id: string; document: LaidOut }; held?: Held } | { is: "waiting" | "moving"; motion: Motion };

export type Playing = { design: Design; start: string; layers: [string, ...string[]]; scrolled: { [screen: string]: Scrolled }; turnedAt: number; phase: Phase };

const WHEEL_PAUSE = 200;

const SLOWEST_PICTURE = 1000;

export const begun = (design: Design, start: string): Playing => ({ design, start, layers: [start], scrolled: {}, turnedAt: -Infinity, phase: { is: "starting" } });

export const frontOf = ({ layers }: Playing): string => layers.at(-1)!;

export const documentNow = ({ design, phase }: Playing): LaidOut => (phase.is === "ready" && phase.hovered?.document) || design.document;

export const motionIn = ({ phase }: Playing): Motion | undefined => ("motion" in phase ? phase.motion : undefined);

const stopped = ({ phase }: Playing): Phase => (phase.is === "starting" ? phase : { is: "ready" });

const landed = (playing: Playing): Playing["layers"] => {
  const [behind, ...above] = playing.layers;
  return motionIn(playing)?.way === "close" ? [behind, ...above.slice(0, -1)] : playing.layers;
};

export const restarted = (playing: Playing): Playing => ({ ...begun(playing.design, playing.start), turnedAt: playing.turnedAt, phase: stopped(playing) });

export function reloaded(playing: Playing, design: Design, first: string): Playing {
  const { document } = design;
  const isLeft = (id: string) => !!document.elements![id]?.frame;
  const start = [playing.start, first].find(isLeft)!;
  const layers = landed(playing);
  const [behind = start, ...above] = layers.slice(0, [...layers.map(isLeft), false].indexOf(false));
  const kept = (scrolled: Scrolled) => Object.fromEntries(Object.entries(scrolled).filter(([id]) => scrollOf(document, id) === scrollOf(playing.design.document, id)));
  const scrolled = Object.fromEntries(Object.entries(playing.scrolled).map(([id, scrolled]) => [id, kept(scrolled)]));
  return { ...playing, design, start, layers: [behind, ...above], scrolled, phase: stopped(playing) };
}

export function waited(playing: Playing): Playing {
  const { phase } = playing;
  if (phase.is === "starting") return { ...playing, phase: { is: "ready" } };
  return phase.is === "waiting" ? { ...playing, phase: { ...phase, is: "moving" } } : playing;
}

export const drew = (playing: Playing, layer: number, screen: string): Playing => (layer === playing.layers.length - 1 && screen === frontOf(playing) ? waited(playing) : playing);

export const isWaiting = ({ phase }: Playing): boolean => phase.is === "starting" || phase.is === "waiting";

export function whenSlow(act: () => void): () => void {
  const timer = setTimeout(act, SLOWEST_PICTURE);
  return () => clearTimeout(timer);
}

export const arrived = (playing: Playing, motion: Motion): Playing => (motionIn(playing) === motion ? { ...playing, layers: landed(playing), phase: { is: "ready" } } : playing);

function moved(playing: Playing, click: Click | null | undefined): Playing {
  if (!click) return playing;
  const { frame, overlay, effect, seconds } = click;
  const { layers } = playing;
  const how = { effect, seconds: effect === "instant" ? 0 : seconds };
  if (!frame) return layers.length === 1 ? playing : { ...playing, phase: { is: "moving", motion: { way: "close", ...how } } };
  if (!overlay) return { ...playing, layers: [frame], phase: { is: "waiting", motion: { way: "replace", ...how } } };
  return layers.includes(frame) ? playing : { ...playing, layers: [...layers, frame], phase: { is: "waiting", motion: { way: "open", ...how } } };
}

export const pressed = (playing: Playing, id: string | undefined): Playing => (playing.phase.is === "ready" ? { ...playing, phase: { ...playing.phase, pressed: id } } : playing);

export const released = (playing: Playing, id: string | undefined): Playing =>
  id !== undefined && playing.phase.is === "ready" && id === playing.phase.pressed ? moved(playing, documentNow(playing).elements![id]?.click) : playing;

export function hovers(playing: Playing, over: string | undefined, plain: () => string | undefined): Playing {
  const { design, phase } = playing;
  if (phase.is !== "ready" || phase.hovered?.id === over) return playing;
  const id = phase.hovered ? plain() : over;
  if (phase.hovered?.id === id) return playing;
  const document = id === undefined ? undefined : design.hovers.get(id)?.();
  return { ...playing, phase: { ...phase, hovered: document && { id: id!, document } } };
}

export function unlessReplaced<T>(work: Promise<T>, done: (value: T) => void, failed: () => void): () => void {
  let replaced = false;
  work
    .then((value) => {
      if (!replaced) done(value);
    })
    .catch(() => {
      if (!replaced) failed();
    });
  return () => {
    replaced = true;
  };
}

type Turn = Pick<WheelEvent, "timeStamp" | "deltaX" | "deltaY">;

export function wheeled(playing: Playing, { timeStamp, deltaX, deltaY }: Turn, zoom: number, framesAt: (direction: Direction) => Scroller[]): Playing {
  const { phase } = playing;
  const now = { ...playing, turnedAt: timeStamp };
  if (phase.is !== "ready") return now;
  const held: Held | undefined = timeStamp - playing.turnedAt > WHEEL_PAUSE ? {} : phase.held;
  if (!held) return now;
  const front = frontOf(playing);
  const scrolled = playing.scrolled[front] ?? {};
  const direction = Math.abs(deltaX) > Math.abs(deltaY) ? "horizontal" : "vertical";
  const by = (direction === "horizontal" ? deltaX : deltaY) / zoom;
  const frames = framesAt(direction);
  const from = ({ id, room }: Scroller) => Math.min(room, scrolled[id] ?? 0);
  const to = (frame: Scroller) => Math.min(frame.room, Math.max(0, from(frame) + by));
  const chosen = held[direction] ?? frames.find((frame) => to(frame) !== from(frame))?.id;
  const frame = frames.find(({ id }) => id === chosen);
  return {
    ...now,
    phase: { ...phase, held: { ...held, [direction]: chosen } },
    scrolled: frame ? { ...playing.scrolled, [front]: { ...scrolled, [frame.id]: to(frame) } } : playing.scrolled,
  };
}

export const motionOf = ({ way, effect, seconds }: Motion): { old: Keyframe[]; next: Keyframe[]; shade: Keyframe[]; timing: KeyframeAnimationOptions } => ({
  ...(effect === "slide"
    ? { old: [{ transform: "none" }, { transform: "translateX(-100%)" }], next: [{ transform: "translateX(100%)" }, { transform: "none" }] }
    : { old: [{ opacity: 1 }, { opacity: 0 }], next: [{ opacity: 0 }, { opacity: 1 }] }),
  shade: [{ opacity: 0 }, { opacity: 1 }],
  timing: { duration: seconds * 1000, easing: "ease-in-out", fill: "both", direction: way === "close" ? "reverse" : "normal" },
});
