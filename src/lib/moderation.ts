import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

/**
 * Account-level restriction: while a ban is active the user cannot send
 * messages, voice notes or attachments anywhere. Admins can still read nothing
 * of what was sent before — the ban only blocks new writes.
 */
export async function getActiveBan(userId: number) {
  const [user] = await db
    .select({ bannedUntil: users.bannedUntil, banReason: users.banReason })
    .from(users)
    .where(eq(users.id, userId));

  if (!user?.bannedUntil) return null;
  const bannedUntil = user.bannedUntil instanceof Date ? user.bannedUntil : new Date(user.bannedUntil);
  if (!Number.isFinite(bannedUntil.getTime()) || bannedUntil.getTime() <= Date.now()) return null;
  return { bannedUntil, banReason: user.banReason };
}
