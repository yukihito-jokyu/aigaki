import assert from "node:assert/strict";
import { test } from "node:test";
import { undoTarget } from "./commands.ts";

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

test("画面の上にダイアログが出ている間は、ファイルを取り消さない。ダイアログの入力欄は取り消す", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, focused("button"), true), undefined, command);
    assert.equal(undoTarget(command, null, true), undefined, command);
    assert.equal(undoTarget(command, focused("text"), true), "text", command);
  }
});
