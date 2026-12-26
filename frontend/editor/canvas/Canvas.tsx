import { type MouseEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Snapshot } from "../../render/document.ts";
import type { Engine } from "../../render/paragraph.ts";
import { loadEngine } from "../../render/load.ts";
import { type Rect, textsOf } from "../../render/scene.ts";
import { onCommand } from "../../sync/documents.ts";
import type { Editing } from "../../sync/editing.ts";
import { RefreshFailed } from "../../sync/RefreshFailed.tsx";
import { FirstScreen } from "../tools/FirstScreen.tsx";
import { Frames } from "../tools/Frames.tsx";
import { drawnFrame, isEmpty, type Tool } from "../tools/frames.ts";
import { areaOf, type Corner, draggedRects, dragTo, handleAt, layered, newParents, type Press, pressAt, type Rects, release, withRects } from "../tools/gestures.ts";
import { outlinesOf, piecesAt, piecesOf } from "../tools/selection.ts";
import { fitted, rewrite, type Writing, writeAt } from "../tools/texts.ts";
import { Marks } from "./Marks.tsx";
import { openStage, type Stage } from "./stage.ts";
import { useTyping } from "./useTyping.ts";
import { toDocument, type View } from "./view.ts";
import { followCursor, zoomToRun } from "./zooming.ts";

const cursor = followCursor(document.documentElement);

const UNMOVED: Rects = {};

type CanvasProps = {
  snapshot: Snapshot;
  covered: boolean;
  tool: Tool;
  selected: string[];
  edits: Editing;
  onPlace: (frame: Rect) => Promise<void>;
  onSelect: (ids: string[]) => void;
  onMove: (ids: string[], dx: number, dy: number, into: { [id: string]: string }) => Promise<void>;
  onChange: (changes: Rects) => Promise<void>;
  onWriting: (id: string) => void;
  arriving: Writing[];
  onWrite: (writing: Writing) => void;
};

