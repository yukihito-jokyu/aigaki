import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "../../render/document.ts";
import { loadEngine } from "../../render/load.ts";
import { RefreshFailed } from "../../sync/RefreshFailed.tsx";
import { openStage, type Stage } from "./stage.ts";

export function Canvas({ snapshot }: { snapshot: Snapshot }) {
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
