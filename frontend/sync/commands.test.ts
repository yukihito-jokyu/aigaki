import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOfKey, elementCommand, toolCommand, undoTarget } from "./commands.ts";

const focused = (type: "button" | "text" | "color") => ({
  matches: (selector: string) => selector.startsWith("input") && type !== "button" && !selector.includes(`:not([type=${type}])`),
});

test("取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, focused("text")), "text", command);
    assert.equal(undoTarget(command, focused("color")), "file", command);
    assert.equal(undoTarget(command, focused("button")), "file", command);
    assert.equal(undoTarget(command, null), "file", command);
  }
});

test("保存は、取り消しとして扱わない", () => {
  for (const command of ["save", "saveAs"]) assert.equal(undoTarget(command, focused("text")), undefined, command);
});

test("複製と削除は、文字の入力欄に入力中なら要素に行わない", () => {
  for (const command of ["duplicate", "delete"]) {
    assert.equal(elementCommand(command, focused("text")), undefined, command);
    assert.equal(elementCommand(command, focused("color")), command);
    assert.equal(elementCommand(command, focused("button")), command);
    assert.equal(elementCommand(command, null), command);
  }
  for (const command of ["undo", "save", "confirm", undefined]) assert.equal(elementCommand(command, null), undefined, command);
});

test("削除のキーは、修飾キーなしの delete だけにする", () => {
  const key = (key: string, held = {}) => commandOfKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held });
  assert.deepEqual([key("Backspace"), key("Delete"), key("d"), key("Enter")], ["delete", "delete", undefined, undefined]);
  for (const held of ["metaKey", "ctrlKey", "altKey", "shiftKey"]) assert.equal(key("Backspace", { [held]: true }), undefined, held);
});

test("R、O、L で図形のツールを選ぶ。大文字でも選び、修飾キーを押しているときと、文字の入力欄に入力中は選ばない", () => {
  const key = (key: string, on: Parameters<typeof toolCommand>[1] = null, held = {}) =>
    toolCommand(commandOfKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held }), on, true);
  assert.deepEqual(["r", "o", "l", "R", "p", "Backspace"].map((name) => key(name)), ["rectangle", "ellipse", "line", "rectangle", undefined, undefined]);
  assert.equal(toolCommand("rectangle", null, false), undefined, "確認の画面が出ているとき");
  for (const name of ["r", "o", "l"]) {
    assert.equal(key(name, focused("text")), undefined, name);
    assert.ok(key(name, focused("color")) && key(name, focused("button")), name);
    for (const held of ["metaKey", "ctrlKey", "altKey", "shiftKey"]) assert.equal(key(name, null, { [held]: true }), undefined, `${held} と ${name}`);
  }
});
