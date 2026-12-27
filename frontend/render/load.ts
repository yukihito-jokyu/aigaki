import CanvasKitInit from "canvaskit-wasm";
import wasm from "canvaskit-wasm/bin/canvaskit.wasm?url";
import font from "../fonts/NotoSansJP-Regular.otf?url";
import type { Read } from "./fonts.ts";
import { createEngine } from "./painter.ts";
import type { Engine } from "./paragraph.ts";

export type InstalledFont = { name: string; family: string; style: string; weight: number; italic: boolean };

let loading: Promise<Engine> | undefined;

export function loadEngine(): Promise<Engine> {
  loading ??= load().catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

const readFont: Read = async (name) => {
  const response = await fetch(`/system-fonts/${encodeURIComponent(name)}`);
  return response.ok ? response.arrayBuffer() : undefined;
};

let listing: Promise<InstalledFont[]> | undefined;

export function installedFonts(): Promise<InstalledFont[]> {
  listing ??= list().catch((error) => {
    listing = undefined;
    throw error;
  });
  return listing;
}

async function list(): Promise<InstalledFont[]> {
  const response = await fetch("/system-fonts");
  if (!response.ok) throw new Error(`書体の一覧を読み込めません: ${response.status}`);
  return response.json();
}

async function load(): Promise<Engine> {
  const [CK, response] = await Promise.all([CanvasKitInit({ locateFile: () => wasm }), fetch(font)]);
  if (!response.ok) throw new Error(`書体を読み込めません: ${response.status}`);
  return createEngine(CK, await response.arrayBuffer(), readFont);
}
