import type { Chosen } from "../tools/selection.ts";
import { type Item, valueOf } from "./sections.ts";
import { common, type Mixed } from "./values.ts";

export type Place = { [item in Item]?: number | Mixed };

export type Following = ReturnType<typeof following>;

const together = (chosen: Chosen[], item: Item) => common(chosen.map((element) => valueOf(element, item)));

export const placeOf = (chosen: Chosen[]): Place => ({
  x: together(chosen, "x"),
  y: together(chosen, "y"),
  width: together(chosen, "width"),
  height: together(chosen, "height"),
});

export function following() {
  let place: Place | undefined;
  const fields = new Set<() => void>();
  return {
    show(next?: Place) {
      place = next;
      for (const refresh of fields) refresh();
    },
    subscribe(refresh: () => void) {
      fields.add(refresh);
      return () => void fields.delete(refresh);
    },
    valueOf: (chosen: Chosen[], item: Item) => place?.[item] ?? together(chosen, item),
  };
}
