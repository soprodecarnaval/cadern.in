import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { getDownloadURL } from "firebase-admin/storage";
import sharp from "sharp";
import { z } from "zod";
import { WEB_MAX_PX, fitWithin } from "../../src/lib/coverImages";
import type { Migration, MigrationContext } from "./lib/migration";

/**
 * Adds the small web copy (`covers.<instrument>.web`) to songbook covers saved
 * before uploads made one, so pages stop loading the print file. The print
 * files stay as they are.
 *
 * Revisions that keep a cover share its file, so each print file gets one
 * copy, written to every revision that uses it. Covers that already have a
 * copy are skipped, so a re-run only fills what's missing. A print file that
 * can't be read or converted is reported and left without a copy: pages keep
 * showing the print file, and the deploy goes on.
 */

const zStorageFile = z.object({ path: z.string(), url: z.string() });
const zCover = zStorageFile.extend({ web: zStorageFile.optional() });

const CACHE_CONTROL = "public, max-age=31536000, immutable";
const WEB_QUALITY = 82;

type Use = { ref: FirebaseFirestore.DocumentReference; instrument: string };

/** The web copy's path, beside the print file: `covers/trompete.png` → `covers/trompete-web.webp`. */
export function webCopyPath(printPath: string): string {
  return `${printPath.replace(/\.[^./]+$/, "")}-web.webp`;
}

async function coversWithoutCopy(db: MigrationContext["db"]): Promise<Map<string, Use[]>> {
  const uses = new Map<string, Use[]>();
  const revisions = await db.collectionGroup("songbookRevisions").get();
  for (const revision of revisions.docs) {
    const covers = (revision.get("covers") ?? {}) as Record<string, unknown>;
    for (const [instrument, value] of Object.entries(covers)) {
      const cover = zCover.safeParse(value);
      if (!cover.success) {
        console.warn(`  skip ${revision.ref.path} ${instrument}: not a cover file`);
        continue;
      }
      if (cover.data.web) {
        continue;
      }
      const list = uses.get(cover.data.path) ?? [];
      list.push({ ref: revision.ref, instrument });
      uses.set(cover.data.path, list);
    }
  }
  console.log(`${revisions.size} songbook revisions, ${uses.size} covers without a web copy`);
  return uses;
}

async function makeWebCopy(bytes: Buffer): Promise<Buffer> {
  const image = sharp(bytes).rotate();
  const { width = 0, height = 0 } = await image.metadata();
  const size = fitWithin({ width, height }, WEB_MAX_PX);
  // Typed here: the project's eslint parser reads sharp's types as `any`.
  return image.resize(size.width, size.height).webp({ quality: WEB_QUALITY })
    .toBuffer() as Promise<Buffer>;
}

const migration: Migration = {
  id: "202612041200",
  description: "songbook covers: add the small web copy beside each print file",

  async up({ db, bucket, dryRun }) {
    const uses = await coversWithoutCopy(db);
    let failed = 0;
    for (const [printPath, list] of uses) {
      const webPath = webCopyPath(printPath);
      if (dryRun) {
        console.log(`  [dry] ${printPath} -> ${webPath}, ${list.length} revision(s)`);
        continue;
      }
      try {
        const [bytes] = await bucket.file(printPath).download();
        const webp = await makeWebCopy(bytes);
        const file = bucket.file(webPath);
        await file.save(webp, {
          contentType: "image/webp",
          metadata: { cacheControl: CACHE_CONTROL },
        });
        const web = { path: webPath, url: await getDownloadURL(file) };
        for (const use of list) {
          await use.ref.update(new FieldPath("covers", use.instrument, "web"), web);
        }
        console.log(
          `  ${printPath} (${Math.round(bytes.length / 1024)} KB) -> ${webPath}` +
            ` (${Math.round(webp.length / 1024)} KB), ${list.length} revision(s)`,
        );
      } catch (err) {
        failed++;
        console.warn(`  failed ${printPath}, left without a web copy:`, err);
      }
    }
    if (failed) {
      console.warn(`${failed} cover(s) left without a web copy`);
    }
  },

  // Removes every web copy, also those uploads made after this ran: without
  // them, pages fall back to the print files.
  async down({ db, bucket, dryRun }) {
    const revisions = await db.collectionGroup("songbookRevisions").get();
    const paths = new Set<string>();
    for (const revision of revisions.docs) {
      const covers = (revision.get("covers") ?? {}) as Record<string, unknown>;
      for (const [instrument, value] of Object.entries(covers)) {
        const cover = zCover.safeParse(value);
        if (!cover.success || !cover.data.web) {
          continue;
        }
        paths.add(cover.data.web.path);
        if (dryRun) {
          console.log(`  [dry] remove ${revision.ref.path} covers.${instrument}.web`);
          continue;
        }
        await revision.ref.update(new FieldPath("covers", instrument, "web"), FieldValue.delete());
      }
    }
    for (const path of paths) {
      if (dryRun) {
        console.log(`  [dry] delete ${path}`);
        continue;
      }
      await bucket.file(path).delete({ ignoreNotFound: true });
    }
  },
};

export default migration;
