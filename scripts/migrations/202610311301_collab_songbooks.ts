import type { Migration } from "./lib/migration";
import { loadCollabCatalog } from "../collab/lib/collabCatalog";
import { migrateSongbooks } from "../collab/lib/collabSongbooks";

const migration: Migration = {
  id: "202610311301",
  kind: "dataset",
  upRequiresCaderninUid: true,
  description: "M7: published songbooks per project/year, latest pins and frozen numbering",
  async up({ db, dryRun, caderninUid }) {
    if (!caderninUid) throw new Error("M7 requires the configured cadern.in UID");
    await migrateSongbooks(db, await loadCollabCatalog(db), caderninUid, dryRun);
  },
  async down() {
    throw new Error("M7 has no automatic rollback: migrated songbooks may have been edited. Restore the pre-migration backup.");
  },
};

export default migration;
