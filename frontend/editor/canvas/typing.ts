import type { Point } from "../../render/paragraph.ts";
import type { Rect } from "../../render/scene.ts";

export type Typed = { text: string; anchor: number; focus: number; marked?: { from: number; to: number } };

export type Look = Rect & { fontSize: number; lineHeight: number; align: string; wraps: boolean };

type Handlers = { onType: (typed: Typed) => void; onKey: (event: KeyboardEvent) => void; onLeave: () => void };

export type Field = ReturnType<typeof openField>;

const SHARED = {
  position: "fixed",
  margin: "0",
  padding: "0",
  border: "0",
  opacity: "0",
  fontFamily: "inherit",
  pointerEvents: "none",
  overflow: "hidden",
  overflowWrap: "anywhere",
  resize: "none",
} as const;

export function openField(host: HTMLElement, text: string, { onType, onKey, onLeave }: Handlers) {
  const field = document.createElement("textarea");
  const mirror = document.createElement("div");
  field.value = text;
  field.lang = "ja";
  field.spellcheck = false;
  field.setAttribute("autocorrect", "off");
  field.setAttribute("aria-label", "文字の内容");
  mirror.setAttribute("aria-hidden", "true");
  for (const element of [mirror, field]) Object.assign(element.style, SHARED);
  host.append(mirror, field);

  const closing = new AbortController();
  let marked: Typed["marked"];
  const typed = (): Typed => {
    const { value, selectionStart, selectionEnd, selectionDirection } = field;
    const [anchor, focus] = selectionDirection === "backward" ? [selectionEnd, selectionStart] : [selectionStart, selectionEnd];
    return { text: value, anchor, focus, marked };
  };
  const tell = () => onType(typed());
  const on = <E extends Event>(target: EventTarget, type: string, handle: (event: E) => void) =>
    target.addEventListener(type, (event) => handle(event as E), { signal: closing.signal });

  on(field, "compositionstart", () => {
    marked = { from: field.selectionStart, to: field.selectionStart };
  });
  on<CompositionEvent>(field, "compositionupdate", ({ data }) => {
    if (marked) marked = { from: marked.from, to: marked.from + data.length };
  });
  on(field, "compositionend", () => {
    marked = undefined;
    tell();
  });
  on(field, "input", tell);
  on(document, "selectionchange", tell);
  on(field, "keydown", onKey);
  on(field, "blur", () => {
    if (document.activeElement !== field) onLeave();
  });

  return {
    typed,
    focus: () => field.focus({ preventScroll: true }),
    select(anchor: number, focus: number) {
      field.setSelectionRange(Math.min(anchor, focus), Math.max(anchor, focus), focus < anchor ? "backward" : "forward");
      tell();
    },
    follow({ x, y, width, height, fontSize, lineHeight, align, wraps }: Look, caret: Point) {
      const { value, selectionEnd } = field;
      for (const { style } of [mirror, field]) {
        Object.assign(style, {
          left: `${x}px`,
          top: `${y}px`,
          width: `${width}px`,
          fontSize: `${fontSize}px`,
          lineHeight: `${lineHeight}px`,
          textAlign: align || "left",
          whiteSpace: wraps ? "pre-wrap" : "pre",
          transform: "",
        });
      }
      field.style.height = `${height}px`;
      mirror.textContent = `${value}\u200b`;
      const at = marked?.from ?? selectionEnd;
      const range = document.createRange();
      range.setStart(mirror.firstChild!, at);
      range.setEnd(mirror.firstChild!, at + 1);
      const { left, top } = [...range.getClientRects()].at(-1) ?? mirror.getBoundingClientRect();
      field.style.transform = `translate(${caret.x - left + field.scrollLeft}px, ${caret.y - top + field.scrollTop}px)`;
    },
    close(): string {
      const { value } = field;
      closing.abort();
      field.blur();
      field.remove();
      mirror.remove();
      return value;
    },
  };
}
