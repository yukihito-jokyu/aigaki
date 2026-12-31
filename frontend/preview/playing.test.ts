import assert from "node:assert/strict";
import { test } from "node:test";
import type { Click, Contents } from "../render/document.ts";
import type { LaidOut } from "../render/layout.ts";
import { arrived, begun, drew, frontOf, isWaiting, motionIn, motionOf, type Playing, pressed, released, reloaded, restarted, unlessReplaced, wheeled, whenSlow } from "./playing.ts";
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
const list = drew(begun(document, "list"), "list");

const press = (playing: Playing, down: string | undefined, up = down) => released(pressed(playing, down), up);
const land = (playing: Playing) => arrived(playing, motionIn(playing)!);

test("押すと、設定した見せ方と時間で、移動先へ移る。即時は、時間を 0 秒にする", () => {
  const seen = (id: string) => [press(list, id).layers, motionIn(press(list, id))];
  assert.deepEqual(["fade", "slide", "instant", "soon"].map(seen), [
    [["detail"], { effect: "fade", seconds: 0.2 }],
    [["detail"], { effect: "slide", seconds: 1 }],
    [["detail"], { effect: "instant", seconds: 0 }],
    [["detail"], { effect: "fade", seconds: 0 }],
  ]);
});

test("動作のない所、上に重ねて開く、重ねた画面を閉じる、押した所と離した所の動作が違うときは、画面を替えない", () => {
  const stays = (down: string | undefined, up = down) => assert.deepEqual(press(list, down, up), pressed(list, down), `${down} から ${up}`);
  for (const id of [undefined, "overlay", "close"]) stays(id);
  stays("fade", "back");
  assert.deepEqual(released(pressed(list, "fade"), undefined), pressed(list, "fade"));
  assert.equal(released(list, "fade").move, undefined);
});

test("動いている間に押し始めたら、着いてから離しても、何も起きない。着いたら、すぐにまた押せる", () => {
  const moving = press(list, "fade");
  assert.equal(press(moving, "back"), moving);
  const there = land(pressed(moving, "back"));
  assert.deepEqual([there.phase, released(there, "back").layers], [{ is: "ready" }, ["detail"]]);
  assert.deepEqual(press(there, "back").layers, ["list"]);
  assert.equal(arrived(moving, { effect: "fade", seconds: 0.2 }), moving, "やめた動きの終わりは、いまの動きを終わらせない");
});

test("始めるときと移るときは、画面を画像まで描けるのを待つ。始めの画面を描くまでは、押せない。「最初から」と「読み込む」では待たない", () => {
  const starting = begun(document, "list");
  assert.deepEqual([isWaiting(starting), isWaiting(list), motionIn(press(starting, "fade"))], [true, false, undefined]);
  const moving = press(list, "fade");
  assert.deepEqual([moving, drew(moving, "list"), drew(moving, "detail")].map(isWaiting), [true, true, false]);
  assert.deepEqual([restarted(moving), reloaded(moving, document, "list"), land(moving)].map(isWaiting), [false, false, false]);
  assert.deepEqual([restarted(starting), reloaded(starting, document, "list")].map(isWaiting), [true, true], "まだ描いていない");
  assert.equal(drew(list, "list"), list, "描くたびに、画面を作り直さない");
});

test("画像を描けなくても、1 秒で待つのをやめる。先に描けたら、起こさない", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const seen: string[] = [];
  whenSlow(() => seen.push("遅い"));
  whenSlow(() => seen.push("描けた"))();
  t.mock.timers.tick(999);
  assert.deepEqual(seen, []);
  t.mock.timers.tick(1);
  assert.deepEqual(seen, ["遅い"]);
});

test("「最初から」は、動きをやめて始めた画面に戻し、スクロール位置を先頭に戻す。版は変えない", () => {
  const moving = { ...press(list, "fade"), scrolled: { list: { list: 30 } } };
  assert.deepEqual(restarted(moving), list);
  assert.equal(restarted(moving).document, document);
});

