import type { Rect } from "../../render/scene.ts";
import type { Marks as Shown } from "./useTyping.ts";
import type { View } from "./view.ts";

export function Marks({ marks: { caret, selection, underline }, view }: { marks: Shown; view: View }) {
  const place = ({ x, y, width, height }: Rect) => ({
    left: (x - view.x) * view.zoom,
    top: (y - view.y) * view.zoom,
    width: width * view.zoom,
    height: height * view.zoom,
  });
  return (
    <div className="typing-marks">
      {selection.map((box, i) => (
        <i key={i} className="selected-text" style={place(box)} />
      ))}
      {underline.map((box, i) => (
        <i key={i} className="converting" style={place(box)} />
      ))}
      <i key={`${caret.x} ${caret.y}`} className="caret" style={{ ...place(caret), width: undefined }} />
    </div>
  );
}
