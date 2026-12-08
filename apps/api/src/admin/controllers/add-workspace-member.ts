import { addWorkspaceMember as addMember } from "../../workspace-members/add-workspace-member";
import listWorkspaceMembers from "./list-workspace-members";

async function addWorkspaceMember(request: {
  workspaceId: string;
  userId: string;
  role: string;
}) {
  await addMember(request);
  return listWorkspaceMembers(request.workspaceId);
}

export default addWorkspaceMember;