test("読み込むと、見ていた画面とスクロール位置を残し、動きをやめる。画面がなければ始めた画面、それもなければ最初の画面に替える", () => {
  const moving = { ...press(list, "fade"), scrolled: { list: { list: 30 } } };
  const left = (elements: object) => {
    const { document: now, start, layers, scrolled, phase } = reloaded(moving, having(elements), "other");
    assert.deepEqual([now, phase], [having(elements), { is: "ready" }]);
    return { start, layers, scrolled };
  };
  const scrolled = { list: { list: 30 } };
  assert.deepEqual(left({ list: frame, detail: frame, other: frame }), { start: "list", layers: ["detail"], scrolled });
  assert.deepEqual(left({ list: frame, other: frame }), { start: "list", layers: ["list"], scrolled });
  assert.deepEqual(left({ detail: frame, other: frame }), { start: "other", layers: ["detail"], scrolled });
  assert.deepEqual(left({ list: {}, detail: {}, other: frame }), { start: "other", layers: ["other"], scrolled });
});

test("読み込んだ版で、スクロールの向きが変わったフレームは、先頭に戻す", () => {
  const scrolls = (list: string | null, row: string) => having({ list: { frame: { mode: "", scroll: list } }, row: { frame: { mode: "", scroll: row } } });
  const rolled = { ...begun(scrolls("vertical", "horizontal"), "list"), scrolled: { list: { list: 30, row: 5 } } };
  assert.deepEqual([scrolls("horizontal", "horizontal"), scrolls(null, "horizontal"), scrolls("vertical", "vertical")].map((now) => reloaded(rolled, now, "list").scrolled.list), [{ row: 5 }, { row: 5 }, { list: 30 }]);
});

const scrollers: { [direction in Direction]: Scroller[] } = { vertical: [{ id: "inner", room: 50 }, { id: "outer", room: 100 }], horizontal: [{ id: "row", room: 40 }] };

function turned(events: [after: number, deltaX: number, deltaY: number][], from: Playing = list, zoom = 1, frames = scrollers) {
  let now = 0;
  return events.reduce((playing, [after, deltaX, deltaY]) => wheeled(playing, { timeStamp: (now += after), deltaX, deltaY }, zoom, (direction) => frames[direction]), from).scrolled[frontOf(from)] ?? {};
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
  assert.deepEqual(turned([[0, 0, -20]], { ...list, scrolled: { list: { inner: 500 } } }), { inner: 30 });
});

test("続けて届く間は、端に着いても始めのフレームを替えず、指が横にずれて戻っても同じフレームを送る。間が 200 ミリ秒を超えたら、次に手前のフレームを送る", () => {
  assert.deepEqual(turned([[0, 0, 60], [200, 0, 60], [200, 9, 0], [200, 0, 10]]), { inner: 50, row: 9 });
  assert.deepEqual(turned([[0, 0, 60], [201, 0, 60]]), { inner: 50, outer: 60 });
  assert.deepEqual(turned([[0, 0, 60], [201, 0, 60], [10, 0, -20]]), { inner: 50, outer: 40 });
  assert.deepEqual([turned([[0, 0, -5]]), turned([[0, 0, 5]], list, 1, { vertical: [], horizontal: [] })], [{}, {}], "送れるフレームがない");
});

const roll = (playing: Playing, timeStamp: number) => wheeled(playing, { timeStamp, deltaX: 0, deltaY: 10 }, 1, () => [{ id: frontOf(playing), room: 100 }]);

test("動いている間と、前の画面から続く送りでは、スクロールしない。間が空いたら、次の画面を送る", () => {
  const moving = press(roll(list, 0), "fade");
  const during = roll(moving, 100);
  assert.deepEqual(during.scrolled, { list: { list: 10 } });
  const there = land(during);
  const still = roll(there, 250);
  assert.deepEqual([still.scrolled, roll(still, 451).scrolled], [{ list: { list: 10 } }, { list: { list: 10 }, detail: { detail: 10 } }]);
  assert.deepEqual(roll(press(roll(list, 0), "back"), 100).scrolled, { list: { list: 10 } }, "同じ画面へ動いている間");
  const started = roll(press(list, "back"), 0);
  assert.deepEqual(roll(land(started), 100).scrolled, {}, "動いている間に始めた送りも、着いた画面に効かせない");
});

test("送っている途中で「最初から」を押したら、間が空くまで、続きの送りを効かせない", () => {
  const again = restarted(roll(list, 0));
  const still = roll(again, 100);
  assert.deepEqual([still.scrolled, roll(still, 300).scrolled, roll(still, 301).scrolled], [{}, {}, { list: { list: 10 } }]);
});

test("ほかの画面へ行って戻っても、フレームごとのスクロール位置を残す", () => {
  const rolled = { ...list, scrolled: { list: { list: 30, row: 5 } } };
  assert.deepEqual(press(land(press(rolled, "instant")), "back").scrolled, { list: { list: 30, row: 5 } });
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
