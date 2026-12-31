import { Fragment, useMemo } from "react";
import type { Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import type { Rect } from "../../render/scene.ts";
import type { View } from "../canvas/view.ts";
import { linksOf, routeOf, stubOf } from "./links.ts";
import type { Outline } from "./selection.ts";

export function Links({ document, page, view, outlines }: { document: LaidOut; page: Page; view: View; outlines: Outline[] }) {
  const links = useMemo(() => linksOf(document, page, outlines), [document, page, outlines]);
  const onScreen = ({ x, y, width, height }: Rect) => ({ x: (x - view.x) * view.zoom, y: (y - view.y) * view.zoom, width: width * view.zoom, height: height * view.zoom });
  return (
    <div className="links">
      {links.map(({ id, from, to, called }) => {
        const { start, end, line, tip } = to ? routeOf(onScreen(from), onScreen(to)) : stubOf(onScreen(from));
        return (
          <Fragment key={id}>
            <svg aria-hidden="true">
              <circle cx={start.x} cy={start.y} r="4" />
              <path d={line} />
              <path d={tip} />
            </svg>
            {called && (
              <span className="link-name" style={{ left: end.x, top: end.y }}>
                {called}
              </span>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
