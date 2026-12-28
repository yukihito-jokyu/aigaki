import type { Point } from "../../render/document.ts";
import { sidesOf } from "../../render/path.ts";
import type { View } from "../canvas/view.ts";
import type { Target } from "./pen.ts";

export function PenMarks({ target: { origin, shape, live, point }, view }: { target: Target; view: View }) {
  const at = ({ x, y }: Point) => ({ left: (origin.x + x - view.x) * view.zoom, top: (origin.y + y - view.y) * view.zoom });
  const spot = (from: Point) => `${at(from).left} ${at(from).top}`;
  const line = sidesOf(shape).map(([from, ...rest], i) => `${i === 0 ? `M${spot(from)}` : ""}${rest.length === 1 ? "L" : "C"}${rest.map(spot).join(" ")}`).join("");
  const chosen = point === undefined ? undefined : shape.points[point];
  const handles = chosen ? [chosen.before, chosen.after].flatMap((handle) => handle ?? []) : [];
  return (
    <div className="pen-marks">
      <svg aria-hidden="true">
        <path d={shape.closed ? `${line}Z` : line} />
        {chosen && handles.map((handle, i) => <path key={i} className="handle-line" d={`M${spot(chosen)}L${spot(handle)}`} />)}
      </svg>
      {shape.points.map((spot, i) => (
        <i key={i} className={i === point ? "point chosen" : "point"} style={at(spot)} />
      ))}
      {handles.map((handle, i) => (
        <i key={i} className="point handle" style={at(handle)} />
      ))}
      {!live && <p className="pen-tip">線を押すと点を追加。点を選んで delete で削除。</p>}
    </div>
  );
}