export function Canvas({ snapshot, covered, tool, selected, edits, onPlace, onSelect, onMove, onChange, onWriting, arriving, onWrite }: CanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>();
  const [engine, setEngine] = useState<Engine>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>();
  const [press, setPress] = useState<Press>();
  const [placing, setPlacing] = useState<Rect>();
  const [settling, setSettling] = useState(UNMOVED);
  const [{ hold, confirm }] = useState(() => edits.draft());
  const [hovered, setHovered] = useState<Corner>();

  useEffect(() => {
    let opened: Stage | undefined;
    let closed = false;
    loadEngine().then(
      (engine) => {
        if (closed) return;
        opened = openStage(host.current!, engine, {
          onView: (view) => flushSync(() => setView(view)),
          onFailure: setFailed,
        });
        setStage(opened);
        setEngine(engine);
      },
      () => {
        if (!closed) setFailed(true);
      },
    );
    return () => {
      closed = true;
      opened?.close();
      setStage(undefined);
    };
  }, [attempt]);

  const settled = useMemo(() => withRects(snapshot.document, settling), [snapshot, settling]);
  const typing = useTyping(host, engine, settled, view, edits, arriving, onWrite);
  const written = typing.shown;
  const page = written.pages?.[0];
  const pieces = useMemo(() => piecesOf(written, page), [written, page]);
  const dragged = (press: Press) => {
    const rects = draggedRects(press, written, pieces);
    return engine && press.kind === "resize" ? (fitted(engine, written, rects) as Rects) : rects;
  };
  const document = useMemo(() => (press ? withRects(written, dragged(press)) : written), [press, written, pieces]);
  const shownPage = document.pages?.[0];
  const shown = useMemo(() => (document === written ? pieces : piecesOf(document, shownPage)), [document, written, pieces, shownPage]);

  useLayoutEffect(() => stage?.show({ ...snapshot, document }), [stage, document, engine]);

  useEffect(() => {
    if (!engine || !page) return;
    engine.fonts.prepare(textsOf(written, page)).then((arrived) => arrived && setEngine({ ...engine }), () => {});
  }, [engine, written, page]);

  useEffect(() => setPlacing(undefined), [snapshot.revision]);

  const drawn = (press?.kind === "place" && view && drawnFrame(press, view.zoom)) || placing;
  const outlines = useMemo(() => outlinesOf(document, shown, selected, tool === "select"), [document, shown, selected, tool]);
  const settle = (rects: Rects, send: () => Promise<void>) => {
    const mine = layered(settling, rects);
    setSettling(mine);
    hold(send, () => setSettling((now) => (now === mine ? UNMOVED : now)));
    confirm();
  };
  const place = (frame: Rect) => {
    setPlacing(frame);
    onPlace(frame).catch(() => setPlacing(undefined));
  };

  const pointed = (event: MouseEvent, view: View) => {
    const { left, top } = host.current!.getBoundingClientRect();
    return toDocument(view, { x: event.clientX - left, y: event.clientY - top });
  };
  const write = (writing: Writing) => {
    onWriting(writing.id);
    typing.start(writing);
  };
  const start = (event: PointerEvent) => {
    if (!view || event.button !== 0 || !(event.target instanceof HTMLCanvasElement)) return;
    host.current!.setPointerCapture(event.pointerId);
    const at = pointed(event, view);
    if (typing.press(at, event.shiftKey)) return;
    typing.finish();
    const next = pressAt(tool, at, pieces, selected, event.shiftKey, handleAt(pieces, outlines, at, view.zoom));
    setPress(next);
    if (next.kind === "move") onSelect(next.ids);
  };
  const move = (event: PointerEvent) => {
    if (!view) return;
    const at = pointed(event, view);
    if (typing.drag(at, (event.buttons & 1) === 1)) return;
    if (press) setPress(dragTo(press, at, view.zoom));
    else setHovered(handleAt(pieces, outlines, at, view.zoom)?.corner);
  };
  const finish = (event: PointerEvent) => {
    if (typing.release() || !press || !view) return;
    setPress(undefined);
    const released = release(dragTo(press, pointed(event, view), view.zoom), view.zoom, written, pieces);
    if ("select" in released) onSelect(released.select);
    else if ("move" in released) {
      const { ids, dx, dy } = released.move;
      settle(released.rects, () => onMove(ids, dx, dy, newParents(released.rects)));
    } else if ("resize" in released) settle(dragged(press), () => onChange(released.resize));
    else if ("write" in released) write(writeAt(written, page!, piecesAt(pieces, released.write), released.write));
    else if (released.place) place(released.place);
  };

  const rewriteAt = (event: MouseEvent) => {
    if (!view || !page || tool !== "select" || typing.typing || !(event.target instanceof HTMLCanvasElement)) return;
    const at = pointed(event, view);
    const pressed = piecesAt(pieces, at).at(-1)?.node;
    const writing = pressed && rewrite(written, page, pressed);
    if (!writing) return;
    flushSync(() => write(writing));
    typing.pointAt(at);
  };

  useEffect(() =>
    onCommand((command) => {
      const zoom = zoomToRun(command, covered);
      if (zoom === "actualSize") stage?.actualSize();
      else if (zoom) stage?.zoomStep(zoom, cursor());
    }),
  );

  return (
    <div
      className="canvas"
      data-tool={tool}
      data-corner={press?.kind === "resize" ? press.corner : hovered}
      ref={host}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={() => {
        typing.release();
        setPress(undefined);
      }}
      onMouseDown={(event) => {
        if (typing.typing && event.target instanceof HTMLCanvasElement) event.preventDefault();
      }}
      onDoubleClick={rewriteAt}
    >
      {failed && (
        <RefreshFailed message="キャンバスを表示できませんでした。" onRetry={() => setAttempt(attempt + 1)} />
      )}
      {shownPage && view && (
        <Frames document={document} page={shownPage} view={view} outlines={outlines} drawn={drawn} area={press?.kind === "area" ? areaOf(press) : undefined} />
      )}
      {view && typing.marks && <Marks marks={typing.marks} view={view} />}
      {page && isEmpty(page) && !drawn && (
        <FirstScreen
          tool={tool}
          onChoose={(size) => {
            const frame = { x: 0, y: 0, ...size };
            stage?.fit(frame);
            place(frame);
          }}
        />
      )}
      {view && (
        <div className="zoom">
          <span>{Math.round(view.zoom * 100)}%</span>
          <button type="button" onClick={() => stage?.actualSize()}>
            等倍
          </button>
          <button type="button" onClick={() => stage?.fit()}>
            全体
          </button>
        </div>
      )}
    </div>
  );
}
