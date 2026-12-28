import { readFileSync } from "node:fs";
import { applicationDefault, initializeApp } from "firebase-admin/app";

/**
 * Initializes the Admin SDK against SCRIPTS_FIREBASE_PROJECT_ID and refuses a
 * key that belongs to another project.
 * @return {string} The project id.
 */
export function initAdminApp(): string {
  const projectId = process.env.SCRIPTS_FIREBASE_PROJECT_ID;
  if (!projectId) {
    throw new Error("SCRIPTS_FIREBASE_PROJECT_ID is not set.");
  }
  const credentials = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credentials) {
    const key = JSON.parse(readFileSync(credentials, "utf8"));
    if (key.project_id && key.project_id !== projectId) {
      throw new Error(`${credentials} is for "${key.project_id}", ` +
        `but SCRIPTS_FIREBASE_PROJECT_ID is "${projectId}".`);
    }
  }
  initializeApp({ credential: applicationDefault(), projectId });
  return projectId;
}
