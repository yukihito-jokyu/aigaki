import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOfKey, elementCommand, toolCommand, undoInField, undoTarget } from "./commands.ts";

const focused = (type: "button" | "text" | "radio") => ({
  matches: (selector: string) => selector.startsWith("input") && type !== "button" && !selector.includes(`:not([type=${type}])`),
});

const page = (type?: Parameters<typeof focused>[0]) => ({ activeElement: type ? focused(type) : null, querySelector: () => null });

test("取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, focused("text")), "text", command);
    assert.equal(undoTarget(command, focused("radio")), "file", command);
    assert.equal(undoTarget(command, focused("button")), "file", command);
    assert.equal(undoTarget(command, null), "file", command);
  }
});

test("保存は、取り消しとして扱わない", () => {
  for (const command of ["save", "saveAs"]) assert.equal(undoTarget(command, focused("text")), undefined, command);
});

test("複製、削除、グループ化、解除は、文字の入力欄に入力中なら要素に行わない", () => {
  for (const command of ["duplicate", "delete", "group", "ungroup"]) {
    assert.equal(elementCommand(command, page("text")), undefined, command);
    assert.equal(elementCommand(command, page("radio")), command);
    assert.equal(elementCommand(command, page("button")), command);
    assert.equal(elementCommand(command, page()), command);
  }
  for (const command of ["undo", "save", "confirm", undefined]) assert.equal(elementCommand(command, page()), undefined, command);
});

test("削除のキーは、修飾キーなしの delete だけにする", () => {
  const key = (key: string, held = {}) => commandOfKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held });
  assert.deepEqual([key("Backspace"), key("Delete"), key("d"), key("Enter")], ["delete", "delete", undefined, undefined]);
  for (const held of ["metaKey", "ctrlKey", "altKey", "shiftKey"]) assert.equal(key("Backspace", { [held]: true }), undefined, held);
});

test("R、O、L で図形のツールを選ぶ。大文字でも選び、修飾キーを押しているときと、文字の入力欄に入力中は選ばない", () => {
  const key = (key: string, on = page(), held = {}) =>
    toolCommand(commandOfKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held }), on, true);
  assert.deepEqual(["r", "o", "l", "R", "p", "Backspace"].map((name) => key(name)), ["rectangle", "ellipse", "line", "rectangle", undefined, undefined]);
  assert.equal(toolCommand("rectangle", page(), false), undefined, "確認の画面が出ているとき");
  for (const name of ["r", "o", "l"]) {
    assert.equal(key(name, page("text")), undefined, name);
    assert.ok(key(name, page("radio")) && key(name, page("button")), name);
    for (const held of ["metaKey", "ctrlKey", "altKey", "shiftKey"]) assert.equal(key(name, page(), { [held]: true }), undefined, `${held} と ${name}`);
  }
});

test("画面の上にダイアログが出ている間は、ファイルを取り消さない。ダイアログの入力欄は取り消す", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, focused("button"), true), undefined, command);
    assert.equal(undoTarget(command, null, true), undefined, command);
    assert.equal(undoTarget(command, focused("text"), true), "text", command);
  }
});

// WebKit と同じく、履歴はページに 1 つで、戻す欄に beforeinput を送ってから焦点を移す。中止された変更も、逆の操作で戻せる側に移す。
function openPage() {
  type Field = { value: string };
  type Edit = { field: Field; at: number; text: string };
  const history = { undo: [] as Edit[], redo: [] as Edit[] };
  const page = Object.assign(new EventTarget(), {
    activeElement: null as Element | null,
    execCommand(command: string) {
      const [from, to] = command === "undo" ? [history.undo, history.redo] : [history.redo, history.undo];
      const edit = from.pop();
      if (!edit) return false;
      to.push(edit);
      const { field, at, text } = edit;
      const event = Object.defineProperty(new Event("beforeinput", { cancelable: true }), "target", { value: field });
      if (!page.dispatchEvent(event)) return true;
      field.value = field.value.slice(0, at) + (command === "undo" ? field.value.slice(at + text.length) : text + field.value.slice(at));
      focus(field);
      return true;
    },
  });
  const focus = (field: Field) => {
    page.activeElement = field as unknown as Element;
  };
  const type = (field: Field, text: string) => {
    focus(field);
    history.undo.push({ field, at: field.value.length, text });
    history.redo = [];
    field.value += text;
  };
  return { page, focus, type };
}

test("入力欄の取り消しとやり直しは、いまの欄の入力だけを戻す", () => {
  const { page, focus, type } = openPage();
  const width = { value: "3" };
  const name = { value: "画面" };
  type(width, "20");
  type(name, "1");
  const after = (command: string) => {
    const focused = page.activeElement;
    undoInField(command, page);
    assert.equal(page.activeElement, focused, "取り消しかやり直しで、別の欄に移った");
    return [width.value, name.value];
  };

  assert.deepEqual(after("undo"), ["320", "画面"]);
  assert.deepEqual(after("undo"), ["320", "画面"], "いまの欄に取り消すものがないときに、別の欄を戻した");
  assert.deepEqual(after("redo"), ["320", "画面1"]);

  after("undo");
  focus(width);
  assert.deepEqual(after("redo"), ["320", "画面"], "いまの欄にやり直すものがないときに、別の欄をやり直した");
  assert.deepEqual(after("undo"), ["3", "画面"]);
});

test("別の欄で取り消しかやり直しを止めても、もとの欄に戻れば、入力した順に取り消してやり直せる", () => {
  const { page, focus, type } = openPage();
  const name = { value: "画面" };
  const width = { value: "320" };
  type(name, "1");
  type(name, "a");

  focus(width);
  undoInField("undo", page);
  focus(name);
  undoInField("redo", page);
  assert.equal(name.value, "画面1a", "止めた取り消しが、済んだものとして履歴に残った");
  undoInField("undo", page);
  assert.equal(name.value, "画面1");

  focus(width);
  undoInField("redo", page);
  focus(name);
  undoInField("undo", page);
  assert.equal(name.value, "画面", "止めたやり直しが、済んだものとして履歴に残った");
});
