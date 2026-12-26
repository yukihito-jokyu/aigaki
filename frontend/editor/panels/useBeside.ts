import { type RefObject, useLayoutEffect } from "react";
import { placeBeside } from "./picker.ts";

export function useBeside(picker: RefObject<HTMLElement | null>, field: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const place = () => {
      const { offsetWidth: width, offsetHeight: height, style } = picker.current!;
      const { left, top } = placeBeside(field.current!.getBoundingClientRect(), { width, height }, { width: innerWidth, height: innerHeight });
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
