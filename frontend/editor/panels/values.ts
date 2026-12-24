import type { Color } from "../../render/document.ts";

export const readName = (text: string): string | undefined => (text.trim() ? text : undefined);

export function readLength(text: string): number | undefined {
  const plain = text.normalize("NFKC").trim();
  const length = Number(plain);
  return /^\d+(\.\d+)?$/.test(plain) && Number.isFinite(length) ? length : undefined;
}

export const hexOf = ({ r, g, b }: Color) => `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`;

export function withHex(hex: string, now?: Color): Color {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return { r, g, b, a: now?.a ?? 255 };
}

export function whenSettled(wait: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: (() => void) | undefined;
  const now = () => {
    clearTimeout(timer);
    const run = waiting;
    waiting = undefined;
    run?.();
  };
  return {
    now,
    later(run: () => void) {
      clearTimeout(timer);
      waiting = run;
      timer = setTimeout(now, wait);
    },
  };
}
