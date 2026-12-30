import type { Color, Contents, Element, Page, Value, Variable } from "../../render/document.ts";
import { pick } from "../../render/scene.ts";
import { onLatest, type QueuedRevision, type Send, type Sent } from "../../sync/editing.ts";
import { numbered } from "../tools/frames.ts";
import type { Chosen, Piece } from "../tools/selection.ts";
import { NEW_FILL, NEW_STROKE } from "../tools/shapes.ts";
import { byName, inUse, type Places, placesWhere } from "./components.ts";
import type { Option } from "./choosing.ts";
import { changeAll } from "./sections.ts";
import { common, type ElementChange, MIXED, type Mixed, MODES } from "./values.ts";

export type Listed<T> = Variable<T> & { id: string; value: T };
export type Variables = { colors: Listed<Color>[]; numbers: Listed<number>[] };

const listed = <T>(table: Contents["colors"] | Contents["numbers"], mode: string) =>
  Object.entries((table ?? {}) as { [id: string]: Variable<T> })
    .map(([id, variable]) => ({ ...variable, id, value: pick<T>({ variable: id }, { [id]: variable }, mode) }))
    .sort(byName);

export function variablesOf({ colors, numbers, elements, mode: base }: Contents, page?: Page, at?: Piece): Variables {
  const around = at ? [...at.within, at.node.id] : [];
  const mode = around.reduce((above, id) => elements![id]!.frame?.mode || above, page?.mode || base);
  return { colors: listed<Color>(colors, mode), numbers: listed<number>(numbers, mode) };
}

export const pressedIn = ({ colors, numbers }: Variables, pressed: string | undefined, selected: string[]) =>
  selected.length === 0 ? [...colors, ...numbers].find(({ id }) => id === pressed) : undefined;

export function newVariable({ colors, numbers }: Contents, id: string, kind: keyof Variables) {
  const nameIn = (base: string, table: Contents["colors"] | Contents["numbers"]) => numbered(base, Object.values(table ?? {}).map((variable) => variable!.name));
  return kind === "colors" ? { id, name: nameIn("色", colors), color: NEW_FILL.direct } : { id, name: nameIn("数値", numbers), number: 16 };
}

export type Length = "cornerRadius" | "fontSize" | "gap" | "rowGap" | "padTop" | "padRight" | "padBottom" | "padLeft";
export type Bindable = "fill" | "strokeColor" | Length;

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
    padTop: layout?.padding.top,
    padRight: layout?.padding.right,
    padBottom: layout?.padding.bottom,
    padLeft: layout?.padding.left,
  } satisfies { [item: string]: Value<unknown> | null | undefined };
}

export const usesOf = (document: Contents, id: string): Places => placesWhere(document, (element) => Object.values(valuesOf(element)).some((value) => value?.variable === id));

export class InUse extends Error {
  readonly refusal: ReturnType<typeof inUse>;
  constructor(refusal: ReturnType<typeof inUse>) {
    super(refusal.title);
    this.refusal = refusal;
  }
}

export const deletingUnused = (load: () => Promise<{ document: Contents; revision: number }>, id: string, remove: (revision: QueuedRevision) => Promise<number>): Send =>
  onLatest(load, async ({ document, revision }) => {
    const variable = document.colors?.[id] ?? document.numbers?.[id];
    if (!variable) return revision;
    const places = usesOf(document, id);
    if (places.length > 0) throw new InUse(inUse([variable.name], "変数から外して", places));
    return remove(revision);
  });

export function deletedByKey(command: string | undefined, variable: { id: string } | undefined, held: boolean, remove: (id: string) => void): boolean {
  if (command !== "delete" || !variable) return false;
  if (!held) remove(variable.id);
  return true;
}

type Bound = { bound: string | Mixed | undefined; onAssign: (variable: string) => void; onFree: () => void };
export type Binding<T> = Bound & { variables: Listed<T>[] };

export const boundOf = (chosen: Chosen[], items: Bindable[]) =>
  common(chosen.map(valuesOf).flatMap((values) => items.map((item) => values[item]?.variable ?? undefined)));

export const appliedTo = ({ fill, stroke, radius, letters, spacing }: Chosen) => ({
  fill,
  strokeColor: stroke?.color,
  cornerRadius: radius,
  fontSize: letters?.fontSize,
  gap: spacing?.gap,
  rowGap: spacing?.rowGap,
  padTop: spacing?.top,
  padRight: spacing?.right,
  padBottom: spacing?.bottom,
  padLeft: spacing?.left,
});

export function nameable(chosen: Chosen[], item: "fill" | "strokeColor"): Color | undefined {
  const colors = chosen.map((element) => appliedTo(element)[item]);
  return boundOf(chosen, [item]) === undefined && common(colors.map((color) => JSON.stringify(color))) !== MIXED ? colors[0] : undefined;
}

export const assignAll = (chosen: Chosen[], items: Bindable[], variable: string) =>
  changeAll(chosen, () => ({ ...(items.includes("strokeColor") && { addStroke: NEW_STROKE }), ...Object.fromEntries(items.map((item) => [item, { variable }])) }));

export const freeAll = (chosen: Chosen[], items: Bindable[]) =>
  changeAll(chosen, (element): ElementChange => {
    const now = appliedTo(element);
    return Object.fromEntries(items.flatMap((item) => (now[item] === undefined ? [] : [[item, { direct: now[item] }]])));
  });

const FREE = "";

function optionsOf(numbers: Listed<number>[], item: Length, bound: string | Mixed | undefined): Option[] {
  const isUsable = (value: number) => (item === "fontSize" ? value > 0 : value >= 0);
  const rows = numbers.map(({ id, name, value, ...variable }) => {
    const refused = MODES.find(({ mode }) => !isUsable(variable[mode]));
    return refused ? { value: id, name, note: `${refused.name}の${variable[refused.mode]}は使えません`, disabled: true } : { value: id, name, note: `${value}` };
  });
  return bound === undefined ? rows : [{ value: FREE, name: "変数から外す（今の値を残す）" }, ...rows];
}

type Changes = { [id: string]: ElementChange };
export type ChangeLatest = (changesOf: (now: Chosen[]) => Changes) => Sent;
type Sending = { onChange: (changes: Changes) => Sent; onLatest: ChangeLatest };

export const bindingOf = (chosen: Chosen[], items: Bindable[], { onChange, onLatest }: Sending): Bound => ({
  bound: boundOf(chosen, items),
  onAssign: (variable) => void onChange(assignAll(chosen, items, variable)).catch(() => {}),
  onFree: () => void onLatest((now) => freeAll(now, items)).catch(() => {}),
});

export function numberBindingOf(chosen: Chosen[], items: Length[], numbers: Listed<number>[], sending: Sending): NumberBinding | undefined {
  if (numbers.length === 0) return undefined;
  const having = chosen.filter((element) => items.every((item) => appliedTo(element)[item] !== undefined));
  const { bound, onAssign, onFree } = bindingOf(having, items, sending);
  return { options: optionsOf(numbers, items[0]!, bound), bound, onChoose: (value) => (value === FREE ? onFree() : onAssign(value)) };
}

export type NumberBinding = { options: Option[]; bound: string | Mixed | undefined; onChoose: (value: string) => void };
export type BindNumber = (...items: Length[]) => NumberBinding | undefined;
