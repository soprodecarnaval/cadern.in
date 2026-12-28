import { initializeApp } from "firebase-admin/app";
import { getFirestore, type DocumentSnapshot } from
  "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { setGlobalOptions } from "firebase-functions";
import { error, info } from "firebase-functions/logger";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { sendAuthActionEmail } from "./authEmail";
import { catalogIncludes, joinCalls, rebuildCatalog } from "./catalogStorage";
import { deliverInvitationEmail } from "./invitationEmail";
import { transferProjectOwnershipHandler } from "./projectAdministration";
import {
  claimProjectInvitationsHandler,
  inviteProjectMemberHandler,
} from "./projectInvitations";
import { transactionalMailer, transactionalSmtp } from "./transactionalSmtp";
import {
  projectChangesCatalog,
  scoreChangesCatalog,
} from "./publishedCatalog";
import {
  onProjectWritten,
  onScoreWritten,
  onSongbookWritten,
} from "./publishedScores";

initializeApp();

// Same region as Firestore (firebase.json). `maxInstances` caps cost under
// unexpected traffic; override per function where needed.
setGlobalOptions({ region: "southamerica-east1", maxInstances: 10 });

export { swapSongbookEntryToFork } from "./swapSongbookEntry";
export { changeScoreReviewRequest } from "./scoreReviewRequests";
export { saveFeaturedSongbooks } from "./saveFeaturedSongbooks";
export {
  listSiteAdminData, unpublishSiteAdminSongbook,
} from "./siteAdministration";

export const transferProjectOwnership = onCall(async ({ auth, data }) => {
  await transferProjectOwnershipHandler(auth?.uid, data);
  return null;
});

export const inviteProjectMember = onCall({ secrets: [transactionalSmtp] },
  ({ auth, data }) =>
    inviteProjectMemberHandler(auth?.uid, data, transactionalMailer),
);

export const claimProjectInvitations = onCall(async ({ auth }) => {
  await claimProjectInvitationsHandler(auth?.uid);
  return null;
});

export const sendAuthEmail = onCall({ secrets: [transactionalSmtp] },
  async (request) => {
    const mailer = transactionalMailer();
    if (!mailer?.authEmails) {
      throw new HttpsError("unavailable", "Custom auth emails are disabled.");
    }
    await sendAuthActionEmail(request.auth?.uid, request.data, mailer);
    return null;
  },
);

export const sendProjectInvitationEmail = onDocumentWritten({
  document: "projects/{projectId}/invitations/{uid}",
  secrets: [transactionalSmtp],
  retry: true,
}, async (event) => {
  const mailer = transactionalMailer();
  if (!mailer) {
    return;
  }
  await deliverInvitationEmail(event.data?.before, event.data?.after,
    mailer.site, async (message) => {
      try {
        await mailer.send(message);
      } catch {
        // SMTP may have accepted the message before the connection failed.
        // Do not retry an ambiguous send or log recipient/provider details.
        error("Invitation email handoff failed", {
          eventId: event.id,
          projectId: event.params.projectId,
        });
      }
    });
});

// Keep scores.published in sync (collab-flow §2.2.1). The handlers ignore
// writes to `published` itself, so their own updates don't loop.
export const syncPublishedScoresOnSongbook = onDocumentWritten(
  "songbooks/{songbookId}",
  async (event) => {
    await onSongbookWritten(getFirestore(), event.params.songbookId,
      event.data?.before.data(), event.data?.after.data());
  },
);

export const syncPublishedScoresOnScore = onDocumentWritten(
  "scores/{scoreId}",
  async (event) => {
    await onScoreWritten(getFirestore(), event.params.scoreId,
      event.data?.before.data(), event.data?.after.data());
  },
);

export const syncPublishedScoresOnProject = onDocumentWritten(
  "projects/{projectId}",
  async (event) => {
    await onProjectWritten(getFirestore(), event.params.projectId,
      event.data?.before.data(), event.data?.after.data());
  },
);

// The published catalog the web app downloads (task 037). Publishing one
// songbook writes a marker on each of its scores, so one instance takes all
// the events and joins those that arrive together into one rebuild.
const catalogTrigger = {
  maxInstances: 1,
  concurrency: 80,
  memory: "512MiB",
  timeoutSeconds: 120,
  retry: true,
} as const;
const CATALOG_JOIN_MS = 10_000;
// Every retry rereads the scores: stop when failures persist. The next change
// or deploy rebuilds everything anyway.
const CATALOG_RETRY_MS = 60 * 60 * 1000;

const joinedRebuild = joinCalls(CATALOG_JOIN_MS, async () => {
  const { catalog, bytes, reads } = await rebuildCatalog(
    getFirestore(), getStorage().bucket());
  info("Published catalog rebuilt", {
    scores: catalog.scores.length, bytes, reads,
  });
});

const updateCatalog = async (
  time: string,
  after: DocumentSnapshot | undefined,
) => {
  if (Date.now() - Date.parse(time) > CATALOG_RETRY_MS) {
    error("Published catalog is out of date; run rebuild:catalog", { time });
    return;
  }
  if (!await catalogIncludes(getStorage().bucket(), after)) {
    await joinedRebuild();
  }
};

export const updateCatalogOnScore = onDocumentWritten(
  { ...catalogTrigger, document: "scores/{scoreId}" },
  async ({ data, time }) => {
    if (scoreChangesCatalog(data?.before.data(), data?.after.data())) {
      await updateCatalog(time, data?.after);
    }
  },
);

export const updateCatalogOnProject = onDocumentWritten(
  { ...catalogTrigger, document: "projects/{projectId}" },
  async ({ data, time }) => {
    if (projectChangesCatalog(data?.before.data(), data?.after.data())) {
      await updateCatalog(time, data?.after);
    }
  },
);
