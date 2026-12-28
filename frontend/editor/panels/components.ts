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

export function textsIn(document: Contents, id: string): InstanceText[] {
  const instance = document.elements![id]!.instance!;
  const visit = (ids: string[] | null, covered: boolean): InstanceText[] =>
    (ids ?? []).flatMap((id) => {
      const { name, text, hidden, children } = document.elements![id]!;
      if (!text) return visit(children, covered || hidden);
      const own = ownText(instance.texts, id, text);
      return [{ id, role: roleOf(id, text), name, text: own ?? text.text, own: own !== undefined, hidden: covered || hidden }];
    });
  return visit(document.elements![originalOf(document, instance)]!.children, false);
}

export function ownSizes(document: LaidOut, instances: string[]) {
  const sizesIn = (id: string) =>
    textsIn(document, id).flatMap(({ id: text, own }) => {
      const part = own && document.parts?.get(partOf(id, text));
      return part ? [[text, { width: part.width, height: part.height }]] : [];
    });
  return Object.fromEntries(instances.map((id) => [id, Object.fromEntries(sizesIn(id))]));
}

export function holdsOwnText({ elements }: Contents, component: string | undefined, ids: string[]): boolean {
  const rolesIn = (ids: string[] | null): string[] =>
    (ids ?? []).flatMap((id) => {
      const { text, children } = elements![id]!;
      return text ? [roleOf(id, text)] : rolesIn(children);
    });
  const roles = rolesIn(ids.filter((id) => elements![id]));
  return Object.values(elements!).some((element) => element!.instance?.component === component && roles.some((role) => Object.hasOwn(element!.instance?.texts ?? {}, role)));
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
