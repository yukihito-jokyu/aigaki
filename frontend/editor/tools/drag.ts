import type { PointerEvent } from "react";

type Handle = (event: PointerEvent<HTMLElement>) => void;
type Drag = { start: Handle; move: Handle; finish: Handle; cancel: () => void; hover?: Handle };

const LATE = 100;

let held: PointerEvent<HTMLElement> | undefined;
let idleFrom: number | undefined;

export function dragHandlers({ start, move, finish, cancel, hover }: Drag) {
  const release: Handle = (event) => {
    if (!held) return;
    held = undefined;
    finish(event);
  };
  const end: Handle = ({ currentTarget, pointerId }) => {
    if (held) release(held);
    currentTarget.releasePointerCapture(pointerId);
    cancel();
  };
  const press: Handle = (event) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) return end(event);
    held = event.button === 0 ? { ...event } : undefined;
    idleFrom = undefined;
    start(event);
  };
  const follow: Handle = (event) => {
    // WebKit は、離した通知が抜けると、次に押した通知を pointermove の (0, 1) で送る。ほかのボタンを離した次の動きも、(0, 1) で送る。
    if (event.button === 0 && event.buttons === 1 && !(held && held.button > 0)) return press(event);
    if (event.buttons & 1) {
      if (held) held = { ...event };
      idleFrom = undefined;
      return move(event);
    }
    // WebKit は、離す直前の動きを、離した後の buttons 0 で送ることがある。続く pointerup の位置で終えるために、少し待つ。
    if (held && event.button < 0) {
      idleFrom ??= performance.now();
      if (performance.now() - idleFrom < LATE) return;
    }
    end(event);
    hover?.(event);
  };
  return {
    onPointerDown: press,
    onPointerMove: follow,
    onPointerUp: release,
    onPointerCancel: () => {
      held = undefined;
      cancel();
    },
  };
}
