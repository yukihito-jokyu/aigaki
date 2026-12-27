export const reachesCanvas = ({ target, currentTarget }: Pick<Event, "target" | "currentTarget">): boolean =>
  target === currentTarget || (target as Element).matches("canvas");
