import type { Timestamp } from "firebase/firestore";
import type { ScoreViewModel } from "../../types/viewModels";

export const carnivalSectionOrder = [
  "marchinha",
  "beagá",
  "axé",
  "brega",
  "frevo",
  "pagode",
  "samba",
  "brazuka",
  "odara",
  "ebb",
  "funk",
  "internacional",
  "moments",
  // seções antigas (pré-2025), não estão nas mesmas ordens de antes
  "marcha rancho",
  "fanfarra",
  "rancho",
  "latina",
  "piseiro",
  "forrós",
  "technohell",
];
// carnaval agora é alfabético

export type SortColumn = "title" | "projectTitle" | "style" | "carnivalStyle" | "updated";

export type SortDirection = "asc" | "desc";

/** What sorting looks at: title, arrangement, style (first tag) and, for
    "updated", when the score last changed: its latest version's upload, or
    when it was created where only the score itself is at hand. */
type Sortable = Pick<ScoreViewModel, "title" | "projectTitle" | "tags"> & {
  latestRevision?: { uploadedAt?: Timestamp };
  doc?: { createdAt?: Timestamp };
};

/** When the score last changed, in milliseconds; 0 when unknown. */
const updatedAt = (item: Sortable): number =>
  (item.latestRevision?.uploadedAt ?? item.doc?.createdAt)?.toMillis() ?? 0;

export const sortByColumn = <T extends Sortable>(
  arrayToSort: T[],
  columnToSort: SortColumn,
  directionToSort: SortDirection,
): T[] => {
  let sorted: T[] = arrayToSort.sort(
    (a: T, b: T) => {
      if (columnToSort === "title") {
        return a.title.localeCompare(b.title);
      } else if (columnToSort === "updated") {
        // Oldest first (Mais antigas); "desc" (Mais recentes) reverses it.
        // Ties stay A to Z either way: compared in reverse here when the
        // whole list is reversed after.
        return updatedAt(a) - updatedAt(b) ||
          (directionToSort === "desc" ? b.title.localeCompare(a.title) : a.title.localeCompare(b.title));
      } else if (columnToSort === "projectTitle") {
        return a.projectTitle.localeCompare(b.projectTitle);
      } else if (columnToSort === "style") {
        if (a.tags[0] === b.tags[0]) {
          return a.tags[0].localeCompare(b.tags[0]);
        }
      } else if (columnToSort === "carnivalStyle") {
        if (a.tags[0] === b.tags[0]) {
          return a.tags[0].localeCompare(b.tags[0]);
        }
        const cmpSection =
          carnivalSectionOrder.indexOf(a.tags[0]) -
          carnivalSectionOrder.indexOf(b.tags[0]);
        return cmpSection == 0 ? a.title.localeCompare(b.title) : cmpSection;
      }
      return 0;
    },
  );

  if (directionToSort === "desc") {
    sorted = sorted.reverse();
  }

  return sorted;
};

/**
 * Reinserts scores removed from the songbook back into the library list,
 * preserving the library's active sort (or prepending them, unsorted, if
 * no sort is active).
 */
export const restoreToLibrary = (
  results: ScoreViewModel[],
  scores: ScoreViewModel[],
  sort: { column: SortColumn; direction: SortDirection } | null,
): ScoreViewModel[] =>
  sort
    ? sortByColumn([...results, ...scores], sort.column, sort.direction).slice()
    : [...scores, ...results];
