import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOfKey, elementCommand, endsPreview, followConversion, leaveDraft, leavesPen, toolCommand, undoInField, undoTarget } from "./commands.ts";

const textarea = { matches: (selector: string) => /(^|, )textarea/.test(selector) };
const focused = (type: "button" | "text" | "radio") => ({
  matches: (selector: string) => selector.startsWith("input") && type !== "button" && !selector.includes(`:not([type=${type}])`),
});

const page = (type?: Parameters<typeof focused>[0]) => ({ activeElement: type ? focused(type) : null, querySelector: () => null, getSelection: () => null });

test("取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, focused("text")), "text", command);
    assert.equal(undoTarget(command, textarea), "text", command);
    assert.equal(undoTarget(command, focused("radio")), "file", command);
    assert.equal(undoTarget(command, focused("button")), "file", command);
    assert.equal(undoTarget(command, null), "file", command);
  }
});

test("保存は、取り消しとして扱わない", () => {
  for (const command of ["save", "saveAs"]) assert.equal(undoTarget(command, focused("text")), undefined, command);
});

test("複製、コピー、貼り付け、削除、グループ化、解除は、文字の入力欄に入力中なら要素に行わない", () => {
  for (const command of ["duplicate", "copy", "paste", "delete", "group", "ungroup"]) {
    assert.equal(elementCommand(command, page("text")), undefined, command);
    assert.equal(elementCommand(command, { ...page(), activeElement: textarea }), undefined, command);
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

test("⌘C でコピー、⌘V で貼り付ける。大文字でも同じにし、⌘ を押していないときと、ほかの修飾キーも押しているときは効かせない。ツールは替えない", () => {
  const key = (key: string, held = {}) => commandOfKey({ key, metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, ...held });
  assert.deepEqual(["c", "v", "C", "V", "x", "d", "r", "Backspace"].map((name) => key(name)), ["copy", "paste", "copy", "paste", undefined, undefined, undefined, undefined]);
  for (const held of [{ metaKey: false }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }]) assert.deepEqual([key("c", held), key("v", held)], [undefined, undefined], JSON.stringify(held));
  assert.deepEqual([toolCommand("copy", page()), toolCommand("paste", page())], [undefined, undefined]);
});

test("画面の文字を選んでいる間の ⌘C は、文字のコピーに任せる。貼り付けと、文字を選んでいないときの ⌘C は、要素に行う", () => {
  const selecting = (type: string) => ({ ...page(), getSelection: () => ({ type }) });
  assert.deepEqual(["Range", "Caret", "None"].map((type) => elementCommand("copy", selecting(type))), [undefined, "copy", "copy"]);
  assert.deepEqual([elementCommand("paste", selecting("Range")), toolCommand("copy", selecting("Range"))], ["paste", undefined]);
});

test("R、O、L で図形のツールを選ぶ。大文字でも選び、修飾キーを押しているときと、文字の入力欄に入力中は選ばない", () => {
  const key = (key: string, on = page(), held = {}) =>
    toolCommand(commandOfKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held }), on);
  assert.deepEqual(["r", "o", "l", "R", "p", "Backspace"].map((name) => key(name)), ["rectangle", "ellipse", "line", "rectangle", undefined, undefined]);
  for (const name of ["r", "o", "l"]) {
    assert.equal(key(name, page("text")), undefined, name);
    assert.ok(key(name, page("radio")) && key(name, page("button")), name);
    for (const held of ["metaKey", "ctrlKey", "altKey", "shiftKey"]) assert.equal(key(name, page(), { [held]: true }), undefined, `${held} と ${name}`);
  }
});

