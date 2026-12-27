import type { InstalledFont as Face } from "../../render/installed.ts";
import type { Option } from "./choosing.ts";
import { common, MIXED } from "./values.ts";

export type { Face };

export const BUNDLED: Face = { name: "", family: "Noto Sans JP（同梱）", style: "Regular", weight: 0, italic: false };

const { compare } = new Intl.Collator("ja");

export function familiesOf(faces: Face[]): string[] {
  const installed = new Set(faces.map(({ family }) => family));
  return [BUNDLED.family, ...[...installed].sort(compare)];
}

export function familyOptions(faces: Face[] | undefined, used: string[]): Option[] {
  const offered = familiesOf(faces ?? []);
  return [...new Set([...offered, ...used])].map((family) => ({ value: family, name: family, disabled: !!faces && !offered.includes(family) }));
}

export const faceOf = (faces: Face[], name: string): Face | undefined => [BUNDLED, ...faces].find((face) => face.name === name);

export const stylesOf = (faces: Face[], family: string): Face[] => [BUNDLED, ...faces].filter((face) => face.family === family);

export const styleOptions = (styles: Face[]): Option[] =>
  styles.map(({ name, style }) => ({ value: name, name: styles.filter((other) => other.style === style).length > 1 ? `${style}（${name}）` : style }));

export function weightOptions(faces: Face[], families: string[]): Option[] | undefined {
  const family = common(families);
  return family === MIXED ? undefined : styleOptions(stylesOf(faces, family));
}

export function nearest(faces: Face[], family: string, now: Face = BUNDLED): Face | undefined {
  const distance = (face: Face) => (face.italic === now.italic ? 0 : 10) + Math.abs(face.weight - now.weight);
  return stylesOf(faces, family).sort((a, b) => distance(a) - distance(b))[0];
}
