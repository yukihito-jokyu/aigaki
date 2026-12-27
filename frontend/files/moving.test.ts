import assert from "node:assert/strict";
import { test } from "node:test";
import { showMove } from "./moving.ts";

type Shown = { row?: boolean; card?: boolean; closed?: boolean; still?: boolean; art?: number };

const setUp = ({ row = true, card = true, closed = false, still = false, art = 270 }: Shown = {}) => {
  const calls: string[] = [];
  const arrive: (() => void)[] = [];
  let open = !closed;
  let scrolled = false;
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
  const copy = () => {
    const style = { left: "", top: "" };
    return {
      querySelector: () => ({ getContext: () => ({ drawImage: () => calls.push("絵を写す") }) }),
      classList: { add: () => {} },
      style,
      remove: () => calls.push("写しを消す"),
      animate: ([{ transform, offset }]: { transform: string; offset: number }[]) => {
        calls.push(`写しを (${style.left}, ${style.top}) から、${offset} の時に ${transform} へ`);
        const flight = { onfinish: () => {} };
        arrive.push(() => flight.onfinish());
        return flight;
      },
    };
  };
  const folder = (id: string, top: number) => ({
    scrollIntoView: () => (scrolled = true),
    getBoundingClientRect: () => box(10, scrolled ? top : 9000, 200, 30),
    animate: () => calls.push(`${scrolled ? "" : "見えない "}${id} を光らせる`),
  });
  const shown: Record<string, unknown> = {
    file: card && {
      getBoundingClientRect: () => box(300, 100, 400, 300),
      cloneNode: copy,
      querySelector: () => ({ width: art }),
      closest: () => ({ append: ({ inert }: { inert?: boolean }) => calls.push(inert ? "押せない写しを置く" : "押せる写しを置く") }),
    },
    season: row && folder("season", 500),
    member: row && folder("member", 700),
  };
  Object.assign(globalThis, {
    document: { getElementById: (id: string) => ((id === "file" || open) && shown[id]) || null },
    matchMedia: (query: string) => ({ matches: still && query === "(prefers-reduced-motion: reduce)" }),
  });
  const move = (moved: Promise<unknown>, to = "season") => showMove(moved, "file", to, () => (open = true));
  return { calls, arrive, move };
};

const START = ["絵を写す", "押せない写しを置く"];
const TO_SEASON = "写しを (300px, 100px) から、1 の時に translate(-390px, 265px) scale(0.1) へ";
const TO_MEMBER = "写しを (300px, 100px) から、1 の時に translate(-390px, 465px) scale(0.1) へ";

test("ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる", async () => {
  const { calls, arrive, move } = setUp();
  await move(Promise.resolve());
  assert.deepEqual(calls.splice(0), [...START, TO_SEASON]);

  arrive[0]!();
  assert.deepEqual(calls, ["写しを消す", "season を光らせる"]);
});

test("何も描いていないファイルのカードも、絵を写さずに動かす", async () => {
  const { calls, move } = setUp({ art: 0 });
  await move(Promise.resolve());

  assert.deepEqual(calls, ["押せない写しを置く", TO_SEASON]);
});

test("ファイルを移せなければ、動かさず、光らせず、失敗を返す", async () => {
  const { calls, move } = setUp();
  await assert.rejects(move(Promise.reject(new Error("移せない"))));

  assert.deepEqual(calls, []);
});

test("移した先のプロジェクトが閉じていれば、開いてから、行へ動かす", async () => {
  const { calls, move } = setUp({ closed: true });
  await move(Promise.resolve());

  assert.deepEqual(calls, [...START, TO_SEASON]);
});

test("続けて移したら、それぞれの行へ別々に動かし、着いた行を光らせる", async () => {
  const { calls, arrive, move } = setUp();
  await Promise.all([move(Promise.resolve()), move(Promise.resolve(), "member")]);
  assert.deepEqual(calls.splice(0), [...START, TO_SEASON, ...START, TO_MEMBER]);

  arrive[1]!();
  arrive[0]!();
  assert.deepEqual(calls, ["写しを消す", "member を光らせる", "写しを消す", "season を光らせる"]);
});

test("「視差効果を減らす」が入のときと、カードがもう出ていないときは、行を見える所に出して、行だけを光らせる", async () => {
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
