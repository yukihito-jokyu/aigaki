import type { Rows } from "../../files/Dialogs.tsx";
import type { Contents, Element, Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { originalOf, ownText, partOf, roleOf } from "../../render/scene.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";
import { type Layers, originalAround } from "./layers.ts";

export type Component = { id: string; original: string; name: string; places: number };

const { compare } = new Intl.Collator("ja");

type Row = { id: string; name: string };
export const byName = (a: Row, b: Row) => compare(a.name, b.name) || compare(a.id, b.id);

export function componentsOf({ components, elements }: Contents): Component[] {
  const places = new Map<string, number>();
  for (const element of Object.values(elements ?? {})) {
    const id = element?.instance?.component;
    if (id !== undefined) places.set(id, (places.get(id) ?? 0) + 1);
  }
  return Object.entries(components ?? {})
    .map(([id, variants]) => ({ id, original: variants![0]!.root, name: elements![variants![0]!.root]!.name, places: places.get(id) ?? 0 }))
    .sort(byName);
}

export function editedIn(components: Component[], layers: Layers, selected: string[]): Component | undefined {
  const [edited, ...others] = new Set(selected.map((id) => originalAround(layers, id)?.original));
  return others.length === 0 ? components.find(({ id }) => id === edited) : undefined;
}

export type InstanceText = { id: string; role: string; name: string; text: string; own: boolean; hidden: boolean };

function textsUnder(document: Contents, texts: Parameters<typeof ownText>[0], ids: string[] | null, covered = false): InstanceText[] {
  return (ids ?? []).flatMap((id) => {
    const { name, text, hidden, children } = document.elements![id]!;
    if (!text) return textsUnder(document, texts, children, covered || hidden);
    const own = ownText(texts, id, text);
    return [{ id, role: roleOf(id, text), name, text: own ?? text.text, own: own !== undefined, hidden: covered || hidden }];
  });
}

export function textsOf(document: Contents, id: string): InstanceText[] {
  const instance = document.elements![id]!.instance!;
  return textsUnder(document, instance.texts, document.elements![originalOf(document, instance)]!.children);
}

export function ownSizes(document: LaidOut, instances: string[]) {
  const sizesIn = (id: string) =>
    textsOf(document, id).flatMap(({ id: text, own }) => {
      const part = own && document.parts?.get(partOf(id, text));
      return part ? [[text, { width: part.width, height: part.height }]] : [];
    });
  return Object.fromEntries(instances.map((id) => [id, Object.fromEntries(sizesIn(id))]));
}

const within = (document: Contents, ids: string[] | null): string[] => (ids ?? []).flatMap((id) => [id, ...within(document, document.elements![id]?.children ?? null)]);

export type Places = { page: Page; ids: string[] }[];

export const placesWhere = (document: Contents, wanted: (element: Element, id: string) => boolean): Places =>
  (document.pages ?? [])
    .map((page) => ({ page, ids: within(document, page.children).filter((id) => wanted(document.elements![id]!, id)) }))
    .filter(({ ids }) => ids.length > 0);

const placesIn = (document: Contents, wanted: (id: string, component: string) => boolean): Places =>
  placesWhere(document, ({ instance }, id) => !!instance && wanted(id, instance.component));

const rowsOf = (places: Places): Rows => places.map(({ page, ids }) => [page.name, placesLabel(ids.length)]);

export const inUse = (names: string[], letGo: string, places: Places) => ({
  title: `${names.map((name) => `「${name}」`).join("")}は使用中なので削除できません`,
  reason: `先に、使っている場所を消すか、${letGo}ください。`,
  rows: rowsOf(places),
  places,
});

export function originalInUse(document: Contents, ids: string[]) {
  const gone = new Set(within(document, ids));
  const originalsIn = (component: string) => document.components![component]!.filter(({ root }) => gone.has(root)).map(({ root }) => root);
  const places = placesIn(document, (id, component) => !gone.has(id) && originalsIn(component).length > 0);
  if (places.length === 0) return undefined;
  const originals = new Set(places.flatMap(({ ids }) => ids.flatMap((id) => originalsIn(document.elements![id]!.instance!.component))));
  return inUse([...originals].map((root) => document.elements![root]!.name), "連動を解除して", places);
}

export class LosesTexts extends Error {
  readonly ids: string[];
  readonly rows: Rows;
  constructor(ids: string[], rows: Rows) {
    super("置いた所ごとに変えた文字があります");
    this.ids = ids;
    this.rows = rows;
  }
}

export function losesTexts(document: Contents, ids: string[], seen?: Rows): boolean {
  const gone = new Set(within(document, ids));
  const lostFrom = (id: string) => textsOf(document, id).flatMap(({ id, own, text }) => (own && gone.has(id) ? [`「${text}」`] : []));
  const places = placesIn(document, (id) => !gone.has(id) && lostFrom(id).length > 0);
  if (places.length === 0 || originalInUse(document, ids)) return false;
  const texts = new Set(places.flatMap(({ ids }) => ids.flatMap(lostFrom)));
  const rows: Rows = [["消える文字", [...texts].join("")], ...rowsOf(places)];
  if (JSON.stringify(rows) !== JSON.stringify(seen)) throw new LosesTexts(ids, rows);
  return true;
}

export const erasing = (rows: Rows) => ({
  title: "原本から文字を消しますか？",
  reason: "配置先ごとに変えた文字も消えます。⌘Zで元に戻せます。",
  rows,
  close: "やめる",
});

export function textInUse(document: Contents, layers: Layers, ids: string[]) {
  const lost = ids.filter((id) => layers.get(id)?.original === undefined && originalAround(layers, id));
  const components = new Set(lost.map((id) => originalAround(layers, id)!.original));
  const places = placesIn(document, (id, component) => components.has(component) && textsUnder(document, document.elements![id]!.instance!.texts, lost).some(({ own }) => own));
  const [first, ...others] = places.flatMap(({ page, ids }) => ids.map((id) => ({ page: page.name, name: document.elements![id]!.name })));
  if (!first) return undefined;
  const more = others.length > 0 ? `と、ほか${others.length}か所` : "";
  return {
    title: "変更できませんでした",
    reason: `「${first.page}」のページの「${first.name}」${more}で、動かそうとした文字を変えています。変えた文字の欄を空にすると、変更できます。欄が出ないときは、レイヤーの一覧で、部品と、それを入れた画面やグループを表示し、ロックを解除してください。`,
  };
}

export const placesLabel = (places: number): string => (places === 0 ? "未使用" : `${places}か所`);

type Cursor = { clientX: number; clientY: number };
export type ComponentDrag = { id: string; from: Cursor; moved: boolean };

export function dragBy(drag: ComponentDrag | undefined, { clientX, clientY }: Cursor): ComponentDrag | undefined {
  return drag && { ...drag, moved: drag.moved || Math.hypot(clientX - drag.from.clientX, clientY - drag.from.clientY) >= SMALLEST_DRAG };
}

export const dragOn = (drag: ComponentDrag | undefined, components: Component[], covered: boolean): ComponentDrag | undefined =>
  !covered && components.some(({ id }) => id === drag?.id) ? drag : undefined;
