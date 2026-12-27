import { type RefObject, useLayoutEffect } from "react";
import { placeBeside, roomBeside } from "./picker.ts";

export function useBeside(picker: RefObject<HTMLElement | null>, field: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const place = () => {
      const { style } = picker.current!;
      const box = field.current!.getBoundingClientRect();
      const screen = { width: innerWidth, height: innerHeight };
      style.setProperty("--room", `${roomBeside(box, screen)}px`);
      const { offsetWidth: width, offsetHeight: height } = picker.current!;
      const { left, top } = placeBeside(box, { width, height }, screen);
      style.left = `${left}px`;
      style.top = `${top}px`;
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  });
}
