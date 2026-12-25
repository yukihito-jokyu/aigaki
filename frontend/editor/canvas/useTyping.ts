import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Contents } from "../../render/document.ts";
import { type Engine, layOut, linesOf } from "../../render/paragraph.ts";
import { type Rect, resolve, textsIn } from "../../render/scene.ts";
import type { Editing } from "../../sync/editing.ts";
import { contains, type Point } from "../tools/selection.ts";
import { finishing, type Writing, withWriting } from "../tools/texts.ts";
import { converting, ENDING_KEYS, moveOf } from "./caret.ts";
import { type Field, openField, type Typed } from "./typing.ts";
import type { View } from "./view.ts";

type Open = { writing: Writing; typed?: Typed; upstream: boolean };

export type Marks = { caret: Rect; selection: Rect[]; underline: Rect[] };

export function useTyping(host: { current: HTMLElement | null }, engine: Engine | undefined, document: Contents, view: View | undefined, edits: Editing, onWrite: (writing: Writing) => Promise<void>) {
  const [open, setOpen] = useState<Open>();
  const [{ hold, confirm }] = useState(() => edits.draft());
  const field = useRef<Field>(undefined);
  const goal = useRef<number>(undefined);
  const dragging = useRef(false);
  const writing = open?.writing;

  const shown = useMemo(() => (engine && writing ? withWriting(engine, document, writing) : document), [engine, document, writing]);
  const node = useMemo(() => {
    const page = shown.pages?.find(({ id }) => id === writing?.page);
    return page && textsIn(resolve(shown, page)).find(({ id }) => id === writing?.id);
  }, [shown, writing?.page, writing?.id]);
  const paragraph = useMemo(() => (engine && node ? layOut(engine, node, node.width) : undefined), [engine, node]);
  useEffect(() => () => paragraph?.delete(), [paragraph]);
  const lines = useMemo(() => engine && node && paragraph && linesOf(engine, paragraph, node.text), [engine, node, paragraph]);

  const latest = { onWrite, lines, open, node };
  const now = useRef(latest);
  useLayoutEffect(() => {
    now.current = latest;
  });

  const close = (from: Writing) => () => {
    const text = field.current!.close();
    field.current = undefined;
    setOpen((open) => open && { writing: { ...from, text }, upstream: false });
    return text;
  };
  const select = (anchor: number, focus: number, upstream: boolean) => {
    field.current!.select(anchor, focus);
    setOpen((open) => open && { ...open, upstream });
  };
  const press = (event: KeyboardEvent) => {
    const { lines, open } = now.current;
    if (converting(event)) return;
    if (ENDING_KEYS.includes(event.key)) {
      event.preventDefault();
      confirm();
      return;
    }
    const typed = open?.typed;
    const move = typed && lines && moveOf(event, lines, { at: typed.focus, upstream: open.upstream }, goal.current, typed.text.length);
    goal.current = move?.goal;
    if (!move) return;
    event.preventDefault();
    select(event.shiftKey ? typed.anchor : move.at, move.at, move.upstream);
  };

  const start = (from: Writing) => {
    confirm();
    const opened = openField(host.current!, from.text, {
      onType: (typed) =>
        setOpen((open) => {
          if (!open) return open;
          const { writing, upstream } = open;
          if (writing.text !== typed.text) return { writing: { ...writing, text: typed.text }, typed, upstream: false };
          return { writing, typed, upstream: upstream && open.typed?.focus === typed.focus };
        }),
      onKey: press,
      onLeave: confirm,
    });
    field.current = opened;
    setOpen({ writing: from, upstream: false });
    hold(finishing(from, close(from), (writing) => now.current.onWrite(writing)), () => setOpen((open) => (open?.writing.id === from.id && !field.current ? undefined : open)));
    opened.focus();
    opened.select(from.text.length, from.text.length);
  };

  useEffect(() => confirm, [confirm]);

  const placeAt = (at: Point) => {
    const { lines, node } = now.current;
    return lines && node && lines.placeAt({ x: at.x - node.x, y: at.y - node.y });
  };

  useLayoutEffect(() => {
    if (!field.current || !lines || !node || !view || !open?.typed) return;
    const { left, top } = host.current!.getBoundingClientRect();
    const { zoom } = view;
    const place = open.typed.marked ? { at: open.typed.marked.from, upstream: false } : { at: open.typed.focus, upstream: open.upstream };
    const caret = lines.caret(place);
    const at = (x: number, y: number) => ({ x: left + (x - view.x) * zoom, y: top + (y - view.y) * zoom });
    field.current.follow(
      { ...at(node.x, node.y), width: node.width * zoom, height: node.height * zoom, fontSize: node.fontSize * zoom, lineHeight: caret.height * zoom, align: node.align, wraps: !node.autoWidth },
      at(node.x + caret.x, node.y + caret.y),
    );
  });

  const typing = !!open?.typed;
  return {
    shown,
    typing,
    marks: typing && lines && node ? marksOf(lines, node, open.typed!, open.upstream) : undefined,
    start,
    finish: confirm,
    press(at: Point, extend: boolean): boolean {
      if (!typing || !node || !contains(node, at)) return false;
      const place = placeAt(at)!;
      goal.current = undefined;
      select(extend ? open.typed!.anchor : place.at, place.at, place.upstream);
      dragging.current = true;
      return true;
    },
    drag(at: Point, pressed: boolean): boolean {
      if (!pressed || !typing) dragging.current = false;
      if (!dragging.current) return false;
      const place = placeAt(at)!;
      select(open!.typed!.anchor, place.at, place.upstream);
      return true;
    },
    release(): boolean {
      const was = dragging.current;
      dragging.current = false;
      return was;
    },
    pointAt(at: Point) {
      const place = placeAt(at);
      if (place) select(place.at, place.at, place.upstream);
    },
  };
}

function marksOf(lines: NonNullable<ReturnType<typeof linesOf>>, node: Rect, { anchor, focus, marked }: Typed, upstream: boolean): Marks {
  const placed = <T extends Point>(box: T): T => ({ ...box, x: box.x + node.x, y: box.y + node.y });
  const boxes = (from: number, to: number) => (from === to ? [] : lines.boxes(from, to).map(placed));
  return {
    caret: { ...placed(lines.caret({ at: focus, upstream })), width: 0 },
    selection: boxes(Math.min(anchor, focus), Math.max(anchor, focus)),
    underline: marked ? boxes(marked.from, marked.to) : [],
  };
}
