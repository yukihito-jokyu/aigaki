import type { Find, Read } from "./fonts.ts";

export type InstalledFont = { name: string; family: string; style: string; weight: number; italic: boolean };

export const readFont: Read = async (name) => {
  const response = await fetch(`/system-fonts/${encodeURIComponent(name)}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`書体を読み込めません: ${response.status}`);
  return response.arrayBuffer();
};

export const findFonts: Find = async (names) => (await list(`?${new URLSearchParams(names.map((name) => ["name", name]))}`)).map(({ name }) => name);

let listing: Promise<InstalledFont[]> | undefined;

function installedFonts(): Promise<InstalledFont[]> {
  listing ??= list().catch((error) => {
    listing = undefined;
    throw error;
  });
  return listing;
}

export function listenFonts(show: (listed: { found?: InstalledFont[]; loading?: string }) => void): () => void {
  let closed = false;
  installedFonts().then((found) => ({ found }), () => ({ loading: "ほかの書体は、まだ読み込めていません" })).then((listed) => !closed && show(listed));
  return () => {
    closed = true;
  };
}

async function list(asked = ""): Promise<InstalledFont[]> {
  const response = await fetch(`/system-fonts${asked}`);
  if (!response.ok) throw new Error(`書体の一覧を読み込めません: ${response.status}`);
  return response.json();
}
