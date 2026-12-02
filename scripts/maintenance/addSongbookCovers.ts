/**
 * Adds cover images to a songbook: uploads them and creates a new songbook
 * revision with the current one's entries, pins and print settings and the
 * new covers — the same version a cover save on Gerenciar creates. For
 * songbooks from before covers were saved, without going through the project's
 * admin role.
 *
 * Dry run by default; `--execute` uploads and writes.
 *
 *   npm run covers:add -- --songbook=garota/2025 --dir=/caminho/para/capas-garota-2025
 *   npm run covers:add -- --songbook=carnaval-bh/2024 \
 *     --file=/caminho/para/capa_carnaval_2024.jpeg \
 *     --instruments=trompete,trombone --execute
 *
 * --dir      Every PNG/JPEG in the folder named capa_<bloco>_<ano>_<instrumento>
 *            (underscores for spaces, e.g. capa_garota_2025_sax_alto.png).
 * --file     One image for the instruments listed in --instruments.
 * --replace  Also replace instruments that already have a cover (default: keep).
 * --execute  Upload and write. Without it, only prints the plan.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getDownloadURL, getStorage } from "firebase-admin/storage";
import { zInstrument } from "../../types/instrument";
import {
  zSongbookDoc,
  zSongbookRevisionData,
  zSongbookRevisionDoc,
} from "../../types/docs";
import { newRevisionId, revisionSlug } from "../../src/lib/revisionId";
import { slugify } from "../../src/lib/slugify";
import { songbookRevisionStoragePath } from "../../src/lib/storagePaths";
import { CADERNIN_UID, FIRESTORE_DATABASE_ID } from "../lib/env";
import { initAdminApp } from "../lib/firebaseAdmin";
import {
  coverContentType,
  coverExtension,
  coverInstrument,
  coverNote,
  planCovers,
  type CoverFile,
} from "./lib/songbookCovers";

const { values: args } = parseArgs({
  options: {
    songbook: { type: "string" },
    dir: { type: "string" },
    file: { type: "string" },
    instruments: { type: "string" },
    replace: { type: "boolean", default: false },
    execute: { type: "boolean", default: false },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** The covers to add, from --dir or from --file with --instruments. */
function readCoverFiles(): CoverFile[] {
  if (args.dir && args.file) {
    fail("Use --dir ou --file, não os dois.");
  }
  if (args.dir) {
    const dir = resolve(args.dir);
    const covers: CoverFile[] = [];
    for (const name of readdirSync(dir).sort()) {
      const file = join(dir, name);
      if (!statSync(file).isFile() || !coverContentType(name)) {
        continue;
      }
      const instrument = coverInstrument(name);
      if (!instrument) {
        fail(`${name}: o nome não termina num instrumento (capa_<bloco>_<ano>_<instrumento>). Use --file com --instruments.`);
      }
      covers.push({ instrument, file });
    }
    if (covers.length === 0) {
      fail(`Nenhuma imagem PNG ou JPEG em ${dir}.`);
    }
    return covers;
  }
  if (args.file) {
    const file = resolve(args.file);
    if (!coverContentType(file)) {
      fail(`${file}: use uma imagem PNG ou JPEG.`);
    }
    if (!args.instruments) {
      fail("--file precisa de --instruments, por exemplo --instruments=trompete,trombone.");
    }
    return args.instruments.split(",").map((name) => {
      const parsed = zInstrument.safeParse(name.trim());
      if (!parsed.success) {
        fail(`Instrumento desconhecido: "${name}". Opções: ${zInstrument.options.join(", ")}.`);
      }
      return { instrument: parsed.data, file };
    });
  }
  fail("Informe --dir ou --file.");
}

async function main(): Promise<void> {
  const [projectId, slug, ...rest] = (args.songbook ?? "").split("/");
  if (!projectId || !slug || rest.length > 0) {
    fail("Informe o caderninho como --songbook=<projeto>/<caderninho>, por exemplo --songbook=garota/2025.");
  }
  const files = readCoverFiles();

  initAdminApp();
  const db = getFirestore(FIRESTORE_DATABASE_ID);
  const bucket = getStorage().bucket();

  // Deterministic id, as songbookId() in src/lib/db.ts.
  const id = `${projectId}~${slug}`;
  const songbookRef = db.collection("songbooks").doc(id);
  const songbookSnap = await songbookRef.get();
  if (!songbookSnap.exists) {
    fail(`Caderninho ${projectId}/${slug} não encontrado.`);
  }
  const songbook = zSongbookDoc.parse(songbookSnap.data());
  if (songbook.deletedAt) {
    fail(`Caderninho ${projectId}/${slug} foi excluído.`);
  }
  const baseRevisionId = songbook.currentRevisionId;
  const revisionsRef = songbookRef.collection("songbookRevisions");
  const current = zSongbookRevisionDoc.parse(
    (await revisionsRef.doc(baseRevisionId).get()).data(),
  );

  const plan = planCovers(current.covers, files, args.replace === true);
  console.log(`${songbook.title} (${projectId}/${slug}), versão ${current.revisionNumber}`);
  const show = (label: string, covers: CoverFile[]) =>
    covers.forEach((c) => console.log(`  ${label} ${c.instrument.padEnd(10)} ${c.file}`));
  show("adicionar", plan.add);
  show("substituir", plan.replace);
  show("manter   ", plan.keep);
  if (plan.keep.length > 0) {
    console.log("  (já têm capa: use --replace para trocar)");
  }

  const changes = [...plan.add, ...plan.replace];
  if (changes.length === 0) {
    console.log("\nNada a mudar.");
    return;
  }
  if (args.execute !== true) {
    console.log(`\nSimulação: nada foi enviado. Rode de novo com --execute para criar a versão ${current.revisionNumber + 1}.`);
    return;
  }

  // Upload under the new revision's path first, as the site does.
  const revisionId = newRevisionId(revisionSlug(songbook.title, new Date()));
  const base = songbookRevisionStoragePath(projectId, id, revisionId);
  const covers = { ...current.covers };
  for (const { instrument, file } of changes) {
    const contentType = coverContentType(file)!;
    const path = `${base}/covers/${slugify(instrument)}.${coverExtension(contentType)}`;
    const ref = bucket.file(path);
    await ref.save(readFileSync(file), { contentType, resumable: false });
    covers[instrument] = { path, url: await getDownloadURL(ref) };
    console.log(`  enviada ${path}`);
  }

  // As createSongbookRevision in src/lib/db.ts: on top of the current
  // revision, in one transaction. If someone saved meanwhile, stop rather
  // than drop their change.
  await db.runTransaction(async (tx) => {
    const latest = zSongbookDoc.parse((await tx.get(songbookRef)).data());
    if (latest.currentRevisionId !== baseRevisionId) {
      throw new Error(
        "O caderninho mudou durante o envio. Nada foi gravado; rode de novo " +
          `(os arquivos enviados em ${base} ficam sem uso).`,
      );
    }
    tx.set(revisionsRef.doc(revisionId), {
      ...zSongbookRevisionData.parse({
        entries: current.entries,
        pins: current.pins,
        covers,
        // Left out when there are none: Firestore rejects undefined.
        ...(current.print ? { print: current.print } : {}),
        revisionNumber: current.revisionNumber + 1,
        prevRevisionId: baseRevisionId,
        createdBy: CADERNIN_UID,
        note: coverNote(changes.map((c) => c.instrument)),
      }),
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(songbookRef, {
      currentRevisionId: revisionId,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  console.log(`\nVersão ${current.revisionNumber + 1} criada (${revisionId}).`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
