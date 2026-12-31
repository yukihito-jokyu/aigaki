import assert from "node:assert/strict";
import { test } from "node:test";
import type { Click, Contents } from "../render/document.ts";
import type { LaidOut } from "../render/layout.ts";
import { arrived, begun, motionOf, type Playing, pressing, reloaded, restarted, unlessReplaced, wheeling } from "./playing.ts";
import type { Direction, Scroller } from "./screens.ts";

const fade: Click = { frame: "detail", effect: "fade", seconds: 0.2 };
const frame = { frame: { mode: "" } };
const having = (elements: object) => ({ elements }) as unknown as Contents as LaidOut;
const buttons = {
  fade,
  slide: { ...fade, effect: "slide", seconds: 1 },
  instant: { ...fade, effect: "instant" },
  soon: { ...fade, seconds: 0 },
  back: { ...fade, frame: "list" },
  overlay: { ...fade, overlay: true },
  close: { effect: "fade", seconds: 0.2 },
};
const document = having({ list: frame, detail: frame, other: frame, ...Object.fromEntries(Object.entries(buttons).map(([id, click]) => [id, { click }])) });
const list = begun(document, "list");

function press(playing: Playing, id: string | undefined, clicks = 1, hand = pressing()) {
  hand.down(playing, id);
  return hand.up(playing, id, clicks);
}

test("押すと、設定した見せ方と時間で、移動先へ移る。即時と 0 秒は、動かさずに替える", () => {
  const seen = (id: string) => [press(list, id).screen, press(list, id).move];
  assert.deepEqual(["fade", "slide", "instant", "soon"].map(seen), [
    ["detail", { effect: "fade", seconds: 0.2 }],
    ["detail", { effect: "slide", seconds: 1 }],
    ["detail", undefined],
    ["detail", undefined],
  ]);
});

test("動作のない所、上に重ねて開く、重ねた画面を閉じる、押した所と離した所の動作が違うときは、何も変えない", () => {
  assert.equal(press(list, undefined), list);
  for (const id of ["overlay", "close"]) assert.equal(press(list, id), list, id);
  for (const [down, up] of [["fade", "back"], ["fade", undefined], [undefined, "fade"]]) {
    const hand = pressing();
    hand.down(list, down);
    assert.equal(hand.up(list, up, 1), list, `${down} から ${up}`);
  }
});

test("動いている間に押し始めたら、着いてから離しても、何も起きない。着いたら、また押せる", () => {
  const hand = pressing();
  const moving = press(list, "fade", 1, hand);
  assert.equal(press(moving, "back", 1, hand), moving);
  hand.down(moving, "back");
  const there = arrived(moving, moving.move!);
  assert.deepEqual([there.screen, there.move, hand.up(there, "back", 1)], ["detail", undefined, there]);
  assert.equal(press(there, "back", 1, hand).screen, "list");
  assert.equal(arrived(moving, { effect: "fade", seconds: 0.2 }), moving, "やめた動きの終わりは、いまの動きを終わらせない");
});

test("続けて押した 1 回目で画面が替わったら、2 回目からは捨てる。替わらなければ、2 回目も使う", () => {
  const hand = pressing();
  const there = press(list, "instant", 1, hand);
  assert.deepEqual([press(there, "back", 2, hand), press(there, "back", 3, hand)], [there, there]);
  assert.equal(press(there, "back", 1, hand).screen, "list");
  press(list, undefined, 1, hand);
  assert.equal(press(list, "instant", 2, hand).screen, "detail");
});

test("「最初から」は、動きをやめて始めた画面に戻し、スクロール位置を先頭に戻す。版は変えない", () => {
  const moving = { ...press(list, "fade"), scrolled: { list: 30 } };
  assert.deepEqual(restarted(moving), list);
  assert.equal(restarted(moving).document, document);
});

test("読み込むと、見ていた画面とスクロール位置を残し、動きをやめる。画面がなければ始めた画面、それもなければ最初の画面に替える", () => {
  const moving = { ...press(list, "fade"), scrolled: { list: 30 } };
  const left = (elements: object) => {
    const { document: now, ...rest } = reloaded(moving, having(elements), "other");
    assert.deepEqual(now, having(elements));
    return rest;
  };
  const scrolled = { list: 30 };
  assert.deepEqual(left({ list: frame, detail: frame, other: frame }), { start: "list", screen: "detail", scrolled });
  assert.deepEqual(left({ list: frame, other: frame }), { start: "list", screen: "list", scrolled });
  assert.deepEqual(left({ detail: frame, other: frame }), { start: "other", screen: "detail", scrolled });
  assert.deepEqual(left({ list: {}, detail: {}, other: frame }), { start: "other", screen: "other", scrolled });
});

const scrollers: { [direction in Direction]: Scroller[] } = { vertical: [{ id: "inner", room: 50 }, { id: "outer", room: 100 }], horizontal: [{ id: "row", room: 40 }] };

