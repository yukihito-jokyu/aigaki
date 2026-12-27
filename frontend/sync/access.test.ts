import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedNow, fileAccess, fileLabel, firstPress, levelLabel, type Permission, placeNames, whenAnswerable } from "./access.ts";

const permission = (source: string, fileId: string, level: string): Permission => ({
  source,
  product: source,
  file: { id: fileId, name: "注文画面" },
  place: ["オンラインストア", "購入手続き"],
  level,
});

const label = (...decided: Permission[]) => fileAccess({ questions: null, decided, sequence: 0 }, "a");

test("編集画面には、開いているファイルを使える AI の件数と、できることを出す", () => {
  assert.equal(label(permission("codex", "a", "editable"), permission("claude", "b", "editable")), "AI 1件が編集可");
  assert.equal(label(permission("codex", "a", "editable"), permission("claude", "a", "editable")), "AI 2件が編集可");
  assert.equal(label(permission("codex", "a", "readOnly")), "AI 1件が閲覧のみ");
  assert.equal(label(permission("codex", "a", "readOnly"), permission("claude", "a", "editable")), "AI 1件が編集可、1件が閲覧のみ");
  assert.equal(label(permission("codex", "a", "denied"), permission("claude", "b", "editable")), undefined);
  assert.equal(fileAccess({ questions: null, decided: null, sequence: 0 }, "a"), undefined);
});

test("確認が出てから 0.5 秒は、答えを受け付けない", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let ready = 0;
  whenAnswerable(() => ready++);
  t.mock.timers.tick(499);
  assert.equal(ready, 0);
  t.mock.timers.tick(1);
  assert.equal(ready, 1);
  whenAnswerable(() => ready++)();
  t.mock.timers.tick(500);
  assert.equal(ready, 1);
});

test("打っている間は、最後のキーから 0.5 秒たつまで、答えを受け付けない。受け付けた後に打っても、もう一度は知らせない", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let ready = 0;
  const typed = new EventTarget();
  const type = () => typed.dispatchEvent(new Event("keydown"));
  whenAnswerable(() => ready++, typed);
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(499);
    assert.equal(ready, 0);
    type();
  }
  t.mock.timers.tick(500);
  assert.equal(ready, 1);
  type();
  t.mock.timers.tick(500);
  assert.equal(ready, 1);
  whenAnswerable(() => ready++, typed)();
  type();
  t.mock.timers.tick(500);
  assert.equal(ready, 1, "閉じた後");
});

test("「解除」は、続けて押した 2 回目から受け付けない", () => {
  assert.deepEqual([0, 1, 2, 3].map((detail) => firstPress({ detail })), [true, true, false, false]);
});

test("「許可しました」は、いまの許可から出す", () => {
  const answered = permission("codex", "a", "");
  const now = (...decided: Permission[]) => allowedNow({ questions: null, decided, sequence: 0 }, answered);
  const renamed = { ...permission("codex", "a", "readOnly"), file: { id: "a", name: "支払画面" } };
  assert.equal(now(permission("claude", "a", "editable"), permission("codex", "b", "editable"), renamed), renamed);
  assert.equal(now(permission("claude", "a", "editable"), permission("codex", "b", "editable")), undefined);
  assert.equal(now(permission("codex", "a", "denied")), undefined);
  assert.equal(allowedNow({ questions: null, decided: [renamed], sequence: 0 }), undefined);
  assert.equal(allowedNow({ questions: null, decided: null, sequence: 0 }, answered), undefined);
});

test("一覧の操作の名前には、ファイルの名前と場所を入れる", () => {
  assert.equal(fileLabel(permission("codex", "a", "editable")), "「注文画面」（オンラインストア、購入手続き）");
});

test("できることは、3 つの言葉のどれかで出す", () => {
  const labels = ["editable", "readOnly", "denied"].map((level) => levelLabel(permission("codex", "a", level)));
  assert.deepEqual(labels, ["編集可", "閲覧のみ", "許可しない"]);
});

test("確認には、プロジェクトとフォルダの名前を順に出し、置き先がなければ、わからないと出す", () => {
  const names = (place: string[] | null) => placeNames({ ...permission("codex", "a", ""), place });
  assert.deepEqual(names(["オンラインストア", "購入/手続き"]), ["オンラインストア", "購入/手続き"]);
  assert.deepEqual(names(null), ["置き場所のわからないファイルです。"]);
});
