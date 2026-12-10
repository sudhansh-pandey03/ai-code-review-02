/**
 * Who can open the admin stats page: emails listed in ADMIN_EMAILS
 * (comma separated, e.g. "me@gmail.com,friend@gmail.com"). Empty = nobody.
 */
export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) {
    return false;
  }

  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return admins.includes(email.toLowerCase());
}
