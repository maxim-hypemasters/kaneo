import { and, eq } from "drizzle-orm";
import db, { schema } from "../database";
import { getUserSession } from "./get-user-session";

// Better Auth 1.6 never says which app a device request comes from, so nobody
// could tell their own from an attacker's (GHSA-q84f-53jg-9ppm). Like its 1.7,
// tell only the account that opened the request.
export async function withDeviceRequestClient(
  response: Response,
  userCode: string,
  requestHeaders: Headers,
): Promise<Response> {
  if (!response.ok) return response;
  const session = await getUserSession(requestHeaders);
  if (!session?.user) return response;
  const request = await db.query.deviceCodeTable.findFirst({
    columns: { clientId: true, scope: true },
    where: and(
      eq(schema.deviceCodeTable.userCode, userCode.replaceAll("-", "")),
      eq(schema.deviceCodeTable.userId, session.user.id),
    ),
  });
  if (!request) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return Response.json(
    {
      ...(await response.json()),
      client_id: request.clientId,
      scope: request.scope,
    },
    { status: response.status, headers },
  );
}
