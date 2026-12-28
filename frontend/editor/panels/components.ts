import { deletion } from "../../files/library.ts";
import type { Contents, Snapshot } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { originalOf, ownText, partOf, roleOf } from "../../render/scene.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";

export type Component = { id: string; original: string; name: string; places: number };

export function componentsOf({ pages, elements }: Contents): Component[] {
  const places = new Map<string, number>();
  for (const element of Object.values(elements ?? {})) {
    const id = element?.instance?.component;
    if (id !== undefined) places.set(id, (places.get(id) ?? 0) + 1);
  }
  return (pages ?? []).flatMap(({ component: id, id: original, name }) => (id === undefined ? [] : [{ id, original, name, places: places.get(id) ?? 0 }]));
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

type Places = { id: string; name: string; ids: string[] }[];

export function placesIn(document: Contents, component: string): Places {
  const inside = (ids: string[] | null): string[] =>
    (ids ?? []).flatMap((id) => {
      const { instance, children } = document.elements![id]!;
      return [...(instance?.component === component ? [id] : []), ...inside(children)];
    });
  return (document.pages ?? []).map(({ id, name, children }) => ({ id, name, ids: inside(children) })).filter(({ ids }) => ids.length > 0);
}

export class LosesTexts extends Error {
  readonly component?: string;
  readonly ids: string[];
  readonly revision: number;
  constructor(component: string | undefined, ids: string[], revision: number) {
    super("置いた所ごとに変えた文字があります");
    this.component = component;
    this.ids = ids;
    this.revision = revision;
  }
}

export function lostTexts(document: Contents, component: string | undefined, ids: string[]): [string, string][] {
  if (component === undefined) return [];
  const originals = (document.pages ?? []).filter((page) => page.component === component).flatMap(({ children }) => children ?? []);
  const erased = new Set(textsUnder(document, null, ids.filter((id) => document.elements![id])).map(({ id }) => id));
  const kept = new Set(textsUnder(document, null, originals).flatMap(({ id, role }) => (erased.has(id) ? [] : [role])));
  const places = placesIn(document, component).flatMap(({ name, ids }) => {
    const texts = ids.map((id) => textsOf(document, id).filter(({ role, own }) => own && !kept.has(role))).filter((lost) => lost.length > 0);
    return texts.length > 0 ? [{ name, texts }] : [];
  });
  if (places.length === 0) return [];
  const texts = new Set(places.flatMap((place) => place.texts.flat().map(({ text }) => `「${text}」`)));
  return [...places.map(({ name, texts }): [string, string] => [name, placesLabel(texts.length)]), ["消える文字", [...texts].join("")]];
}

export function losesTexts({ document, revision }: Snapshot, component: string | undefined, ids: string[], seen?: string): boolean {
  const lost = lostTexts(document, component, ids);
  if (lost.length > 0 && JSON.stringify(lost) !== seen) throw new LosesTexts(component, ids, revision);
  return lost.length > 0;
}

export const erasing = (rows: [string, string][]) => ({
  title: "原本から文字を消しますか？",
  text: "配置先ごとに変えた文字も消えます。⌘Zで元に戻せます。",
  rows,
  action: "文字を消す",
});

export const removing = (name: string, places: Places) =>
  places.length === 0
    ? deletion("原本", name)
    : {
        title: `「${name}」は使用中なので削除できません`,
        text: "先に、使っている場所を消すか、連動を解除してください。",
        rows: places.map(({ name, ids }): [string, string] => [name, placesLabel(ids.length)]),
        cancel: "閉じる",
        action: "使っている場所を見る",
      };

export const placesLabel = (places: number): string => (places === 0 ? "未使用" : `${places}か所`);

type Cursor = { clientX: number; clientY: number };
export type ComponentDrag = { id: string; from: Cursor; moved: boolean };

export function dragBy(drag: ComponentDrag | undefined, { buttons, clientX, clientY }: Cursor & { buttons: number }): ComponentDrag | undefined {
  if (!drag || !(buttons & 1)) return undefined;
  return { ...drag, moved: drag.moved || Math.hypot(clientX - drag.from.clientX, clientY - drag.from.clientY) >= SMALLEST_DRAG };
}

export const dragOn = (drag: ComponentDrag | undefined, components: Component[], covered: boolean): ComponentDrag | undefined =>
  !covered && components.some(({ id }) => id === drag?.id) ? drag : undefined;
