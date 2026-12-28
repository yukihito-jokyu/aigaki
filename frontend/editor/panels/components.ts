import type { Contents } from "../../render/document.ts";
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

export const placesLabel = (places: number): string => (places === 0 ? "未使用" : `${places}か所`);

type Cursor = { clientX: number; clientY: number };
export type ComponentDrag = { id: string; from: Cursor; moved: boolean };

export function dragBy(drag: ComponentDrag | undefined, { buttons, clientX, clientY }: Cursor & { buttons: number }): ComponentDrag | undefined {
  if (!drag || !(buttons & 1)) return undefined;
  return { ...drag, moved: drag.moved || Math.hypot(clientX - drag.from.clientX, clientY - drag.from.clientY) >= SMALLEST_DRAG };
}

export const dragOn = (drag: ComponentDrag | undefined, components: Component[], covered: boolean): ComponentDrag | undefined =>
  !covered && components.some(({ id }) => id === drag?.id) ? drag : undefined;
