import assert from "node:assert/strict";
import { test } from "node:test";
import { showMove } from "./moving.ts";

type Shown = { row?: boolean; card?: boolean; closed?: boolean; still?: boolean };

const setUp = ({ row = true, card = true, closed = false, still = false }: Shown = {}) => {
  const calls: string[] = [];
  const arrive: (() => void)[] = [];
  let open = !closed;
  let scrolled = false;
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
  const copy = () => ({
    querySelector: () => ({ getContext: () => ({ drawImage: () => calls.push("絵を写す") }) }),
    classList: { add: () => {} },
    style: {},
    remove: () => calls.push("写しを消す"),
    animate: ([{ transform }]: { transform: string }[]) => {
      calls.push(`写しを ${transform} へ`);
      const flight = { onfinish: () => {} };
      arrive.push(() => flight.onfinish());
      return flight;
    },
  });
  const folder = (id: string, top: number) => ({
    scrollIntoView: () => (scrolled = true),
    getBoundingClientRect: () => box(10, scrolled ? top : 9000, 200, 30),
    animate: () => calls.push(`${id} を光らせる`),
  });
  const shown: Record<string, unknown> = {
    file: card && {
      getBoundingClientRect: () => box(300, 100, 400, 300),
      cloneNode: copy,
      querySelector: () => ({ width: 270 }),
      closest: () => ({ append: ({ inert }: { inert?: boolean }) => calls.push(inert ? "押せない写しを置く" : "押せる写しを置く") }),
    },
    season: row && folder("season", 500),
    member: row && folder("member", 700),
  };
  Object.assign(globalThis, {
    document: { getElementById: (id: string) => ((id === "file" || open) && shown[id]) || null },
    matchMedia: () => ({ matches: still }),
  });
  const move = (moved: Promise<unknown>, to = "season") => showMove(moved, "file", to, () => (open = true));
  return { calls, arrive, move };
};

const START = ["絵を写す", "押せない写しを置く"];

test("ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる", async () => {
  const { calls, arrive, move } = setUp();
  await move(Promise.resolve());
  assert.deepEqual(calls.splice(0), [...START, "写しを translate(-390px, 265px) scale(0.1) へ"]);

  arrive[0]!();
  assert.deepEqual(calls, ["写しを消す", "season を光らせる"]);
});

test("ファイルを移せなければ、動かさず、光らせず、失敗を返す", async () => {
  const { calls, move } = setUp();
  await assert.rejects(move(Promise.reject(new Error("移せない"))));

  assert.deepEqual(calls, []);
});

test("移した先のプロジェクトが閉じていれば、開いてから、行へ動かす", async () => {
  const { calls, move } = setUp({ closed: true });
  await move(Promise.resolve());

  assert.deepEqual(calls, [...START, "写しを translate(-390px, 265px) scale(0.1) へ"]);
});

test("続けて移したら、それぞれの行へ別々に動かし、着いた行を光らせる", async () => {
  const { calls, arrive, move } = setUp();
  await Promise.all([move(Promise.resolve()), move(Promise.resolve(), "member")]);
  assert.deepEqual(calls.splice(0), [...START, "写しを translate(-390px, 265px) scale(0.1) へ", ...START, "写しを translate(-390px, 465px) scale(0.1) へ"]);

  arrive[1]!();
  arrive[0]!();
  assert.deepEqual(calls, ["写しを消す", "member を光らせる", "写しを消す", "season を光らせる"]);
});

test("「視差効果を減らす」が入のときと、カードがもう出ていないときは、行だけを光らせる", async () => {
  for (const shown of [{ still: true }, { card: false }]) {
    const { calls, move } = setUp(shown);
    await move(Promise.resolve());
    assert.deepEqual(calls, ["season を光らせる"]);
  }
});

test("左の列が出ていなければ、何も動かさない", async () => {
  const { calls, move } = setUp({ row: false });
  await move(Promise.resolve());

  assert.deepEqual(calls, []);
});
