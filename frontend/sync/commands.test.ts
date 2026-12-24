import assert from "node:assert/strict";
import { test } from "node:test";
import { undoTarget } from "./commands.ts";

test("取り消しとやり直しは、入力欄に入力中なら入力欄に、それ以外ではファイルに行う", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, { type: "text" }), "text", command);
    for (const focused of [{ type: "radio" }, { type: "button" }, {}, null]) assert.equal(undoTarget(command, focused), "file", command);
  }
});

test("保存は、取り消しとして扱わない", () => {
  for (const command of ["save", "saveAs"]) assert.equal(undoTarget(command, { type: "text" }), undefined, command);
});
