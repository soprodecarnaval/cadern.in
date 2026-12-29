import { Timestamp } from "firebase/firestore";
import { describe, expect, it } from "vitest";
import type { SongbookDoc } from "../../../../types/docs";
import type { WithId } from "../../../lib/db";
import { librarySongbookItems } from "./librarySongbooks";

const now = Timestamp.fromMillis(0);
const publishedBook = (projectId: string, slug: string): WithId<SongbookDoc> => ({
  id: `${projectId}~${slug}`,
  projectId,
  slug,
  title: slug,
  currentRevisionId: "r1",
  isPublished: true,
  createdAt: now,
  updatedAt: now,
  deletedAt: null,
});

describe("librarySongbookItems", () => {
  it("lists only published songbooks whose projects are in the live project list", () => {
    const first = publishedBook("demo", "marchinhas");
    const second = publishedBook("demo", "frevos");
    // Deleting a project does not clear isPublished on its songbooks.
    const archived = publishedBook("archived", "carnaval");
    const orphaned = publishedBook("missing", "ensaio");

    expect(librarySongbookItems(
      [first, archived, second, orphaned],
      [{ id: "demo", title: "Projeto de demonstração" }],
    )).toEqual([
      { ...first, projectTitle: "Projeto de demonstração" },
      { ...second, projectTitle: "Projeto de demonstração" },
    ]);
  });

  it("returns an empty catalog when no published songbook has a live project", () => {
    expect(librarySongbookItems([publishedBook("archived", "carnaval")], [])).toEqual([]);
  });
});
