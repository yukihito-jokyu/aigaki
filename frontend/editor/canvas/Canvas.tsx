import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Page, Snapshot } from "../../render/document.ts";
import { loadEngine } from "../../render/load.ts";
import type { Rect } from "../../render/scene.ts";
import { onCommand } from "../../sync/documents.ts";
import { RefreshFailed } from "../../sync/RefreshFailed.tsx";
import { FirstScreen } from "../tools/FirstScreen.tsx";
import { Frames } from "../tools/Frames.tsx";
import { drawnFrame, isEmpty, type Press, pressOn, release, type Tool } from "../tools/frames.ts";
import { openStage, type Stage } from "./stage.ts";
import { toDocument, type View } from "./view.ts";
import { followCursor, zoomToRun } from "./zooming.ts";

const cursor = followCursor(document.documentElement);

type CanvasProps = {
  snapshot: Snapshot;
  page?: Page;
  covered: boolean;
  tool: Tool;
  selected?: string;
  onPlace: (frame: Rect) => Promise<void>;
  onSelect: (id?: string) => void;
};

export function Canvas({ snapshot, page, covered, tool, selected, onPlace, onSelect }: CanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>();
  const [pressed, setPress] = useState<Press>();
  const [placing, setPlacing] = useState<Rect>();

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

  useLayoutEffect(() => stage?.show(snapshot, page), [stage, snapshot, page]);

  useEffect(() => setPlacing(undefined), [snapshot, page]);

  const press = pressOn(pressed, page?.id);
  if (press !== pressed) setPress(press);

  const { document } = snapshot;
  const drawn = (press && view && drawnFrame(press, view.zoom)) ?? placing;
  const place = (frame: Rect) => {
    setPlacing(frame);
    onPlace(frame).catch(() => setPlacing(undefined));
  };

  const pointed = (event: PointerEvent, view: View) => {
    const { left, top } = host.current!.getBoundingClientRect();
    return toDocument(view, { x: event.clientX - left, y: event.clientY - top });
  };
  const start = (event: PointerEvent) => {
    if (!page || !view || event.button !== 0 || !(event.target instanceof HTMLCanvasElement)) return;
    host.current!.setPointerCapture(event.pointerId);
    const at = pointed(event, view);
    setPress({ page: page.id, tool, from: at, to: at });
  };
  const move = (event: PointerEvent) => {
    if (press && view) setPress({ ...press, to: pointed(event, view) });
  };
  const finish = (event: PointerEvent) => {
    if (!press || !page || !view) return;
    setPress(undefined);
    const released = release(press, pointed(event, view), view.zoom, document, page);
    if ("select" in released) onSelect(released.select);
    else if (released.place) place(released.place);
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
      ref={host}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={() => setPress(undefined)}
    >
      {failed && (
        <RefreshFailed message="キャンバスを表示できませんでした。" onRetry={() => setAttempt(attempt + 1)} />
      )}
      {page && view && <Frames document={document} page={page} view={view} selected={selected} drawn={drawn} />}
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
