import type { Contents } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { originalOf, ownText, partOf, roleOf } from "../../render/scene.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";
import { type Layers, originalAround } from "./layers.ts";

export type Component = { id: string; original: string; name: string; places: number };

const { compare } = new Intl.Collator("ja");

export function componentsOf({ components, elements }: Contents): Component[] {
  const places = new Map<string, number>();
  for (const element of Object.values(elements ?? {})) {
    const id = element?.instance?.component;
    if (id !== undefined) places.set(id, (places.get(id) ?? 0) + 1);
  }
  return Object.entries(components ?? {})
    .map(([id, variants]) => ({ id, original: variants![0]!.root, name: elements![variants![0]!.root]!.name, places: places.get(id) ?? 0 }))
    .sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id));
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

export function originalInUse({ components, elements }: Contents, ids: string[]) {
  const within = (ids: string[]): string[] => ids.flatMap((id) => [id, ...within(elements![id]?.children ?? [])]);
  const gone = new Set(within(ids));
  const used = new Set(Object.entries(elements ?? {}).flatMap(([id, element]) => (element!.instance && !gone.has(id) ? [element!.instance.component] : [])));
  const names = Object.entries(components ?? {}).flatMap(([id, variants]) => variants!.filter(({ root }) => used.has(id) && gone.has(root)).map(({ root }) => `「${elements![root]!.name}」`));
  if (names.length === 0) return undefined;
  return { title: "削除できませんでした", reason: `${names.join("")}は、置いている共通部品の原本です。置いた部品をすべて消すか、連動を解除すると、削除できます。` };
}

export function textInUse(document: Contents, layers: Layers, ids: string[], doing: "消" | "動か") {
  const lost = ids.filter((id) => layers.get(id)?.original === undefined && originalAround(layers, id));
  const components = new Set(lost.map((id) => originalAround(layers, id)!.original));
  const placesIn = (page: string, ids: string[] | null): { page: string; name: string }[] =>
    (ids ?? []).flatMap((id) => {
      const { name, instance, children } = document.elements![id]!;
      const changed = instance && components.has(instance.component) && textsUnder(document, instance.texts, lost).some(({ own }) => own);
      return [...(changed ? [{ page, name }] : []), ...placesIn(page, children)];
    });
  const [first, ...others] = (document.pages ?? []).flatMap(({ name, children }) => placesIn(name, children));
  if (!first) return undefined;
  const more = others.length > 0 ? `と、ほか${others.length}か所` : "";
  const what = doing === "消" ? "削除" : "変更";
  return {
    title: `${what}できませんでした`,
    reason: `「${first.page}」のページの「${first.name}」${more}で、${doing}そうとした文字を変えています。変えた文字の欄を空にすると、${what}できます。欄が出ないときは、レイヤーの一覧で、部品と、それを入れた画面やグループを表示し、ロックを解除してください。`,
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
