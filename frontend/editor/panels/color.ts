import { hexOf, withHex } from "./values.ts";

export type Hsv = { h: number; s: number; v: number };

export function hsvOf(hex: string): Hsv {
  const { r, g, b } = withHex(hex);
  const most = Math.max(r, g, b);
  const range = most - Math.min(r, g, b);
  const sector = most === r ? (g - b) / range + 6 : most === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { h: range && (sector % 6) * 60, s: range && range / most, v: most / 255 };
}

export function hexFrom({ h, s, v }: Hsv): string {
  const part = (offset: number) => {
    const sector = (offset + h / 60) % 6;
    return Math.round(255 * v * (1 - s * Math.max(0, Math.min(sector, 4 - sector, 1))));
  };
  return hexOf({ r: part(5), g: part(3), b: part(1), a: 255 });
}

export function recall(last: Hsv, hex: string): Hsv {
  if (hexFrom(last) === hex) return last;
  const { h, s, v } = hsvOf(hex);
  return { h: s ? h : last.h, s: v ? s : last.s, v };
}

export const shownHex = (draft: string | undefined, saved: string | undefined): string | undefined => readHex(draft ?? "") ?? saved;

export function readHex(text: string): string | undefined {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text.normalize("NFKC").trim().toLowerCase())?.[1];
  return digits && `#${digits.length === 3 ? digits.replace(/./g, "$&$&") : digits}`;
}
