import assert from "node:assert/strict";
import { test } from "node:test";
import { lostByQuitting, nextFailure, type Save, saveLabel } from "./saves.ts";

const save = (changed: Partial<Save>): Save => ({
  document: { id: "a", name: "注文画面" },
  revision: 43,
  saved: 43,
  state: "idle",
  alert: 0,
  stoppedQuit: false,
  ...changed,
});

test("ファイル名の横には、4 つの状態のどれかを出す", () => {
  assert.equal(saveLabel(save({}), 43), "保存済み");
  assert.equal(saveLabel(save({ saved: 42 }), 43), "未保存");
  assert.equal(saveLabel(save({ saved: 42, state: "saving" }), 43), "保存中");
  assert.equal(saveLabel(save({ saved: 42, state: "failed" }), 43), "保存失敗");
});

test("文書か保存の状態のどちらかが古いままでも、保存済みと出さない", () => {
  assert.equal(saveLabel(save({ revision: 42, saved: 42 }), 43), "未保存");
  assert.equal(saveLabel(save({ revision: 43, saved: 42 }), 42), "未保存");
  assert.equal(saveLabel(save({ revision: 43, saved: 43 }), 42), "未保存");
});

test("知らせる失敗は、まだ見ていないものを古い順に 1 つずつ選ぶ", () => {
  const files = [save({}), save({ state: "failed", alert: 9 }), save({ state: "failed", alert: 5 })];
  assert.equal(nextFailure(files, 0)?.alert, 5);
  assert.equal(nextFailure(files, 5)?.alert, 9);
  assert.equal(nextFailure(files, 9), undefined);
});

test("保存せずに終了は、終了を止めた失敗があるときだけ、失うファイルをすべて挙げて出す", () => {
  const files = [save({}), save({ state: "failed", alert: 9 }), save({ state: "saving", alert: 3 })];
  const lost = (...more: Save[]) => lostByQuitting([...files, ...more]).map(({ alert }) => alert);
  assert.deepEqual(lost(), []);
  assert.deepEqual(lost(save({ state: "failed", alert: 4, stoppedQuit: true })), [9, 3, 4]);
});