test("ペンの Escape と Enter は、押したままの繰り返し、変換中、文字の入力欄に入力中、修飾キーを押しているとき、メニューが開いているとき、ほかの画面が受け取ったときには効かせない。Enter は、ボタンの上でも効かせない", () => {
  const body = { matches: (selector: string) => selector === "body" };
  const leaves = (key: string, on: Parameters<typeof leavesPen>[1], more = {}, menu = false) =>
    leavesPen({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, keyCode: 0, isComposing: false, defaultPrevented: false, repeat: false, ...more }, on, menu);
  assert.deepEqual(["Escape", "Enter", "a"].map((key) => leaves(key, body)), [true, true, false]);
  assert.deepEqual(["Escape", "Enter"].map((key) => leaves(key, null)), [true, true]);
  assert.deepEqual(["Escape", "Enter"].map((key) => leaves(key, focused("button"))), [true, false]);
  assert.deepEqual(["Escape", "Enter"].map((key) => leaves(key, body, {}, true)), [false, false]);
  for (const key of ["Escape", "Enter"]) {
    for (const field of [focused("text"), textarea]) assert.equal(leaves(key, field), false, key);
    for (const more of [{ repeat: true }, { keyCode: 229 }, { isComposing: true }, { defaultPrevented: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }]) assert.equal(leaves(key, body, more), false, `${key} ${JSON.stringify(more)}`);
  }
});

test("Escape でプレビューを終わる。押したままの繰り返し、変換中、修飾キーを押しているとき、ほかの画面が受け取ったときと、ほかのキーでは終わらない", () => {
  const ends = (key: string, more = {}) => endsPreview({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, keyCode: 0, isComposing: false, defaultPrevented: false, repeat: false, ...more });
  assert.deepEqual(["Escape", "Enter", "a"].map((key) => ends(key)), [true, false, false]);
  for (const more of [{ repeat: true }, { keyCode: 229 }, { isComposing: true }, { defaultPrevented: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }]) assert.equal(ends("Escape", more), false, JSON.stringify(more));
});

test("画面の上にダイアログが出ている間は、ファイルを取り消さない。ダイアログの入力欄は取り消す", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, focused("button"), true), undefined, command);
    assert.equal(undoTarget(command, null, true), undefined, command);
    assert.equal(undoTarget(command, focused("text"), true), "text", command);
  }
});

// WebKit と同じく、履歴はページに 1 つで、戻す欄に beforeinput を送ってから焦点を移す。中止された変更も、逆の操作で戻せる側に移す。画面から外した欄の入力も履歴に残り、beforeinput はページに届かない。
function openPage() {
  type Field = { value: string };
  type Edit = { field: Field; at: number; text: string };
  const removed = new Set<Field>();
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
      if (!removed.has(field) && !page.dispatchEvent(event)) return true;
      field.value = field.value.slice(0, at) + (command === "undo" ? field.value.slice(at + text.length) : text + field.value.slice(at));
      if (!removed.has(field)) focus(field);
      return true;
    },
  });
  const focus = (field: Field) => {
    page.activeElement = field as unknown as Element;
  };
  const detach = (field: Field) => removed.add(field);
  const type = (field: Field, text: string) => {
    focus(field);
    history.undo.push({ field, at: field.value.length, text });
    history.redo = [];
    field.value += text;
  };
  return { page, focus, type, detach };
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

test("画面から外した欄の入力が履歴に残っていても、いまの欄の入力を 1 回でやり直せる", () => {
  const { page, type, detach } = openPage();
  const finished = { value: "" };
  const field = { value: "" };
  type(finished, "あ");
  detach(finished);
  type(field, "い");

  const after = (command: string) => {
    undoInField(command, page);
    return field.value;
  };
  assert.deepEqual([after("undo"), after("undo"), after("redo")], ["", "", "い"]);
});

test("変換中かどうかは、変換の始まりから、終わるか欄を離れるまでとする", () => {
  const page = new EventTarget();
  const converting = followConversion(page);
  const after = (type: string) => page.dispatchEvent(new Event(type)) && converting();
  assert.equal(converting(), false);
  assert.deepEqual([after("compositionstart"), after("compositionend")], [true, false]);
  assert.deepEqual([after("compositionstart"), after("focusout")], [true, false], "変換の途中で欄を離れた");
});

test("編集画面の値を確定するとき、入力中の欄からは焦点を外し、手前のダイアログの欄と、書体を探す欄には残す", () => {
  const left = (type: "button" | "text", place?: "dialog *" | "[role=combobox]") => {
    let done = false;
    const matches = (selector: string) => (place && selector.includes(place)) || focused(type).matches(selector);
    leaveDraft({ matches, blur: () => (done = true) });
    return done;
  };
  assert.deepEqual([left("text"), left("text", "dialog *"), left("text", "[role=combobox]"), left("button")], [true, false, false, false]);
});
