// Run with npm run test:e2e:catalog against the demo-cadernin emulators.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { chromium } from "playwright";
import { rebuildCatalog } from "../../functions/lib/catalogStorage.js";

const project = "demo-cadernin";
const bucket = `${project}.appspot.com`;
const port = process.env.E2E_PORT ?? "5199";
const site = `http://127.0.0.1:${port}`;
const title = "Música de teste do acervo";
const book = "Caderno de teste";
const catalogUrl = /\/o\/catalog%2Fv1\.json\?/i;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? "";

assert.match(firestoreHost, /^(localhost|127\.0\.0\.1):\d+$/);
assert.match(process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):9199$/);
initializeApp({ projectId: project });
const db = getFirestore();
const now = Timestamp.now();
const asset = { path: "unused", url: "" };
const score = {
  projectId: "catalog-demo", uploadedBy: "fixture", latestRevisionId: "r1",
  title, composer: "Compositor de teste", sub: "", tags: [], createdAt: now, deletedAt: null,
};
const revision = {
  revisionNumber: 1, uploadedAt: now, uploadedBy: "fixture", notes: "",
  mscz: asset, metajson: asset, midi: asset, parts: [], isLatest: true,
};
const seed = db.batch();
for (const [path, data] of Object.entries({
  "projects/catalog-demo": { title: "Projeto de teste", slug: "catalog-demo", memberIds: [], createdAt: now },
  "scores/public-score": {
    ...score, published: { revisionId: "r1", songbookIds: [] },
    forkedFrom: { scoreId: "ancestor", revisionId: "r1", projectId: "other" },
  },
  "scores/ancestor": { ...score, title: "Rascunho ancestral", published: null },
  "scores/unrelated": { ...score, title: "Rascunho independente", published: null },
  "scores/public-score/revisions/r1": revision,
  "scores/public-score/scoreRevisions/r1": revision,
  "songbooks/catalog-demo~livro": {
    title: book, projectId: "catalog-demo", slug: "livro",
    currentRevisionId: "r1", isPublished: true, createdAt: now, updatedAt: now, deletedAt: null,
  },
  "songbooks/catalog-demo~livro/songbookRevisions/r1": {
    entries: [], pins: {}, covers: {}, revisionNumber: 1,
    prevRevisionId: null, createdBy: "fixture", note: "", createdAt: now,
  },
})) {
  seed.set(db.doc(path), data);
}
await seed.commit();
await rebuildCatalog(db, getStorage().bucket(bucket));

const vite = spawn("node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", port, "--strictPort"], {
  stdio: "inherit",
  env: { ...process.env, VITE_USE_EMULATORS: "true", VITE_FEATURE_FLAG_COLLAB_FLOW: "true" },
});

function observeCatalog(page) {
  const stats = { files: 0, projects: 0, queries: [], documents: [] };
  page.on("request", (request) => {
    if (catalogUrl.test(request.url())) { stats.files++; }
    if (!new URL(request.url()).pathname.endsWith("/Listen/channel")) { return; }
    for (const [key, data] of new URLSearchParams(request.postData() ?? "")) {
      if (!/^req\d+___data__$/.test(key)) { continue; }
      const target = JSON.parse(data).addTarget;
      const query = target?.query?.structuredQuery;
      if (query?.from?.some(({ collectionId }) => collectionId === "scores")) {
        stats.queries.push(query.where?.unaryFilter?.field?.fieldPath);
      }
      if (query?.from?.some(({ collectionId }) => collectionId === "projects")) {
        stats.projects++;
      }
      for (const name of target?.documents?.documents ?? []) {
        const path = name.split("/documents/")[1];
        if (path?.startsWith("scores/")) { stats.documents.push(path); }
      }
    }
  });
  return stats;
}

let browser;
try {
  let ready = false;
  for (let i = 0; i < 50 && vite.exitCode === null && !ready; i++) {
    ready = await fetch(site).then((response) => response.ok, () => false);
    if (!ready) { await delay(200); }
  }
  assert(ready, "Vite did not start");
  browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  for (const blocked of [false, true]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    await page.route(catalogUrl, (route) => blocked ? route.fulfill({ status: 404 }) : route.continue());
    if (firestoreHost !== "127.0.0.1:8080") {
      await page.route("http://127.0.0.1:8080/**", (route) => {
        const url = new URL(route.request().url());
        url.host = firestoreHost;
        return route.continue({ url: url.href });
      });
    }
    const stats = observeCatalog(page);
    for (const [path, content, projectQueries] of [
      ["/biblioteca", book, 1], ["/artigos", "Artigos", 0], ["/catalog-demo/livro", book, 0],
    ]) {
      await page.goto(site + path);
      await page.getByText(content, { exact: true }).first().waitFor();
      assert.deepEqual(stats, { files: 0, projects: projectQueries, queries: [], documents: [] }, path);
      stats.projects = 0;
    }
    await page.goto(site);
    const search = page.getByRole("searchbox", { name: "Pesquisar músicas" });
    await search.fill(title);
    await page.getByRole("link", { name: new RegExp(title) }).waitFor();

    await page.getByRole("link", { name: "Artigos", exact: true }).first().click();
    await page.getByRole("heading", { name: "Artigos", exact: true }).waitFor();
    await page.goBack();
    await page.getByRole("link", { name: /Criar um novo caderninho/ }).click();
    await page.waitForURL("**/montar");
    const checkBuilderSearch = async () => {
      await page.getByRole("searchbox", { name: "Search" }).fill(title);
      await page.getByText(title, { exact: true }).first().waitFor();
    };
    const expected = {
      files: 1,
      projects: blocked ? 1 : 0,
      queries: blocked ? ["published.revisionId"] : [],
      documents: blocked ? ["scores/public-score/revisions/r1", "scores/ancestor"] : [],
    };
    await checkBuilderSearch();
    assert.deepEqual(stats, expected, "same tab after leaving and reentering search");

    Object.assign(stats, { files: 0, projects: 0, queries: [], documents: [] });
    await page.reload();
    await checkBuilderSearch();
    assert.deepEqual(stats, expected, "direct builder load");
    await page.close();
    console.log(`ok - catalog ${blocked ? "blocked" : "available"}: routes, search and tab reuse`);
  }
} finally {
  await browser?.close();
  vite.kill();
  await db.terminate();
}
