import { useAuth } from "../../../../auth";
import * as services from "../../../../lib/db";
import { ProjectSettingsPageView } from "./ProjectSettingsPageView";

export function ProjectSettingsPage() {
  const { currentUser } = useAuth();
  return (
    <ProjectSettingsPageView
      services={services}
      currentUser={currentUser}
    />
  );
}
