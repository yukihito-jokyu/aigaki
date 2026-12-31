import { deletion } from "../../files/library.ts";
import type { Color, Contents, Element, Page, Value, Variable } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import type { Engine } from "../../render/paragraph.ts";
import { originalOf, pick } from "../../render/scene.ts";
import type { Queued, QueuedRevision, Sent } from "../../sync/editing.ts";
import { numbered } from "../tools/frames.ts";
import { type Chosen, modeIn, type Piece } from "../tools/selection.ts";
import { NEW_FILL, NEW_STROKE } from "../tools/shapes.ts";
import { sizeAt } from "../tools/texts.ts";
import { byName, type Places, placesLabel, placesWhere } from "./components.ts";
import type { Option } from "./choosing.ts";
import { changeAll } from "./sections.ts";
import { common, type ElementChange, MIXED, type Mixed, MODES } from "./values.ts";

export type Listed<T> = Variable<T> & { id: string; value: T };
export type Variables = { colors: Listed<Color>[]; numbers: Listed<number>[] };

const listed = <T>(table: Contents["colors"] | Contents["numbers"], mode: string) =>
  Object.entries((table ?? {}) as { [id: string]: Variable<T> })
    .map(([id, variable]) => ({ ...variable, id, value: pick<T>({ variable: id }, { [id]: variable }, mode) }))
    .sort(byName);

export function variablesOf(document: Contents, page?: Page, at?: Piece): Variables {
  const mode = modeIn(document, page, at ? [...at.within, at.node.id] : []);
  return { colors: listed<Color>(document.colors, mode), numbers: listed<number>(document.numbers, mode) };
}

export const pressedIn = ({ colors, numbers }: Variables, pressed: string | undefined, selected: string[]) =>
  selected.length === 0 ? [...colors, ...numbers].find(({ id }) => id === pressed) : undefined;

export function newVariable({ colors, numbers }: Contents, id: string, kind: keyof Variables) {
  const nameIn = (base: string, table: Contents["colors"] | Contents["numbers"]) => numbered(base, Object.values(table ?? {}).map((variable) => variable!.name));
  return kind === "colors" ? { id, name: nameIn("色", colors), color: NEW_FILL.direct } : { id, name: nameIn("数値", numbers), number: 16 };
}

export type Length = "cornerRadius" | "fontSize" | "gap" | "rowGap" | "padTop" | "padRight" | "padBottom" | "padLeft";
export type Bindable = "fill" | "strokeColor" | Length;

function valuesOf({ frame, rectangle, ellipse, polygon, path, combined, line, text }: Element) {
  const shape = rectangle ?? ellipse ?? polygon ?? path ?? combined;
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

const isUsedIn = (element: Element, id: string): boolean =>
  Object.values(valuesOf(element)).some((value) => value?.variable === id) || (!!element.combined && [element.combined.back, element.combined.front].some((source) => isUsedIn(source, id)));

export const usesOf = (document: Contents, id: string): Places => placesWhere(document, (element) => isUsedIn(element, id));

type Scope = { mode: string; follows?: string };

function scopesIn(document: Contents): Map<string, Scope> {
  const originals = new Set(Object.values(document.components ?? {}).flatMap((variants) => variants!.map(({ root }) => root)));
  const scopes = new Map<string, Scope>();
  const visit = (ids: string[] | null, around: Scope) => {
    for (const id of ids ?? []) {
      const { frame, children } = document.elements![id]!;
      const own = frame?.mode;
      const scope = own ? { mode: own } : originals.has(id) ? { mode: around.mode, follows: id } : around;
      scopes.set(id, scope);
      visit(children, scope);
    }
  };
  for (const { children, mode } of document.pages ?? []) visit(children, { mode: mode || document.mode });
  return scopes;
}

export type Asking = {
  id: string;
  title: string;
  text: string;
  action: string;
  rows: [label: string, value: Color | number | string][];
  places: Places;
  modes: { [user: string]: string };
};

export function askingOf(document: Contents, id: string): Asking | undefined {
  const variable: Variable<Color | number> | undefined = document.colors?.[id] ?? document.numbers?.[id];
  if (!variable) return undefined;
  const { title, text, action } = deletion("変数", variable.name);
  const places = usesOf(document, id);
  const users = places.flatMap(({ ids }) => ids);
  const scopes = scopesIn(document);
  const modes = Object.fromEntries(
    users.map((user) => {
      const { mode, follows } = scopes.get(user)!;
      return [user, follows ? document.mode : mode];
    }),
  );
  const following = new Set(users.map((user) => scopes.get(user)!.follows));
  const differs = JSON.stringify(variable.light) !== JSON.stringify(variable.dark);
  const changed = placesWhere(document, ({ instance }, part) => differs && scopes.get(part)!.mode !== document.mode && following.has(instance ? originalOf(document, instance) : part));
  const parts = changed.flatMap(({ ids }) => ids).length;
  const base = MODES.find(({ mode }) => mode === document.mode)!.name;
  const looks = parts === 0 ? "見た目は変わりません。" : `共通部品は${base}の値になり、部品${parts}か所の見た目が変わります。`;
  return {
    id,
    title,
    text: users.length === 0 ? text : `使っている${users.length}か所を、次の値に置き換えます。${looks}置き換えた所は、ライトとダークを切り替えても変わらなくなります。${text}`,
    action,
    rows: [
      ...MODES.flatMap(({ mode, name }): Asking["rows"] => {
        const count = users.filter((user) => modes[user] === mode).length;
        return count === 0 ? [] : [[`${name}の値にする${count}か所`, variable[mode]]];
      }),
      ...changed.map(({ page, ids }): Asking["rows"][number] => [`「${page.name}」で見た目が変わる部品`, placesLabel(ids.length)]),
    ],
    places,
    modes,
  };
}

export const shownIn = ({ id, title, text, rows }: Asking) => JSON.stringify([id, title, text, rows]);

type Uses = { [user: string]: { mode: string; size?: ReturnType<typeof sizeAt> } };

export const deletingVariable =
  (id: string, seen: Asking | undefined, ask: (now: Asking | undefined) => void, remove: (revision: QueuedRevision, uses: Uses) => Promise<number>) =>
  async ({ document, revision }: Queued<{ document: LaidOut }>, _rects: unknown, engine?: Engine): Promise<number> => {
    const now = askingOf(document, id);
    if (!now || !seen || shownIn(now) !== shownIn(seen)) return ask(now), revision;
    const uses = Object.entries(now.modes).map(([user, mode]) => [user, { mode, size: engine && sizeAt(engine, document, user, id, mode) }]);
    return remove(revision, Object.fromEntries(uses));
  };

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
