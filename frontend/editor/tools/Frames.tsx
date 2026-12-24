import type { Contents, Page } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import type { View } from "../canvas/view.ts";
import type { Guide } from "./alignment.ts";
import { framesOf } from "./frames.ts";
import { CORNERS } from "./gestures.ts";
import type { Outline } from "./selection.ts";

type FramesProps = { document: Contents; page: Page; view: View; outlines: Outline[]; drawn?: Rect; area?: Rect; guides: Guide[] };

export function Frames({ document, page, view, outlines, drawn, area, guides }: FramesProps) {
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
      {guides.map((guide) => (
        <div key={`${guide.x} ${guide.y} ${guide.width}`} className="guide" style={place(guide)} />
      ))}
      {shown.map((outline) => (
        <div key={outline.id} className="outline" style={place(outline)}>
          {outline.handles && CORNERS.map((corner) => <i key={corner} className={corner} />)}
          {shown.length === 1 && (
            <span className="size">
              {guides.some(({ center }) => center) ? "中央に揃いました" : `${outline.width} × ${outline.height}`}
            </span>
          )}
        </div>
      ))}
      {area && <div className="area" style={place(area)} />}
    </div>
  );
}
