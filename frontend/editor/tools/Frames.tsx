import type { Contents, Page } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import type { View } from "../canvas/view.ts";
import { framesOf } from "./frames.ts";

type FramesProps = { document: Contents; page: Page; view: View; selected?: string; drawn?: Rect };

export function Frames({ document, page, view, selected, drawn }: FramesProps) {
  const frames = framesOf(document, page);
  const outlined = drawn ?? frames.find(({ id }) => id === selected);
  const place = ({ x, y, width, height }: Rect) => ({
    left: (x - view.x) * view.zoom,
    top: (y - view.y) * view.zoom,
    width: width * view.zoom,
    height: height * view.zoom,
  });
  return (
    <div className="frames">
      {frames.map((frame) => (
        <div key={frame.id} className="frame" style={place(frame)}>
          <span className="frame-name">{frame.name}</span>
        </div>
      ))}
      {outlined && (
        <div className="outline" style={place(outlined)}>
          <span className="size">
            {outlined.width} × {outlined.height}
          </span>
        </div>
      )}
    </div>
  );
}
