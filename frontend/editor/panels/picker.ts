export type Spot = { x: number; y: number };

type Box = { left: number; top: number; width: number; height: number };

const GAP = 8;

const ARROWS: { [key: string]: Spot } = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

const within = (value: number) => Math.min(Math.max(value, 0), 1);

export const isArrow = (key: string) => key in ARROWS;

export const spotAt = (x: number, y: number, box: Box): Spot => ({
  x: within((x - box.left) / box.width),
  y: within((y - box.top) / box.height),
});

export const nudged = (at: Spot, key: string, step: number): Spot => ({
  x: within(at.x + ARROWS[key]!.x * step),
  y: within(at.y + ARROWS[key]!.y * step),
});

export function pressing() {
  let pressed: string | undefined;
  return {
    start(by: string) {
      pressed = by;
    },
    pick(choose: (onSent: () => void) => void) {
      if (pressed)
        choose(() => {
          pressed = undefined;
        });
    },
    release(by: string, confirm: () => void) {
      if (pressed === by) confirm();
    },
  };
}

export function roomBeside({ top, height }: Box, screen: { height: number }) {
  return Math.min(Math.max(top, screen.height - top - height), screen.height) - 2 * GAP;
}

export function placeBeside(field: Box, picker: { width: number; height: number }, screen: { width: number; height: number }) {
  const inScreen = (at: number, size: number, limit: number) => Math.max(GAP, Math.min(at, limit - size - GAP));
  const below = field.top + field.height + GAP;
  const fits = below + picker.height + GAP <= screen.height;
  return {
    left: inScreen(field.left, picker.width, screen.width),
    top: inScreen(fits ? below : field.top - GAP - picker.height, picker.height, screen.height),
  };
}
