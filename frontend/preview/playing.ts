import type { Click } from "../render/document.ts";
import type { LaidOut } from "../render/layout.ts";
import { type Direction, type Scrolled, type Scroller, scrollOf } from "./screens.ts";

type Move = { effect: string; seconds: number };
type Wheel = { last: number; screen?: string; held: { [direction in Direction]?: string } };

export type Playing = { document: LaidOut; start: string; screen: string; scrolled: Scrolled; wheel: Wheel; drawn?: string; move?: Move; pressed?: string };

const WHEEL_PAUSE = 200;

const SLOWEST_PICTURE = 1000;

export const begun = (document: LaidOut, start: string): Playing => ({ document, start, screen: start, scrolled: {}, wheel: { last: -Infinity, held: {} } });

export const restarted = ({ document, start, drawn, wheel }: Playing): Playing => ({ ...begun(document, start), drawn, wheel: { last: wheel.last, held: {} } });

export function reloaded(playing: Playing, document: LaidOut, first: string): Playing {
  const start = [playing.start, first].find((id) => document.elements![id]?.frame)!;
  const screen = document.elements![playing.screen]?.frame ? playing.screen : start;
  const scrolled = Object.fromEntries(Object.entries(playing.scrolled).filter(([id]) => scrollOf(document, id) === scrollOf(playing.document, id)));
  return { ...playing, document, start, screen, scrolled, move: undefined };
}

export const drew = (playing: Playing, screen: string): Playing => (playing.drawn === screen ? playing : { ...playing, drawn: screen });

export const isWaiting = ({ drawn, screen, move }: Playing): boolean => !drawn || (!!move && drawn !== screen);

export function whenSlow(act: () => void): () => void {
  const timer = setTimeout(act, SLOWEST_PICTURE);
  return () => clearTimeout(timer);
}

export const arrived = (playing: Playing, move: Move): Playing => (playing.move === move ? { ...playing, move: undefined } : playing);

function moved(playing: Playing, { frame, overlay, effect, seconds }: Click): Playing {
  if (!frame || overlay) return playing;
  return { ...playing, screen: frame, move: { effect, seconds: effect === "instant" ? 0 : seconds } };
}

export const pressed = (playing: Playing, id: string | undefined): Playing => ({ ...playing, pressed: playing.move || !playing.drawn ? undefined : id });

export const released = (playing: Playing, id: string | undefined): Playing =>
  id !== undefined && id === playing.pressed ? moved(playing, playing.document.elements![id]!.click!) : playing;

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
  const paused = timeStamp - playing.wheel.last > WHEEL_PAUSE;
  const { screen, held } = paused ? { screen: playing.move ? undefined : playing.screen, held: {} } : playing.wheel;
  const wheel: Wheel = { last: timeStamp, screen, held };
  if (playing.move || screen !== playing.screen) return { ...playing, wheel };
  const direction = Math.abs(deltaX) > Math.abs(deltaY) ? "horizontal" : "vertical";
  const by = (direction === "horizontal" ? deltaX : deltaY) / zoom;
  const frames = framesAt(direction);
  const to = ({ id, room }: Scroller) => Math.min(room, Math.max(0, Math.min(room, playing.scrolled[id] ?? 0) + by));
  const from = ({ id, room }: Scroller) => Math.min(room, playing.scrolled[id] ?? 0);
  const chosen = held[direction] ?? frames.find((frame) => to(frame) !== from(frame))?.id;
  const frame = frames.find(({ id }) => id === chosen);
  return { ...playing, wheel: { ...wheel, held: { ...held, [direction]: chosen } }, scrolled: frame ? { ...playing.scrolled, [frame.id]: to(frame) } : playing.scrolled };
}

export const motionOf = ({ effect, seconds }: Move): { old: Keyframe[]; next: Keyframe[]; timing: KeyframeAnimationOptions } => ({
  ...(effect === "slide"
    ? { old: [{ transform: "none" }, { transform: "translateX(-100%)" }], next: [{ transform: "translateX(100%)" }, { transform: "none" }] }
    : { old: [{ opacity: 1 }, { opacity: 0 }], next: [{ opacity: 0 }, { opacity: 1 }] }),
  timing: { duration: seconds * 1000, easing: "ease-in-out", fill: "both" },
});
