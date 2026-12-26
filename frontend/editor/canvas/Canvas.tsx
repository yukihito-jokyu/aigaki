import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "../../render/document.ts";
import { loadEngine } from "../../render/load.ts";
import { onCommand } from "../../sync/documents.ts";
import { RefreshFailed } from "../../sync/RefreshFailed.tsx";
import { openStage, type Stage } from "./stage.ts";
import { followCursor, zoomToRun } from "./zooming.ts";

const cursor = followCursor(document.documentElement);

export function Canvas({ snapshot, covered }: { snapshot: Snapshot; covered: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<number>();

  useEffect(() => {
    let opened: Stage | undefined;
    let closed = false;
    loadEngine().then(
      (engine) => {
        if (closed) return;
        opened = openStage(host.current!, engine, { onZoom: setZoom, onFailure: setFailed });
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

  useEffect(() => stage?.show(snapshot), [stage, snapshot]);

  useEffect(() =>
    onCommand((command) => {
      const zoom = zoomToRun(command, covered);
      if (zoom === "actualSize") stage?.actualSize();
      else if (zoom) stage?.zoomStep(zoom, cursor());
    }),
  );

  return (
    <div className="canvas" ref={host}>
      {failed && (
        <RefreshFailed message="キャンバスを表示できませんでした。" onRetry={() => setAttempt(attempt + 1)} />
      )}
      {zoom !== undefined && (
        <div className="zoom">
          <span>{Math.round(zoom * 100)}%</span>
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
