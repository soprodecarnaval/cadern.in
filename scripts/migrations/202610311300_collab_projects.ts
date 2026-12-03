import type { Migration } from "./lib/migration";
import { loadCollabCatalog, reportAssignments } from "../collab/lib/collabCatalog";
import { migrateProjects } from "../collab/lib/collabProjects";

const migration: Migration = {
  id: "202610311300",
  kind: "dataset",
  upRequiresCaderninUid: true,
  description: "M6: reconcile band projects, journal score assignments, archive empty sources",
  async up({ db, dryRun, caderninUid }) {
    if (!caderninUid) throw new Error("M6 requires the configured cadern.in UID");
    const catalog = await loadCollabCatalog(db);
    reportAssignments(catalog.assignments);
    await migrateProjects(db, catalog, caderninUid, dryRun);
  },
  async down() {
    throw new Error("M6 has no automatic rollback. Restore the pre-migration backup; original assignments remain in _meta/collabFlow/projects.");
  },
};

export default migration;
