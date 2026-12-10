// Applies pending Prisma migrations during the Vercel *production* build.
//
// Why: the Neon database is not reachable from every network (some ISPs block
// it), so running `npx prisma migrate deploy` by hand isn't always possible.
// Vercel's build machine can always reach it, so the build does it instead.
//
// Only on production (VERCEL_ENV=production), so preview builds never change
// the live database. Locally this script does nothing.
import { execSync } from "node:child_process";

if (process.env.VERCEL_ENV !== "production") {
  console.log("Skipping prisma migrate deploy (not a Vercel production build).");
  process.exit(0);
}

execSync("npx prisma migrate deploy", { stdio: "inherit" });
