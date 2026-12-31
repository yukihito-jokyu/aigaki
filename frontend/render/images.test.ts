import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit, { type Image } from "canvaskit-wasm";
import { createPictures, decodeWith, sizeSeen } from "./images.ts";

const frontend = join(import.meta.dirname, "..");
const MB = 2 ** 20;

type Size = { width: number; height: number };

function recorded(limit?: number, broken: string[] = [], unreached = new Set<string>()) {
  const decoded: string[] = [];
  const alive = new Set<string>();
  let running = 0;
  const pictures = createPictures(async (source, { width, height }: Size) => {
    decoded.push(`${source} ${width}×${height}`);
    assert.equal(++running, 1, "2 枚を同時に復号した");
    await Promise.resolve();
    running--;
    if (unreached.has(source)) throw new Error("届かない");
    if (broken.includes(source)) return undefined;
    const name = `${source} ${width}×${height}`;
    alive.add(name);
    return { name, delete: () => assert.ok(alive.delete(name), `${name} を 2 回放した`) } as unknown as Image;
  }, limit);
  const show = async (shown: { [source: string]: [width: number, height: number, scale: number] }) => {
    const use = () => {
      pictures.begin();
      const drawn = Object.entries(shown).map(([source, [width, height, scale]]) => pictures.use({ source, width, height }, scale));
      return drawn.map((image) => {
        const name = (image as unknown as { name: string } | undefined)?.name;
        assert.ok(name === undefined || alive.has(name), `放した ${name} を描いた`);
        return name;
      });
    };
    use();
    for (let i = 0; i < 20 && (await pictures.load()); i++) use();
    return use();
  };
  return { pictures, decoded, alive, show };
}

test("画像は、表示に足りる一番小さい大きさで持ち、足りなくなったときだけ復号し直す", async () => {
  const { show, decoded } = recorded();
  const at = (scale: number) => show({ photo: [4000, 3000, scale] });

  assert.deepEqual(await at(0.2), ["photo 1000×750"]);
  assert.deepEqual(await at(0.25), ["photo 1000×750"]);
  assert.deepEqual(await at(0.26), ["photo 2000×1500"]);
  assert.deepEqual(await at(0.1), ["photo 2000×1500"], "縮小したときは、持っている画像を使う");
  assert.deepEqual(await at(8), ["photo 4000×3000"], "元の大きさより大きくしない");
  assert.equal(decoded.length, 3);
});

test("同じ画像を違う大きさで何か所に描いても、大きいほうを 1 つだけ持つ", async () => {
  const { pictures, decoded } = recorded();
  for (const scale of [0.1, 1, 0.3]) pictures.use({ source: "photo", width: 80, height: 40 }, scale);
  while (await pictures.load());
  assert.deepEqual(decoded, ["photo 80×40"]);
});

test("持つ画像の合計は上限を超えず、見えていない画像から、古い順に放す", async () => {
  const { show, alive } = recorded(3 * 400);
  for (const source of ["a", "b", "c"]) await show({ [source]: [10, 10, 1] });
  assert.deepEqual([...alive], ["a 10×10", "b 10×10", "c 10×10"]);
  await show({ a: [10, 10, 1], d: [10, 10, 1] });
  assert.deepEqual([...alive], ["a 10×10", "c 10×10", "d 10×10"]);
});

test("見えている画像だけで上限を超えるときは、すべてを小さくして、どれも描く", async () => {
  const { pictures, show } = recorded(900);
  assert.deepEqual(await show({ a: [10, 10, 1], b: [10, 10, 1] }), ["a 10×10", "b 10×10"]);
  const all = Object.fromEntries(["a", "b", "c", "d"].map((source) => [source, [10, 10, 1] as [number, number, number]]));
  pictures.begin();
  const seen = () => ["a", "b", "c", "d"].map((source) => pictures.use({ source, width: 10, height: 10 }, 1) !== undefined);
  const steps = [seen()];
  while (await pictures.load()) steps.push(seen());
  assert.deepEqual(steps, [[true, true, false, false], [true, true, true, false], [false, true, true, true], [true, true, true, true]], "上限に収めるために、見えていた a を先に放す");
  assert.deepEqual(await show(all), ["a 5×5", "b 10×10", "c 5×5", "d 5×5"], "足りない分だけ、大きい画像を小さくし直す");
});

