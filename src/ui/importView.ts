import { spanText } from "../core/day";
import { duration, plural } from "../core/format";
import type { ImportPreview } from "../core/transfer";
import { esc, type View } from "./html";
import { button, card, facts, header, note } from "./parts";

/** What a file holds and what each choice would do, before anything is written. */
export function importView(name: string, preview: ImportPreview): View {
  const { merge, replace } = preview;
  const covers = preview.from && preview.to ? spanText(preview.from, preview.to) : "no tracked days";
  const change = (after: number): string => `${duration(preview.before)} now, ${duration(after)} after`;
  const nothingNew =
    merge.seconds === preview.before && merge.newDays === 0 && merge.changedDays === 0 && merge.corrections <= 0;
  return {
    body: `${header("Import", `From ${name}. Nothing has changed yet.`)}
    <div class="grid">
      ${card(
        "In the file",
        covers,
        `${facts([
          ["Days", preview.days.toLocaleString("en")],
          ["Tracked", duration(preview.fileSeconds)],
          ["Corrections", preview.fileCorrections.toLocaleString("en")],
        ])}${preview.ignored > 0 ? note(`${plural(preview.ignored, "entry", "entries")} could not be used and will be left out.`) : ""}${
          preview.tooOld > 0
            ? note(`${plural(preview.tooOld, "day")} are older than the history you keep, and will be left out. Raise almanac.retentionDays first to keep them.`)
            : ""
        }`,
        "wide"
      )}
      ${card(
        "Merge",
        "keeps what is here",
        `${facts([
          ["Total", change(merge.seconds)],
          ["New days", merge.newDays.toLocaleString("en")],
          ["Days that change", merge.changedDays.toLocaleString("en")],
          ["New corrections", Math.max(0, merge.corrections).toLocaleString("en")],
        ])}<p>${esc(
          nothingNew
            ? "Everything in this file is here already, so merging it changes nothing."
            : preview.ownData
              ? "This file holds time from this computer. Where both have a day, the larger reading is kept, so nothing counts twice."
              : "This file is from another computer. Its time is added to yours. Importing it again adds nothing."
        )}</p><div class="actions">${button("Merge", "import", { value: "merge", tone: "primary", disabled: nothingNew })}</div>`
      )}
      ${card(
        "Replace",
        "deletes what is here",
        `${facts([
          ["Total", change(replace.seconds)],
          ["Days you lose", replace.lostDays.toLocaleString("en")],
        ])}<p>Everything here is deleted, and the file takes its place. Use this to go back to an export.</p><div class="actions">${button(
          "Replace",
          "import",
          { value: "replace" }
        )}</div>`
      )}
    </div>
    ${note("Almanac saves a copy of what is here before it writes either one. Your settings, such as clients, rates and goals, are not in an export.")}
    <div class="actions">${button("Cancel", "cancel", { tone: "plain" })}</div>`,
    css: "",
  };
}

