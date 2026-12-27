export async function showMove(moved: Promise<unknown>, fileId: string, folderId: string, openProject: () => void): Promise<void> {
  await moved;
  openProject();
  const row = document.getElementById(folderId);
  if (!row) return;
  row.scrollIntoView({ block: "nearest" });
  const light = () => {
    const lit = { backgroundColor: "var(--accent-soft)", boxShadow: "0 0 0 2px var(--accent)" };
    row.animate([{ ...lit, offset: 0 }, { ...lit, offset: 0.5 }], 1200);
  };
  const card = document.getElementById(fileId);
  if (!card || matchMedia("(prefers-reduced-motion: reduce)").matches) return light();

  const from = card.getBoundingClientRect();
  const to = row.getBoundingClientRect();
  const flying = card.cloneNode(true) as HTMLElement;
  const art = card.querySelector("canvas")!;
  if (art.width > 0) flying.querySelector("canvas")!.getContext("2d")!.drawImage(art, 0, 0);
  flying.id = "";
  flying.inert = true;
  flying.classList.add("flying");
  Object.assign(flying.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  card.closest(".files")!.append(flying);

  const x = to.left + to.width / 2 - (from.left + from.width / 2);
  const y = to.top + to.height / 2 - (from.top + from.height / 2);
  const transform = `translate(${x}px, ${y}px) scale(${to.height / from.height})`;
  flying.animate([{ offset: 1, transform }], { duration: 500, easing: "ease-in-out" }).onfinish = () => {
    flying.remove();
    light();
  };
}
