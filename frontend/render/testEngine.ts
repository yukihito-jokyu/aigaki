import { readFileSync } from "node:fs";
import { join } from "node:path";
import CanvasKitInit from "canvaskit-wasm";
import type { Read } from "./fonts.ts";
import { createEngine } from "./painter.ts";

const CK = await CanvasKitInit();
export const bundled = new Uint8Array(readFileSync(join(import.meta.dirname, "../fonts/NotoSansJP-Regular.otf"))).buffer;

export const testEngine = (read: Read = async () => undefined) => createEngine(CK, bundled, read);
