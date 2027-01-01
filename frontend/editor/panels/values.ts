import type { Click, Color, Layout, Stroke, Value } from "../../render/document.ts";
import type { Letters } from "../../render/paragraph.ts";
import type { PathShape } from "../../render/path.ts";
import type { Rect } from "../../render/scene.ts";

export type ElementChange = Partial<Rect & Omit<Letters, "fontSize">> & {
  name?: string;
  fill?: Value<Color>;
  noFill?: boolean;
  addStroke?: Stroke;
  strokeColor?: Value<Color>;
  strokeWidth?: number;
  noStroke?: boolean;
  opacity?: number;
  cornerRadius?: Value<number>;
  fontSize?: Value<number>;
  sides?: number;
  rising?: boolean;
  path?: PathShape;
  mode?: string;
  widthBy?: string;
  heightBy?: string;
  addLayout?: Layout;
  noLayout?: boolean;
  staysFrom?: number;
  direction?: string;
  wrap?: boolean;
  columns?: number;
  gap?: Value<number>;
  rowGap?: Value<number>;
  padTop?: Value<number>;
  padRight?: Value<number>;
  padBottom?: Value<number>;
  padLeft?: Value<number>;
  texts?: { [role: string]: string };
  choice?: string[] | null;
  click?: Click;
  noClick?: boolean;
  hover?: string[] | null;
  noHover?: boolean;
  scroll?: string;
};

export const MODES = [
  { mode: "light", name: "ライト" },
  { mode: "dark", name: "ダーク" },
] as const;

export const MIXED: unique symbol = Symbol("-");

export type Mixed = typeof MIXED;

export const common = <T>(values: T[]): T | Mixed => (values.every((value) => value === values[0]) ? values[0]! : MIXED);

export const hintOf = (value: unknown): string | undefined => (value === MIXED ? "-" : value === undefined ? "自動" : undefined);

export const spokenOf = (label: string, value: unknown): string => (value === MIXED ? `${label}、値がそろっていません` : label);

export const readName = (text: string): string | undefined => (text.trim() ? text : undefined);

export function readPosition(text: string): number | undefined {
  const plain = text.normalize("NFKC").replace("−", "-").trim();
  const position = Number(plain);
  return /^-?\d+(\.\d+)?$/.test(plain) && Number.isFinite(position) ? position : undefined;
}

export function readLength(text: string): number | undefined {
  const length = readPosition(text);
  return length !== undefined && length >= 0 ? length : undefined;
}

export function readOpacity(text: string): number | undefined {
  const opacity = readLength(text.trim().replace(/[%％]$/, ""));
  return opacity !== undefined && opacity <= 100 ? opacity : undefined;
}

export function readSides(text: string): number | undefined {
  const sides = readLength(text);
  return Number.isInteger(sides) && sides! >= 3 && sides! <= 60 ? sides : undefined;
}

export function readColumns(text: string): number | undefined {
  const columns = readLength(text);
  return Number.isSafeInteger(columns) && columns! >= 1 ? columns : undefined;
}

export function readSeconds(text: string): number | undefined {
  const seconds = readLength(text.normalize("NFKC").trim().replace(/(秒|s)$/, ""));
  return seconds !== undefined && seconds <= 10 ? seconds : undefined;
}

export function readSize(text: string): number | undefined {
  const size = readPosition(text);
  return size !== undefined && size > 0 ? size : undefined;
}

export const hexOf = ({ r, g, b }: Color) => `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`;

export function withHex(hex: string, now?: Color): Color {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return { r, g, b, a: now?.a ?? 255 };
}
