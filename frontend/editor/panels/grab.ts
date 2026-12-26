type Point = { clientX: number; clientY: number };
export type Box = { left: number; top: number; width: number };

export const grab = ({ left, top, width }: Box, from: Point) => ({ clientX, clientY }: Point): Box => ({
  left: left + clientX - from.clientX,
  top: top + clientY - from.clientY,
  width,
});
