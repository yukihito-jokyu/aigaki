import type { MouseEvent, PointerEvent } from "react";

type Handle = (event: PointerEvent<HTMLElement>) => void;
type Drag = { start: Handle; move: Handle; finish: Handle; cancel: () => void; hover?: Handle };

// 描き直すたびに dragHandlers が呼ばれるので、外に置く。押しているカーソルは 1 つなので、全部のドラッグで 1 つにする。
let held: PointerEvent<HTMLElement> | undefined;

export function dragHandlers({ start, move, finish, cancel, hover }: Drag) {
  const release: Handle = (event) => {
    if (!held) return;
    held = undefined;
    finish(event);
  };
  const end: Handle = ({ currentTarget, pointerId }) => {
    if (held) release(held);
    currentTarget.releasePointerCapture(pointerId);
    // ドラッグを別の要素で終えていても、この要素に残った状態を捨てる。
    cancel();
  };
  const press: Handle = (event) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) return end(event);
    held = event.button === 0 ? { ...event } : undefined;
    start(event);
  };
  const follow: Handle = (event) => {
    // WebKit は、離した通知が抜けると、次に押した通知を pointermove の (0, 1) で送る。ほかのボタンを離した次の動きも、(0, 1) で送る。
    if (event.button === 0 && event.buttons === 1 && !(held && held.button > 0)) return press(event);
    if (event.buttons & 1) {
      if (held) held = { ...event };
      return move(event);
    }
    // 離した後に届いた、引く動きのことがある。離したかは onMouseMove で決める。
    if (held && event.button < 0) return;
    if (event.button === 0) release(event);
    end(event);
    hover?.(event);
  };
  return {
    onPointerDown: press,
    onPointerMove: follow,
    // WebKit は、離す直前の引く動きを、離した後の buttons 0 で送ることがある。引く動きと、ボタンのない動きは、mousemove の which（1 と 0）でしか見分けられない。pointerdown を preventDefault すると、mousemove が届かなくなる。
    onMouseMove: ({ nativeEvent: { which, buttons } }: MouseEvent) => {
      if (held && which === 0 && !(buttons & 1)) end(held);
    },
    onPointerUp: release,
    onPointerCancel: () => {
      held = undefined;
      cancel();
    },
  };
}
