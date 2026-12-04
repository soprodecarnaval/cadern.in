import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import migration, { webCopyPath } from "../../scripts/migrations/202612041200_cover_web_copies";

// Storage is a stand-in: the migration tests run only the Firestore emulator.
vi.mock("firebase-admin/storage", () => ({
  getDownloadURL: (file: { name: string }) => Promise.resolve(`https://download/${file.name}`),
}));

const projectId = "demo-cadernin";
const app = initializeApp({ projectId }, "cover-web-copies");
let db: Firestore;

const files = new Map<string, Buffer>();
const saved = new Map<string, unknown>();
const bucket = {
  file: (name: string) => ({
    name,
    download: () => {
      const bytes = files.get(name);
      return bytes ? Promise.resolve([bytes]) : Promise.reject(new Error(`No such object: ${name}`));
    },
    save: (bytes: Buffer, options: unknown) => {
      files.set(name, bytes);
      saved.set(name, options);
      return Promise.resolve();
    },
    delete: () => {
      files.delete(name);
      return Promise.resolve();
    },
  }),
};

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Run npm run test:migrations; cloud access is forbidden");
  }
  db = getFirestore(app);
});
afterAll(() => deleteApp(app));
beforeEach(async () => {
  files.clear();
  saved.clear();
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST ?? ""}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
    { method: "DELETE" },
  );
});

// Typed here: the project's eslint parser reads sharp's types as `any`.
const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#f5d90a" } })
    .png().toBuffer() as Promise<Buffer>;

const cover = (path: string) => ({ path, url: `https://print/${path}` });

async function seedRevision(songbookId: string, revisionId: string, covers: Record<string, unknown>) {
  await db.doc(`songbooks/${songbookId}/songbookRevisions/${revisionId}`).set({ covers });
}

async function coversOf(songbookId: string, revisionId: string) {
  return (await db.doc(`songbooks/${songbookId}/songbookRevisions/${revisionId}`).get()).get("covers") as
    Record<string, { path: string; url: string; web?: { path: string; url: string } }>;
}

const up = (dryRun = false) => migration.up({ db, bucket: bucket as never, dryRun });
const down = (dryRun = false) => migration.down({ db, bucket: bucket as never, dryRun });

describe("202612041200_cover_web_copies", () => {
  it("makes one web copy per print file and adds it to every revision using it", async () => {
    const printPath = "projects/a/songbooks/a~book/r1/covers/trompete.png";
    files.set(printPath, await png(2126, 1535));
    await seedRevision("a~book", "r1", { trompete: cover(printPath) });
    await seedRevision("a~book", "r2", { trompete: cover(printPath) });

    await up();

    const webPath = "projects/a/songbooks/a~book/r1/covers/trompete-web.webp";
    const web = { path: webPath, url: `https://download/${webPath}` };
    expect((await coversOf("a~book", "r1")).trompete).toEqual({ ...cover(printPath), web });
    expect((await coversOf("a~book", "r2")).trompete).toEqual({ ...cover(printPath), web });
    const meta = await sharp(files.get(webPath)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 1066, 770]);
    expect(saved.get(webPath)).toMatchObject({
      contentType: "image/webp",
      metadata: { cacheControl: "public, max-age=31536000, immutable" },
    });
    expect(saved.has(printPath)).toBe(false);
  });

  it("keeps a smaller image at its size", async () => {
    const printPath = "covers/flauta.png";
    files.set(printPath, await png(607, 669));
    await seedRevision("a~book", "r1", { flauta: cover(printPath) });

    await up();

    const meta = await sharp(files.get(webCopyPath(printPath))).metadata();
    expect([meta.width, meta.height]).toEqual([607, 669]);
  });

  it("skips covers that already have a web copy, so a re-run changes nothing", async () => {
    const printPath = "covers/tuba.jpg";
    files.set(printPath, await png(2126, 1535));
    const existing = { ...cover(printPath), web: { path: "covers/tuba-web.webp", url: "kept" } };
    await seedRevision("a~book", "r1", { tuba: existing });

    await up();

    expect((await coversOf("a~book", "r1")).tuba).toEqual(existing);
    expect(saved.size).toBe(0);
  });

  it("writes nothing on a dry run", async () => {
    const printPath = "covers/trompete.png";
    files.set(printPath, await png(2126, 1535));
    await seedRevision("a~book", "r1", { trompete: cover(printPath) });

    await up(true);

    expect((await coversOf("a~book", "r1")).trompete).toEqual(cover(printPath));
    expect(saved.size).toBe(0);
  });

  it("leaves a cover it can't read without a copy and goes on with the others", async () => {
    files.set("covers/ok.png", await png(2126, 1535));
    await seedRevision("a~book", "r1", {
      trompete: cover("covers/missing.png"),
      flauta: cover("covers/ok.png"),
    });

    await up();

    const covers = await coversOf("a~book", "r1");
    expect(covers.trompete.web).toBeUndefined();
    expect(covers.flauta.web?.path).toBe("covers/ok-web.webp");
  });

  it("down removes the web copies and their files", async () => {
    const printPath = "covers/trompete.png";
    files.set(printPath, await png(2126, 1535));
    await seedRevision("a~book", "r1", { trompete: cover(printPath) });
    await up();

    await down();

    expect((await coversOf("a~book", "r1")).trompete).toEqual(cover(printPath));
    expect(files.has(webCopyPath(printPath))).toBe(false);
    expect(files.has(printPath)).toBe(true);
  });
});
