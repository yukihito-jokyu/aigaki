import assert from "node:assert/strict";
import { test } from "node:test";
import { failureReason, failureToShow, indexWrites, lastCopied, lastSaved, lostByQuitting, modalToShow, recoveryReason, type Save, saveLabel } from "./saves.ts";

const save = (changed: Partial<Save>): Save => ({
  document: { id: "a", name: "注文画面" },
  revision: 43,
  saved: 43,
  state: "idle",
  alert: 0,
  reason: "",
  savedAt: 0,
  stoppedQuit: false,
  copiedAt: 0,
  copyFailed: false,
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

test("索引を読み直す合図は、一覧での変更か、ファイルの保存が終わると変わる", () => {
  const before = indexWrites(0, [save({})]);
  assert.equal(indexWrites(0, [save({ revision: 44, state: "saving" })]), before);
  assert.notEqual(indexWrites(0, [save({ revision: 44, saved: 44 })]), before);
  assert.notEqual(indexWrites(1, [save({})]), before);
});

test("知らせる失敗は、まだ見ていないものを古い順に 1 つずつ選ぶ", () => {
  const files = [save({}), save({ state: "failed", alert: 9 }), save({ state: "failed", alert: 5 })];
  assert.equal(failureToShow(files, [])?.alert, 5);
  assert.equal(failureToShow(files, [5])?.alert, 9);
  assert.equal(failureToShow(files, [5, 9]), undefined);
});

test("保存失敗を押すと、見た後の失敗でも、そのファイルを知らせる", () => {
  const named = (id: string, alert: number) => save({ document: { id, name: id }, alert });
  const files = [named("保存済み", 0), named("古い", 5), named("新しい", 9)];
  assert.equal(failureToShow(files, [5, 9], "古い")?.alert, 5);
  assert.equal(failureToShow(files, [], "新しい")?.alert, 9);
  assert.equal(failureToShow(files, [5], "保存済み")?.alert, 9);
  assert.equal(failureToShow(files, [5, 9], "保存済み"), undefined);
});

test("保存失敗を押して開いた画面に答えても、まだ見ていない失敗は、番号が小さくても知らせる", () => {
  const named = (id: string, alert: number) => save({ document: { id, name: id }, alert });
  assert.equal(failureToShow([named("残り", 20), named("開いている", 22)], [15], "開いている")?.alert, 22);
  assert.equal(failureToShow([named("残り", 20), named("開いている", 0)], [15, 22])?.alert, 20);
});

test("別名で保存、名前の入力、削除の確認の間は、保存失敗を重ねず、復旧の提案は最後に出す", () => {
  const none = { copying: false, naming: false, asking: false, failure: false, unsaved: false };
  const waiting = { ...none, failure: true, unsaved: true };
  assert.equal(modalToShow({ ...waiting, copying: true }), "copying");
  assert.equal(modalToShow({ ...waiting, naming: true }), "naming");
  assert.equal(modalToShow({ ...waiting, asking: true }), "asking");
  assert.equal(modalToShow(waiting), "failure");
  assert.equal(modalToShow({ ...none, unsaved: true }), "unsaved");
  assert.equal(modalToShow(none), undefined);
});

test("保存できない理由は、見分けられたものだけを書く", () => {
  assert.equal(failureReason(save({ reason: "space" })), "Macの空き容量が足りません。");
  assert.equal(failureReason(save({ reason: "permission" })), "保存先を使う権限がありません。");
  assert.equal(failureReason(save({ reason: "unknown" })), "原因を特定できませんでした。");
});

test("最後に保存できた日時は、今日なら日付を書かず、別の年なら年も書く", () => {
  const now = new Date(2026, 0, 2, 9, 0);
  const at = (...date: [number, number, number, number, number]) =>
    lastSaved(save({ savedAt: new Date(...date).getTime() }), now);
  assert.equal(at(2026, 0, 2, 8, 5), "今日 8:05");
  assert.equal(at(2026, 0, 1, 23, 59), "1月1日 23:59");
  assert.equal(at(2025, 11, 18, 14, 32), "2025年12月18日 14:32");
  assert.equal(lastSaved(save({}), now), "確かめられません");
});

test("復元の案内は、元のファイルがコピーより後に保存されていれば、保存が終わらなかったと書かない", () => {
  const copiedAt = new Date(2026, 11, 28, 11, 32, 10).getTime();
  const offered = (savedAt: number) => recoveryReason({ name: "旅のしおり", savedAt, copiedAt });
  const older = { reason: "「旅のしおり」は前回、保存が終わる前に閉じられました。", newer: "copied" };
  assert.deepEqual(offered(copiedAt - 141), older);
  assert.deepEqual(offered(0), older);
  assert.deepEqual(offered(copiedAt + 141), {
    reason: "「旅のしおり」は、この編集の後にも保存されています。",
    newer: "saved",
  });
});

test("保存せずに終了は、終了を止めた失敗があるときだけ、失うファイルをすべて挙げて出す", () => {
  const files = [save({}), save({ state: "failed", alert: 9 }), save({ state: "saving", alert: 3 })];
  const lost = (...more: Save[]) => lostByQuitting([...files, ...more]).map(({ alert }) => alert);
  assert.deepEqual(lost(), []);
  assert.deepEqual(lost(save({ state: "failed", alert: 4, stoppedQuit: true })), [9, 3, 4]);
});

test("復旧用のコピーは、作った日時、作れなかったこと、まだ作っていないことを分けて書く", () => {
  const now = new Date(2026, 11, 24, 15, 0);
  const copiedAt = new Date(2026, 11, 24, 14, 41).getTime();
  assert.equal(lastCopied(save({ copiedAt }), now), "今日 14:41");
  assert.equal(lastCopied(save({ copiedAt, copyFailed: true }), now), "作成できません");
  assert.equal(lastCopied(save({ copyFailed: true }), now), "作成できません");
  assert.equal(lastCopied(save({}), now), "作成中");
});
