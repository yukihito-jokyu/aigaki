import type { Rows } from "../../files/Dialogs.tsx";
import type { Contents, Element, Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { hoverOf, originalOf, ownText, partOf, roleOf } from "../../render/scene.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";
import { calledIn } from "../tools/originals.ts";
import { type Layers, originalAround } from "./layers.ts";

export type Original = { root: string; name: string; places: number };
export type Component = { id: string; name: string; places: number; originals: Original[] };

const { compare } = new Intl.Collator("ja");

type Instance = NonNullable<Element["instance"]>;

type Row = { id: string; name: string };
export const byName = (a: Row, b: Row) => compare(a.name, b.name) || compare(a.id, b.id);

const usedBy = (document: Contents, instance: Instance): Set<string> => new Set([originalOf(document, instance), hoverOf(document, instance) ?? []].flat());

export function componentsOf(document: Contents): Component[] {
  const { components, elements } = document;
  const called = calledIn(document);
  const instances = Object.values(elements ?? {}).flatMap((element) => element?.instance ?? []);
  const used = new Map<string, number>();
  for (const root of instances.flatMap((instance) => [...usedBy(document, instance)])) used.set(root, (used.get(root) ?? 0) + 1);
  return Object.entries(components ?? {})
    .map(([id, variants]) => {
      const originals = variants!.map(({ root }) => ({ root, name: called.get(root)!, places: used.get(root) ?? 0 }));
      return { id, name: elements![variants![0]!.root]!.name, places: instances.filter(({ component }) => component === id).length, originals };
    })
    .sort(byName);
}

export function editedIn(components: Component[], layers: Layers, selected: string[]): Original | undefined {
  const [edited, ...others] = new Set(selected.map((id) => originalAround(layers, id)?.id));
  return others.length === 0 ? components.flatMap(({ originals }) => originals).find(({ root }) => root === edited) : undefined;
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

export const within = (document: Contents, ids: string[] | null): string[] => (ids ?? []).flatMap((id) => [id, ...within(document, document.elements![id]?.children ?? null)]);

export type Places = { page: Page; ids: string[] }[];

export const placesWhere = (document: Contents, wanted: (element: Element, id: string) => boolean): Places =>
  (document.pages ?? [])
    .map((page) => ({ page, ids: within(document, page.children).filter((id) => wanted(document.elements![id]!, id)) }))
    .filter(({ ids }) => ids.length > 0);

const placesIn = (document: Contents, wanted: (instance: Instance, id: string) => boolean): Places =>
  placesWhere(document, ({ instance }, id) => !!instance && wanted(instance, id));

function lostTexts(document: Contents, { component, texts }: Instance, gone: ReadonlySet<string>): string[] {
  const own = textsUnder(document, texts, document.components![component]!.map(({ root }) => root)).filter(({ own }) => own);
  const left = new Set(own.filter(({ id }) => !gone.has(id)).map(({ role }) => role));
  return own.filter(({ role }) => !left.has(role)).map(({ text }) => text);
}

const rowsOf = (places: Places): Rows => places.map(({ page, ids }) => [page.name, placesLabel(ids.length)]);

export function originalInUse(document: Contents, ids: string[]) {
  const gone = new Set(within(document, ids));
  const places = placesIn(document, (instance, id) => !gone.has(id) && [...usedBy(document, instance)].some((root) => gone.has(root)));
  if (places.length === 0) return undefined;
  const called = calledIn(document);
  const used = places.flatMap(({ ids }) => ids.map((id) => document.elements![id]!.instance!));
  const others = used.some((instance) => gone.has(originalOf(document, instance)) && document.components![instance.component]!.some(({ root }) => !gone.has(root)));
  const hovered = used.some((instance) => gone.has(hoverOf(document, instance) ?? ""));
  const roots = new Set(used.flatMap((instance) => [...usedBy(document, instance)]).filter((root) => gone.has(root)));
  return {
    title: `${[...roots].map((root) => `「${called.get(root)}」`).join("")}は使用中なので削除できません`,
    reason: `先に、使っている場所を消すか、${others ? "ほかの組み合わせに替えるか、" : ""}${hovered ? "「プロトタイプ」のタブで、ポインターを重ねたときの組み合わせを替えるか、" : ""}連動を解除してください。`,
    rows: rowsOf(places),
    places,
  };
}

export type Losses = { texts: Rows; links: Rows };

export class Loses extends Error {
  readonly ids: string[];
  readonly losses: Losses;
  constructor(ids: string[], losses: Losses) {
    super("一緒に消える文字か、外れる動作があります");
    this.ids = ids;
    this.losses = losses;
  }
}

const listed = (names: string[]) => [...new Set(names)].map((name) => `「${name}」`).join("");

function textsLost(document: Contents, ids: string[]): Rows {
  const gone = new Set(within(document, ids));
  const places = placesIn(document, (instance, id) => !gone.has(id) && lostTexts(document, instance, gone).length > 0);
  if (places.length === 0) return [];
  return [["消える文字", listed(places.flatMap(({ ids }) => ids.flatMap((id) => lostTexts(document, document.elements![id]!.instance!, gone))))], ...rowsOf(places)];
}

export function linksLost(document: Contents, ids: string[]): Rows {
  const gone = new Set(within(document, ids));
  const places = placesWhere(document, ({ click }, id) => !gone.has(id) && !!click?.frame && gone.has(click.frame));
  if (places.length === 0) return [];
  return [["動作が外れる要素", listed(places.flatMap(({ ids }) => ids.map((id) => document.elements![id]!.name)))], ...rowsOf(places)];
}

export function lossesOf(document: Contents, ids: string[], seen?: Losses): Losses {
  if (originalInUse(document, ids)) return { texts: [], links: [] };
  const losses = { texts: textsLost(document, ids), links: linksLost(document, ids) };
  if ([...losses.texts, ...losses.links].length > 0 && JSON.stringify(losses) !== JSON.stringify(seen)) throw new Loses(ids, losses);
  return losses;
}

export function erasing({ texts, links }: Losses, run: () => void) {
  const asked =
    links.length === 0
      ? { title: "原本から文字を消しますか？", reason: "配置先ごとに変えた文字も消えます。⌘Zで元に戻せます。", next: { name: "文字を消す", run } }
      : texts.length === 0
        ? { title: "ほかの要素の移動先を消しますか？", reason: "ここへ移動する動作も外れます。⌘Zで、まとめて元に戻せます。", next: { name: "動作も外して削除", run } }
        : { title: "原本の文字と、ほかの要素の移動先を消しますか？", reason: "配置先ごとに変えた文字も消え、ここへ移動する動作も外れます。⌘Zで、まとめて元に戻せます。", next: { name: "文字を消し、動作も外す", run } };
  return { ...asked, rows: [...texts, ...links], close: "やめる" };
}

export function textInUse(document: Contents, layers: Layers, ids: string[]) {
  const lost = new Set(within(document, ids.filter((id) => layers.get(id)?.original === undefined && originalAround(layers, id))));
  const places = placesIn(document, (instance) => lostTexts(document, instance, lost).length > 0);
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
