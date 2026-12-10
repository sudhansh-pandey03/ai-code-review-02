import { timingSafeEqual } from "crypto";

import { getAppStats } from "@/features/metrics/server/get-stats";

/**
 * GET /api/admin/stats -> app-wide numbers (users, reviews, latency).
 * Only for the owner: send header  Authorization: Bearer <ADMIN_STATS_TOKEN>
 */
function isAuthorized(request: Request): boolean {
  const token = process.env.ADMIN_STATS_TOKEN;

  // No token configured = endpoint is switched off.
  if (!token) {
    return false;
  }

  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${token}`);
  const received = Buffer.from(header);

  // timingSafeEqual stops attackers from guessing the token by measuring response time.
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": "Bearer" } }
    );
  }

  const stats = await getAppStats();
  return Response.json(stats);
}
