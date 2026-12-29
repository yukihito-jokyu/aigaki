type Span = { top: number; bottom: number };

const EDGE = 32;
const FASTEST = 8;

export function scrollStep({ top, bottom }: Span, y: number): number {
  const inside = Math.min(y - top, bottom - y);
  if (inside >= EDGE) return 0;
  const step = Math.min(FASTEST, Math.ceil((EDGE - inside) / 4));
  return y - top < bottom - y ? -step : step;
}

export function fitHeight(field: HTMLTextAreaElement) {
  const { style, offsetHeight } = field;
  style.marginBottom = `${offsetHeight}px`;
  style.height = "";
  style.height = `${field.scrollHeight}px`;
  style.marginBottom = "";
}
