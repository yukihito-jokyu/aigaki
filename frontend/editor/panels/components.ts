import type { Contents } from "../../render/document.ts";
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

export function textInUse(document: Contents, component: string | undefined, ids: string[]) {
  const lost = ids.filter((id) => document.elements![id]);
  const placesIn = (page: string, ids: string[] | null): { page: string; name: string }[] =>
    (ids ?? []).flatMap((id) => {
      const { name, instance, children } = document.elements![id]!;
      const changed = instance?.component === component && textsUnder(document, instance?.texts, lost).some(({ own }) => own);
      return [...(changed ? [{ page, name }] : []), ...placesIn(page, children)];
    });
  const [first, ...others] = (document.pages ?? []).flatMap(({ name, children }) => placesIn(name, children));
  if (!first) return undefined;
  const more = others.length > 0 ? `と、ほか${others.length}か所` : "";
  return {
    title: "削除できませんでした",
    reason: `「${first.page}」のページの「${first.name}」${more}で、消そうとした文字を変えています。変えた文字の欄を空にすると、削除できます。欄が出ないときは、レイヤーの一覧で、部品と、それを入れた画面やグループを表示し、ロックを解除してください。`,
  };
}

export const placesLabel = (places: number): string => (places === 0 ? "未使用" : `${places}か所`);

type Cursor = { clientX: number; clientY: number };
export type ComponentDrag = { id: string; from: Cursor; moved: boolean };

export function dragBy(drag: ComponentDrag | undefined, { buttons, clientX, clientY }: Cursor & { buttons: number }): ComponentDrag | undefined {
  if (!drag || !(buttons & 1)) return undefined;
  return { ...drag, moved: drag.moved || Math.hypot(clientX - drag.from.clientX, clientY - drag.from.clientY) >= SMALLEST_DRAG };
}

export const dragOn = (drag: ComponentDrag | undefined, components: Component[], covered: boolean): ComponentDrag | undefined =>
  !covered && components.some(({ id }) => id === drag?.id) ? drag : undefined;
