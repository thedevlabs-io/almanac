import { fullDateText, spanText } from "../core/day";
import { duration, plural } from "../core/format";
import type { ImportPreview } from "../core/transfer";
import { esc, type View } from "./html";
import { button, card, facts, header, note } from "./parts";

const OLD_FILE = "This file is from Almanac 1.x and does not say where it was made.";

/** What a file holds and what each choice would do, before anything is written. */
export function importView(name: string, preview: ImportPreview): View {
  const { merge, replace } = preview;
  const covers = preview.from && preview.to ? spanText(preview.from, preview.to) : "no tracked days";
  const change = (after: number): string => `${duration(preview.before)} now, ${duration(after)} after`;
  const nothingNew =
    merge.seconds === preview.before && merge.newDays === 0 && merge.changedDays === 0 && merge.newCorrections + merge.goneCorrections === 0;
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
          ["New corrections", merge.newCorrections.toLocaleString("en")],
          // Only when there are any: they were deleted where the file was made.
          ...(merge.goneCorrections > 0 ? [["Corrections it deletes", merge.goneCorrections.toLocaleString("en")] as [string, string]] : []),
        ])}<p>${esc(
          nothingNew
            ? "Everything in this file is here already, so merging it changes nothing."
            : preview.sharedUntil
              ? `This file and what is here are one history until ${fullDateText(preview.sharedUntil)}, which counts once. What the other did after that is added. Importing it again adds nothing.`
            : preview.ownData
              ? `${preview.named ? "This file holds time that was tracked here." : `${OLD_FILE} Its days match the ones here, so it is taken for time that was tracked here.`} Where both have a day, the larger reading is kept, so nothing counts twice.`
              : `${preview.named ? "This file is from somewhere else." : `${OLD_FILE} Its days do not match the ones here, so it is taken for time from somewhere else.`} Its time is added to yours. Importing it again adds nothing.`
        )}</p><div class="actions">${button("Merge", "import", { value: "merge", tone: "primary", disabled: nothingNew })}</div>`
      )}
      ${card(
        "Replace",
        "deletes what is here",
        `${facts([
          ["Total", change(replace.seconds)],
          ["Days you lose", replace.lostDays.toLocaleString("en")],
          ["Corrections you lose", replace.goneCorrections.toLocaleString("en")],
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