function turned(events: [after: number, deltaX: number, deltaY: number][], from: Playing = list, zoom = 1, frames = scrollers) {
  const turn = wheeling();
  let now = 0;
  return events.reduce((playing, [after, deltaX, deltaY]) => turn(playing, { timeStamp: (now += after), deltaX, deltaY }, zoom, (direction) => frames[direction]), from).scrolled;
}

test("用意が済むまで何も替えない。用意の間に読み込み直すか終わったら、前の用意は、済んでも失敗しても使わない", async () => {
  const seen: string[] = [];
  const asked = () => {
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    return { leave: unlessReplaced(promise, (value) => seen.push(value), () => seen.push("失敗")), resolve, reject };
  };
  const [done, broken, last, failing] = [asked(), asked(), asked(), asked()];
  done.leave();
  broken.leave();
  await Promise.resolve();
  assert.deepEqual(seen, []);
  last.resolve("最後の版");
  done.resolve("前の版");
  broken.reject();
  failing.reject();
  await new Promise(setImmediate);
  assert.deepEqual(seen, ["最後の版", "失敗"]);
});

test("ホイールは、縦と横のうち大きいほうにだけ送る。画面を縮めて出していれば、その分だけ多く送る", () => {
  assert.deepEqual([turned([[0, 3, 10]]), turned([[0, -4, 10], [300, 10, 9]]), turned([[0, 0, 10]], list, 0.5)], [{ inner: 10 }, { inner: 10, row: 10 }, { inner: 20 }]);
});

test("端で止まる。戻すときは、止まった所から戻る", () => {
  assert.deepEqual([turned([[0, 0, 70], [10, 0, -20]]), turned([[0, 0, 20], [10, 0, -70]])], [{ inner: 30 }, { inner: 0 }]);
  assert.deepEqual(turned([[0, 0, -20]], { ...list, scrolled: { inner: 500 } }), { inner: 30 });
});

test("続けて届く間は、端に着いても始めのフレームを替えず、指が横にずれて戻っても同じフレームを送る。間が 200 ミリ秒を超えたら、次に手前のフレームを送る", () => {
  assert.deepEqual(turned([[0, 0, 60], [200, 0, 60], [200, 9, 0], [200, 0, 10]]), { inner: 50, row: 9 });
  assert.deepEqual(turned([[0, 0, 60], [201, 0, 60]]), { inner: 50, outer: 60 });
  assert.deepEqual(turned([[0, 0, 60], [201, 0, 60], [10, 0, -20]]), { inner: 50, outer: 40 });
  assert.deepEqual([turned([[0, 0, -5]]), turned([[0, 0, 5]], list, 1, { vertical: [], horizontal: [] })], [{}, {}], "送れるフレームがない");
});

test("動いている間と、前の画面から続く送りでは、スクロールしない。間が空いたら、次の画面を送る", () => {
  const turn = wheeling();
  const rollBy = (turn: ReturnType<typeof wheeling>) => (playing: Playing, timeStamp: number) => turn(playing, { timeStamp, deltaX: 0, deltaY: 10 }, 1, () => [{ id: playing.screen, room: 100 }]);
  const roll = rollBy(turn);
  const wheeled = (before: Playing, after: Playing) => {
    const roll = rollBy(wheeling());
    roll(before, 0);
    return roll(after, 100);
  };
  const rolled = roll(list, 0);
  const moving = press(rolled, "fade");
  assert.equal(roll(moving, 100), moving);
  const there = arrived(moving, moving.move!);
  assert.deepEqual([roll(there, 250).scrolled, roll(there, 600).scrolled], [{ list: 10 }, { list: 10, detail: 10 }]);
  const same = press(rolled, "back");
  assert.equal(wheeled(rolled, same), same, "同じ画面へ動いている間");
  const started = wheeling();
  const during = { timeStamp: 0, deltaX: 0, deltaY: 10 };
  started(moving, during, 1, () => []);
  assert.equal(started(there, { ...during, timeStamp: 100 }, 1, () => [{ id: "detail", room: 100 }]), there, "動いている間に始めた送りも、着いた画面に効かせない");
});

test("ほかの画面へ行って戻っても、フレームごとのスクロール位置を残す", () => {
  const rolled = { ...list, scrolled: { list: 30, row: 5 } };
  assert.deepEqual(press(press(rolled, "instant"), "back").scrolled, { list: 30, row: 5 });
});

test("フェードは、前の画面を消しながら次の画面を出す。スライドは、次の画面が右から入り、前の画面を左へ押し出す。どちらも、設定した時間で、始めと終わりをゆっくりにする", () => {
  const timing = (duration: number) => ({ duration, easing: "ease-in-out", fill: "both" });
  assert.deepEqual(motionOf({ effect: "fade", seconds: 0.2 }), { old: [{ opacity: 1 }, { opacity: 0 }], next: [{ opacity: 0 }, { opacity: 1 }], timing: timing(200) });
  assert.deepEqual(motionOf({ effect: "slide", seconds: 1 }), {
    timing: timing(1000),
    old: [{ transform: "none" }, { transform: "translateX(-100%)" }],
    next: [{ transform: "translateX(100%)" }, { transform: "none" }],
  });
});
