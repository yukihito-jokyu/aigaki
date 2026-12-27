import type { PointerEvent } from "react";

type Handle = (event: PointerEvent<HTMLElement>) => void;
type Drag = { start: Handle; move: Handle; finish: Handle; cancel: () => void; hover?: Handle };

const ALONE = [1, 4, 2];

export function dragHandlers({ start, move, finish, cancel, hover }: Drag) {
  const drop: Handle = ({ currentTarget, pointerId }) => {
    currentTarget.releasePointerCapture(pointerId);
    cancel();
  };
  const press: Handle = (event) => (event.currentTarget.hasPointerCapture(event.pointerId) ? drop(event) : start(event));
  const follow: Handle = (event) => {
    // WebKit は、離した通知が抜けると、次に押した通知を pointerdown ではなく pointermove で送る。
    if (event.buttons === ALONE[event.button]) return press(event);
    if (event.buttons & 1) return move(event);
    drop(event);
    hover?.(event);
  };
  return { onPointerDown: press, onPointerMove: follow, onPointerUp: finish, onPointerCancel: cancel };
}
