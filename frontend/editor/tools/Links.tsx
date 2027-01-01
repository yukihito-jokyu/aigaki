import { Fragment, useLayoutEffect, useMemo, useRef } from "react";
import type { Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import type { Rect } from "../../render/scene.ts";
import type { View } from "../canvas/view.ts";
import { type Called, linksOf, nameAt, type Route, routeOf, stubOf } from "./links.ts";
import type { Outline } from "./selection.ts";

export function Links({ document, page, view, outlines }: { document: LaidOut; page: Page; view: View; outlines: Outline[] }) {
  const links = useMemo(() => linksOf(document, page, outlines), [document, page, outlines]);
  const onScreen = ({ x, y, width, height }: Rect) => ({ x: (x - view.x) * view.zoom, y: (y - view.y) * view.zoom, width: width * view.zoom, height: height * view.zoom });
  return (
    <div className="links">
      {links.map(({ id, from, to, called }) => {
        const route = to ? routeOf(onScreen(from), onScreen(to)) : stubOf(onScreen(from));
        const { start, line, tip } = route;
        return (
          <Fragment key={id}>
            <svg aria-hidden="true">
              <circle cx={start.x} cy={start.y} r="4" />
              <path d={line} />
              <path d={tip} />
            </svg>
            {called && <LinkName called={called} route={route} />}
          </Fragment>
        );
      })}
    </div>
  );
}

function LinkName({ called: { name, page }, route }: { called: Called; route: Route }) {
  const label = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const { offsetWidth, offsetHeight, parentElement, style } = label.current!;
      const at = nameAt(route, { width: offsetWidth, height: offsetHeight }, { width: parentElement!.clientWidth, height: parentElement!.clientHeight });
      style.left = `${at.left}px`;
      style.top = `${at.top}px`;
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  });
  return (
    <span ref={label} className="link-name">
      <span>{name}</span>
      {page !== undefined && <span className="link-page">（{page}）</span>}
    </span>
  );
}
