import CanvasKitInit from "canvaskit-wasm";
import wasm from "canvaskit-wasm/bin/canvaskit.wasm?url";
import font from "../fonts/NotoSansJP-Regular.otf?url";
import { createEngine, type Engine } from "./painter.ts";

let loading: Promise<Engine> | undefined;

export function loadEngine(): Promise<Engine> {
  loading ??= load().catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function load(): Promise<Engine> {
  const [CK, response] = await Promise.all([CanvasKitInit({ locateFile: () => wasm }), fetch(font)]);
  if (!response.ok) throw new Error(`書体を読み込めません: ${response.status}`);
  return createEngine(CK, await response.arrayBuffer());
}
