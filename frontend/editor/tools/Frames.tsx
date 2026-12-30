import type { Contents, Page } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import type { View } from "../canvas/view.ts";
import { type Guide, labelOf } from "./alignment.ts";
import { framesOf } from "./frames.ts";
import type { Outline, Piece } from "./selection.ts";

type FramesProps = { document: Contents; page: Page; view: View; outlines: Outline[]; area?: Rect; guides: Guide[]; holders: Piece["node"][] };

export function Frames({ document, page, view, outlines, area, guides, holders }: FramesProps) {
  const place = ({ x, y, width, height }: Rect) => ({
    left: (x - view.x) * view.zoom,
    top: (y - view.y) * view.zoom,
    width: width * view.zoom,
    height: height * view.zoom,
  });
  return (
    <div className="frames">
      {framesOf(document, page).map((frame) => (
        <div key={frame.id} className="frame" style={place(frame)}>
          <span className="frame-name">{frame.name}</span>
        </div>
      ))}
      {holders.map((holder) => (
        <div key={holder.id} className="holder" style={place(holder)} />
      ))}
      {guides.map((guide) => (
        <div key={`${guide.x} ${guide.y} ${guide.width}`} className="guide" style={place(guide)} />
      ))}
      {outlines.map((outline) => (
        <div key={outline.id} className="outline" style={place(outline)}>
          {outline.handles.map((corner) => <i key={corner} className={corner} />)}
          {outlines.length === 1 && (
            <span className="size">{labelOf(outline, guides)}</span>
          )}
        </div>
      ))}
      {area && <div className="area" style={place(area)} />}
    </div>
  );
}