test("1 億画素の画像も、細長い画像も、上限に収まる大きさで持つ", async () => {
  const { show } = recorded();
  assert.deepEqual(await show({ huge: [10_000, 10_000, 1] }), ["huge 5000×5000"]);
  assert.deepEqual(await show({ wide: [20_000, 40, 1] }), ["wide 5000×10"]);
  assert.deepEqual(await show({ line: [20_000, 1, 1] }), ["line 5000×1"]);
  assert.deepEqual(await show({ point: [300, 200, 0] }), ["point 1×1"]);
  assert.ok(5000 * 5000 * 4 <= 256 * MB);
});

test("復号できない画像は、1 回だけ試してあきらめ、ほかの画像は描く", async () => {
  const { show, decoded } = recorded(undefined, ["broken"]);
  assert.deepEqual(await show({ broken: [10, 10, 1], good: [10, 10, 1] }), [undefined, "good 10×10"]);
  await show({ broken: [10, 10, 1], good: [10, 10, 1] });
  assert.deepEqual(decoded, ["broken 10×10", "good 10×10"]);
});

test("元データが届かなかった画像は覚えず、1 秒たってから、次に描くときにもう一度試す。ほかの画像は待たせない", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const unreached = new Set(["late"]);
  const { pictures, show, decoded } = recorded(undefined, [], unreached);
  const both: Parameters<typeof show>[0] = { late: [10, 10, 1], good: [10, 10, 1] };
  const asked = async (at: number) => {
    now = at;
    const shown = await show(both);
    return [shown, decoded.filter((name) => name === "late 10×10").length];
  };
  const waiting = [undefined, "good 10×10"];
  assert.deepEqual(await asked(0), [waiting, 1]);
  assert.deepEqual(await asked(1000), [waiting, 1], "1 秒たつ前に、取り直した");
  assert.deepEqual(await asked(1001), [waiting, 2]);
  unreached.clear();
  assert.deepEqual(await asked(2001), [waiting, 2], "最後に失敗したときから数えていない");
  now = 2002;
  assert.deepEqual([await pictures.load(), decoded.length], [false, 3], "描いていないのに、取り直した");
  assert.deepEqual(await asked(2002), [["late 10×10", "good 10×10"], 3]);
});

test("描いた画像がすべて届くか、読めないか、届かないと分かったら、これ以上待たないとわかる", async () => {
  const { pictures } = recorded(undefined, ["broken"], new Set(["unreached"]));
  const use = () => {
    pictures.begin();
    for (const source of ["good", "broken", "unreached"]) pictures.use({ source, width: 10, height: 10 }, 1);
  };
  const seen = [pictures.settled()];
  use();
  for (let i = 0; i < 4; i++) {
    seen.push(pictures.settled());
    if (await pictures.load()) use();
  }
  assert.deepEqual(seen, [true, false, false, false, true]);
});

test("画像を続けて頼まれても、同時に復号するのは 1 枚だけである", async () => {
  const { pictures, decoded } = recorded();
  for (const source of ["a", "b"]) pictures.use({ source, width: 1, height: 1 }, 1);
  assert.deepEqual(await Promise.all([pictures.load(), pictures.load()]), [true, false]);
  assert.deepEqual(decoded, ["a 1×1"]);
});

test("片付けた後に届いた画像も放す", async () => {
  const { pictures, alive } = recorded();
  pictures.use({ source: "held", width: 1, height: 1 }, 1);
  await pictures.load();
  pictures.use({ source: "late", width: 1, height: 1 }, 1);
  const late = pictures.load();
  pictures.delete();
  assert.equal(await late, false);
  assert.deepEqual([...alive], []);
});

