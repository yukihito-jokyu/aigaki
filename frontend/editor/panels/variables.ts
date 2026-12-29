import type { Color, Contents, Element, Value, Variable } from "../../render/document.ts";
import { pick } from "../../render/scene.ts";
import { numbered } from "../tools/frames.ts";
import type { Chosen } from "../tools/selection.ts";
import { NEW_FILL, NEW_STROKE } from "../tools/shapes.ts";
import { byName, type Places, placesWhere } from "./components.ts";
import { changeAll } from "./sections.ts";
import { common, type ElementChange, MIXED, type Mixed } from "./values.ts";

export type Listed<T> = Variable<T> & { id: string; value: T };
export type Variables = { colors: Listed<Color>[]; numbers: Listed<number>[] };

const listed = <T>(table: Contents["colors"] | Contents["numbers"], mode: string) =>
  Object.entries((table ?? {}) as { [id: string]: Variable<T> })
    .map(([id, variable]) => ({ ...variable, id, value: pick<T>({ variable: id }, { [id]: variable }, mode) }))
    .sort(byName);

export const variablesOf = ({ colors, numbers, mode }: Contents): Variables => ({ colors: listed<Color>(colors, mode), numbers: listed<number>(numbers, mode) });

export const pressedIn = ({ colors, numbers }: Variables, pressed: string | undefined, selected: string[]) =>
  selected.length === 0 ? [...colors, ...numbers].find(({ id }) => id === pressed) : undefined;

export function newVariable({ colors, numbers }: Contents, id: string, kind: keyof Variables) {
  const nameIn = (base: string, table: Contents["colors"] | Contents["numbers"]) => numbered(base, Object.values(table ?? {}).map((variable) => variable!.name));
  return kind === "colors" ? { id, name: nameIn("色", colors), color: NEW_FILL.direct } : { id, name: nameIn("数値", numbers), number: 16 };
}

export type Bindable = "fill" | "strokeColor";

function valuesOf({ frame, rectangle, ellipse, polygon, path, line, text }: Element) {
  const shape = rectangle ?? ellipse ?? polygon ?? path;
  const layout = frame?.layout;
  return {
    fill: (frame ?? shape)?.fill ?? text?.color,
    strokeColor: (shape ?? line)?.stroke?.color,
    cornerRadius: rectangle?.cornerRadius,
    fontSize: text?.fontSize,
    lineHeight: text?.lineHeight,
    gap: layout?.gap,
    rowGap: layout?.rowGap,
    ...layout?.padding,
  } satisfies { [item: string]: Value<unknown> | null | undefined };
}

export const usesOf = (document: Contents, id: string): Places => placesWhere(document, (element) => Object.values(valuesOf(element)).some((value) => value?.variable === id));

export type Binding<T> = { variables: Listed<T>[]; bound: string | Mixed | undefined; onAssign: (variable: string) => void; onFree: () => void };

export const boundOf = (chosen: Chosen[], item: Bindable) => common(chosen.map((element) => valuesOf(element)[item]?.variable ?? undefined));

export const appliedTo = ({ fill, stroke }: Chosen): { [item in Bindable]?: Color } => ({ fill, strokeColor: stroke?.color });

export function nameable(chosen: Chosen[], item: Bindable): Color | undefined {
  const colors = chosen.map((element) => appliedTo(element)[item]);
  return boundOf(chosen, item) === undefined && common(colors.map((color) => JSON.stringify(color))) !== MIXED ? colors[0] : undefined;
}

export const assignAll = (chosen: Chosen[], item: Bindable, variable: string) =>
  changeAll(chosen, () => ({ ...(item === "strokeColor" && { addStroke: NEW_STROKE }), [item]: { variable } }));

export const freeAll = (chosen: Chosen[], item: Bindable) =>
  changeAll(chosen, (element): ElementChange => {
    const now = appliedTo(element)[item];
    return now === undefined ? {} : { [item]: { direct: now } };
  });
