import type { View } from "./view.ts";

const keyOf = (fileId: string, pageId: string) => `view:${JSON.stringify([fileId, pageId])}`;

export function recall(storage: Storage, fileId: string, pageId: string): View | undefined {
  try {
    const { x, y, zoom } = JSON.parse(storage.getItem(keyOf(fileId, pageId)) ?? "{}");
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(zoom) && zoom > 0) return { x, y, zoom };
  } catch {}
  return undefined;
}

export function remember(storage: Storage, fileId: string, pageId: string, view: View) {
  try {
    storage.setItem(keyOf(fileId, pageId), JSON.stringify(view));
  } catch {}
}