test("PNG と JPEG 以外のデータと、届かなかったデータは、WebKit に復号させない", async () => {
  const CK = await CanvasKitInit();
  const kinds: { [name: string]: [bytes: number[], status?: number] } = {
    png: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]],
    jpeg: [[0xff, 0xd8, 0xff, 0xe0]],
    webp: [[...Buffer.from("RIFF    WEBPVP8 ")]],
    gif: [[...Buffer.from("GIF89a")]],
    empty: [[]],
    missing: [[0xff, 0xd8, 0xff, 0xe0], 404],
    unreached: [[0xff, 0xd8, 0xff, 0xe0], 503],
  };
  const reached: string[] = [];
  const failed: string[] = [];
  const { fetch } = globalThis;
  let asked = "";
  Object.assign(globalThis, {
    fetch: async (name: string) => {
      asked = name;
      return new Response(new Uint8Array(kinds[name]![0]), { status: kinds[name]![1] ?? 200 });
    },
    createImageBitmap: async () => {
      reached.push(asked);
      throw new Error("復号できない");
    },
  });
  for (const name of Object.keys(kinds)) {
    const nothing = [await decodeWith(CK)(name, { width: 1, height: 1 }).catch(() => failed.push(name)), await sizeSeen(name).catch(() => failed.push(name))];
    if (name !== "unreached") assert.deepEqual(nothing, [undefined, undefined], name);
  }
  Object.assign(globalThis, { fetch, createImageBitmap: undefined });
  assert.deepEqual(reached, ["png", "png", "jpeg", "jpeg"]);
  assert.deepEqual(failed, ["unreached", "unreached"], "届かなかったデータは、ないデータと復号できないデータから区別する");
});

test("透明な部分がある画像を拡大、縮小しても、縁の色が変わらない", async () => {
  const CK = await CanvasKitInit();
  const size = { width: 40, height: 40 };
  const colors = [[255, 0, 0, 255], [255, 0, 0, 128], [0, 0, 0, 0], [255, 0, 0, 255]];
  const data = Uint8ClampedArray.from({ length: 40 * 40 * 4 }, (_, i) => colors[Math.floor((Math.floor(i / 4) % 40) / 10)]![i % 4]!);
  const { fetch } = globalThis;
  Object.assign(globalThis, {
    fetch: async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
    createImageBitmap: async () => ({ close() {} }),
    document: { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }) }) },
  });
  const image = (await decodeWith(CK)("logo", size))!;
  Object.assign(globalThis, { fetch, createImageBitmap: undefined, document: undefined });

  const surface = CK.MakeSurface(200, 200)!;
  const drawn = (paper: number[], scale: number, at: number) => {
    const canvas = surface.getCanvas();
    canvas.clear(Float32Array.from(paper));
    canvas.drawImageRectOptions(image, CK.XYWHRect(0, 0, 40, 40), CK.XYWHRect(at, at, 40 * scale, 40 * scale), CK.FilterMode.Linear, CK.MipmapMode.Linear);
    const info = { width: 200, height: 200, alphaType: CK.AlphaType.Unpremul, colorType: CK.ColorType.RGBA_8888, colorSpace: CK.ColorSpace.SRGB };
    return surface.makeImageSnapshot().readPixels(0, 0, info)!;
  };
  for (const scale of [1, 2, 4, 0.73]) {
    for (const at of [0, 0.5, 3.3]) {
      const reds = drawn([1, 0, 0, 1], scale, at).filter((_, i) => i % 4 === 0);
      assert.ok(Math.min(...reds) >= 254, `${scale} 倍、位置 ${at} で、赤い紙に置いた赤い画像の縁が ${Math.min(...reds)} まで暗い`);
    }
  }
  assert.deepEqual([...drawn([0, 0, 0, 1], 1, 0).subarray((5 * 200 + 15) * 4, (5 * 200 + 15) * 4 + 3)], [128, 0, 0], "半透明の色");
});

test("CanvasKit の中の復号を使わない", () => {
  const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}", {
    cwd: frontend,
    exclude: ["node_modules/**", "dist/**", "bindings/**", "**/*.test.ts"],
  });
  const uses = files.flatMap((file) =>
    [...readFileSync(join(frontend, file), "utf8").matchAll(/MakeImageFromEncoded|MakeAnimatedImageFromEncoded/g)].map(([name]) => `${file} の ${name}`),
  );
  assert.deepEqual(
    uses,
    [],
    `外から来た画像が、CanvasKit の中の画像を読むライブラリを通る: ${uses.join("、")}。` +
      "直し方: frontend/render/images.ts の decodeWith で、WebKit が復号した画素を渡す",
  );
});
