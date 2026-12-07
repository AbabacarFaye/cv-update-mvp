import { readWorkspaceProfile } from "./profile";
import { Workspace } from "./workspace";
export default async function Page() {
  return <Workspace initial={await readWorkspaceProfile()} />;
}
