import type { InstalledFont as Face } from "../../render/load.ts";

export type { Face };

export const BUNDLED: Face = { name: "", family: "Noto Sans JP（同梱）", style: "Regular", weight: 0, italic: false };

const { compare } = new Intl.Collator("ja");

export function familiesOf(faces: Face[]): string[] {
  const installed = new Set(faces.map(({ family }) => family));
  return [BUNDLED.family, ...[...installed].sort(compare)];
}

export const faceOf = (faces: Face[], name: string): Face | undefined => [BUNDLED, ...faces].find((face) => face.name === name);

export const stylesOf = (faces: Face[], family: string): Face[] => [BUNDLED, ...faces].filter((face) => face.family === family);

export function nearest(faces: Face[], family: string, now: Face = BUNDLED): Face | undefined {
  const distance = (face: Face) => (face.italic === now.italic ? 0 : 10) + Math.abs(face.weight - now.weight);
  return stylesOf(faces, family).sort((a, b) => distance(a) - distance(b))[0];
}
