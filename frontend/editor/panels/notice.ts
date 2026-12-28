import { unconfirmed } from "../../files/library.ts";
import { choosable, type Missing, type Replacing } from "../tools/missing.ts";
import { Unfit } from "../tools/texts.ts";
import { BUNDLED, type Face, faceOf, nearest } from "./faces.ts";

export type Answer = { step: "telling" | "choosing" | "saving"; fonts: Replacing; failed?: string };

export const UNANSWERED: Answer = { step: "telling", fonts: {} };

export const dialogOf = ({ step }: Answer, waiting: boolean) => (waiting ? undefined : step === "telling" ? "telling" : "choosing");

export const headingOf = (missing: Missing[]) => `使えない書体が ${missing.length} 種類あります`;

export const rowsOf = ({ font, places }: Missing): [label: string, value: string][] => [
  ["使えない書体", font],
  ["代わりの書体", BUNDLED.family],
  ["使っている場所", `${places}か所`],
];

export const replaceable = (missing: Missing[], fonts: Replacing) => missing.some((one) => choosable(one) && fonts[one.font] !== undefined);

export const inFamily = (faces: Face[], family: string, { font, now }: { font: string; now: string }): string =>
  nearest(faces, family, faceOf(faces, now))?.name ?? font;

export function answering(show: (answer: Answer) => void) {
  let now = UNANSWERED;
  const set = (next: Partial<Answer>) => show((now = { ...now, ...next }));
  return {
    begin: () => set({ step: "choosing" }),
    choose(font: string, name: string) {
      const { [font]: _, ...others } = now.fonts;
      set({ fonts: name === font ? others : { ...others, [font]: name } });
    },
    leave(close: () => void) {
      if (now.step === "telling") close();
      else if (now.step === "choosing") set({ step: "telling", failed: undefined });
    },
    async replace(send: (fonts: Replacing) => Promise<void>) {
      set({ step: "saving", failed: undefined });
      await send(now.fonts).catch((error) => {
        const failed = error instanceof Unfit ? error.message : `書体を変えられませんでした。${unconfirmed(error)}`;
        set({ step: "choosing", failed });
      });
    },
  };
}
