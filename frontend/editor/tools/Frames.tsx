import type { Contents, Page } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import type { View } from "../canvas/view.ts";
import { framesOf } from "./frames.ts";
import { CORNERS } from "./gestures.ts";

export type Outline = Rect & { id: string; handles: boolean };

type FramesProps = { document: Contents; page: Page; view: View; outlines: Outline[]; drawn?: Rect; area?: Rect };

export function Frames({ document, page, view, outlines, drawn, area }: FramesProps) {
  const place = ({ x, y, width, height }: Rect) => ({
    left: (x - view.x) * view.zoom,
    top: (y - view.y) * view.zoom,
    width: width * view.zoom,
    height: height * view.zoom,
  });
  const shown = drawn ? [{ ...drawn, id: "drawn", handles: false }] : outlines;
  return (
    <div className="frames">
      {framesOf(document, page).map((frame) => (
        <div key={frame.id} className="frame" style={place(frame)}>
          <span className="frame-name">{frame.name}</span>
        </div>
      ))}
      {shown.map((outline) => (
        <div key={outline.id} className="outline" style={place(outline)}>
          {outline.handles && CORNERS.map((corner) => <i key={corner} className={corner} />)}
          {shown.length === 1 && (
            <span className="size">
              {outline.width} × {outline.height}
            </span>
          )}
        </div>
      ))}
      {area && <div className="area" style={place(area)} />}
    </div>
  );
}
