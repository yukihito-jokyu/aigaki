import type { Color, Contents, Element, Value, Variable } from "../../render/document.ts";
import { pick } from "../../render/scene.ts";
import { numbered } from "../tools/frames.ts";
import { NEW_FILL } from "../tools/shapes.ts";
import { byName, type Places, placesWhere } from "./components.ts";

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

function valuesOf({ frame, rectangle, ellipse, polygon, path, line, text }: Element): (Value<unknown> | null | undefined)[] {
  const shape = rectangle ?? ellipse ?? polygon ?? path;
  const layout = frame?.layout;
  return [
    (frame ?? shape)?.fill,
    (shape ?? line)?.stroke?.color,
    rectangle?.cornerRadius,
    text?.color,
    text?.fontSize,
    text?.lineHeight,
    layout?.gap,
    layout?.rowGap,
    ...Object.values(layout?.padding ?? {}),
  ];
}

export const usesOf = (document: Contents, id: string): Places => placesWhere(document, (element) => valuesOf(element).some((value) => value?.variable === id));
