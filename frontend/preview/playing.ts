import type { Click } from "../render/document.ts";
import type { LaidOut } from "../render/layout.ts";
import type { Direction, Scrolled, Scroller } from "./screens.ts";

type Move = { effect: string; seconds: number };

export type Playing = { document: LaidOut; start: string; screen: string; scrolled: Scrolled; move?: Move };

const WHEEL_PAUSE = 200;

export const begun = (document: LaidOut, start: string): Playing => ({ document, start, screen: start, scrolled: {} });

export const restarted = ({ document, start }: Playing): Playing => begun(document, start);

export function reloaded({ start, screen, scrolled }: Omit<Playing, "document">, document: LaidOut, first: string): Playing {
  const left = [start, first].find((id) => document.elements![id]?.frame)!;
  return { document, start: left, screen: document.elements![screen]?.frame ? screen : left, scrolled };
}

export const arrived = (playing: Playing, move: Move): Playing => (playing.move === move ? { ...playing, move: undefined } : playing);

function moved(playing: Playing, { frame, overlay, effect, seconds }: Click): Playing {
  if (!frame || overlay) return playing;
  return { ...playing, screen: frame, move: effect === "instant" || seconds === 0 ? undefined : { effect, seconds } };
}

export function pressing() {
  let started: string | undefined;
  let turned = false;
  return {
    down(playing: Playing, id: string | undefined) {
      started = playing.move ? undefined : id;
    },
    up(playing: Playing, id: string | undefined, clicks: number): Playing {
      if (clicks > 1 && turned) return playing;
      const next = id !== undefined && id === started ? moved(playing, playing.document.elements![id]!.click!) : playing;
      turned = next !== playing;
      return next;
    },
  };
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

export function wheeling() {
  let last = -Infinity;
  let screen: string | undefined;
  let held: { [direction in Direction]?: string } = {};
  return (playing: Playing, { timeStamp, deltaX, deltaY }: Turn, zoom: number, framesAt: (direction: Direction) => Scroller[]): Playing => {
    if (timeStamp - last > WHEEL_PAUSE) {
      screen = playing.move ? undefined : playing.screen;
      held = {};
    }
    last = timeStamp;
    if (playing.move || screen !== playing.screen) return playing;
    const direction = Math.abs(deltaX) > Math.abs(deltaY) ? "horizontal" : "vertical";
    const by = (direction === "horizontal" ? deltaX : deltaY) / zoom;
    const frames = framesAt(direction);
    const to = ({ id, room }: Scroller) => Math.min(room, Math.max(0, Math.min(room, playing.scrolled[id] ?? 0) + by));
    const from = ({ id, room }: Scroller) => Math.min(room, playing.scrolled[id] ?? 0);
    held[direction] ??= frames.find((frame) => to(frame) !== from(frame))?.id;
    const frame = frames.find(({ id }) => id === held[direction]);
    return frame ? { ...playing, scrolled: { ...playing.scrolled, [frame.id]: to(frame) } } : playing;
  };
}

export const motionOf = ({ effect, seconds }: Move): { old: Keyframe[]; next: Keyframe[]; timing: KeyframeAnimationOptions } => ({
  ...(effect === "slide"
    ? { old: [{ transform: "none" }, { transform: "translateX(-100%)" }], next: [{ transform: "translateX(100%)" }, { transform: "none" }] }
    : { old: [{ opacity: 1 }, { opacity: 0 }], next: [{ opacity: 0 }, { opacity: 1 }] }),
  timing: { duration: seconds * 1000, easing: "ease-in-out", fill: "both" },
});
