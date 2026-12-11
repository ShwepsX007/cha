import { NextRequest, NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages, users } from "@/db/schema";
import { requireAdmin, writeAdminAuditLog } from "@/lib/admin";

export const dynamic = "force-dynamic";

/**
 * Admin moderation.
 *
 * Privacy rule of this product: an administrator may manage chats and accounts,
 * but must never read users' messages or attachments. That is why there is no
 * endpoint (and no UI) that returns message text or files here: the GET below
 * exposes only counters, and the POST actions delete whole conversations
 * without revealing their content.
 */
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.admin) return auth.response;

  try {
    const chatRows = await db
      .select({
        id: chats.id,
        name: chats.name,
        isGroup: chats.isGroup,
        createdAt: chats.createdAt,
        memberCount: sql<number>`(select count(*) from chat_members where chat_members.chat_id = ${chats.id})`,
        messageCount: sql<number>`(select count(*) from messages where messages.chat_id = ${chats.id})`,
        lastMessageAt: sql<string | null>`(select max(created_at) from messages where messages.chat_id = ${chats.id})`,
      })
      .from(chats)
      .orderBy(desc(chats.createdAt))
      .limit(500);

    const [totals] = await db
      .select({
        messages: sql<number>`(select count(*) from messages)`,
        users: sql<number>`(select count(*) from users)`,
        chats: sql<number>`(select count(*) from chats)`,
      })
      .from(sql`(select 1) as one`);

    return NextResponse.json(
      {
        chats: chatRows.map((row) => ({
          ...row,
          memberCount: Number(row.memberCount),
          messageCount: Number(row.messageCount),
          lastMessageAt: row.lastMessageAt ?? null,
        })),
        totals: {
          messages: Number(totals?.messages ?? 0),
          users: Number(totals?.users ?? 0),
          chats: Number(totals?.chats ?? 0),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Admin moderation load error:", error);
    return NextResponse.json({ error: "Не удалось загрузить данные модерации" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.admin) return auth.response;

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  }
  const input = body as { action?: unknown; chatId?: unknown; senderId?: unknown };

  try {
    if (input.action === "clear_chat") {
      const chatId = Number(input.chatId);
      if (!Number.isSafeInteger(chatId) || chatId <= 0) {
        return NextResponse.json({ error: "Некорректный ID чата" }, { status: 400 });
      }
      const [chat] = await db.select({ id: chats.id, name: chats.name })
        .from(chats).where(eq(chats.id, chatId));
      if (!chat) return NextResponse.json({ error: "Чат не найден" }, { status: 404 });

      const deleted = await db.delete(messages).where(eq(messages.chatId, chatId)).returning({ id: messages.id });
      await writeAdminAuditLog({
        adminId: auth.admin.id,
        action: "moderation.clear_chat",
        targetType: "chat",
        targetId: String(chatId),
        details: { name: chat.name, deletedMessages: deleted.length },
      });
      return NextResponse.json({ success: true, deletedMessages: deleted.length });
    }

    if (input.action === "delete_user_messages") {
      const senderId = Number(input.senderId);
      if (!Number.isSafeInteger(senderId) || senderId <= 0) {
        return NextResponse.json({ error: "Некорректный ID пользователя" }, { status: 400 });
      }
      const [sender] = await db.select({ id: users.id, username: users.username })
        .from(users).where(eq(users.id, senderId));
      if (!sender) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 });
      const deleted = await db.delete(messages).where(eq(messages.senderId, senderId)).returning({ id: messages.id });
      await writeAdminAuditLog({
        adminId: auth.admin.id,
        action: "moderation.delete_user_messages",
        targetType: "user",
        targetId: String(senderId),
        details: { username: sender.username, deletedMessages: deleted.length },
      });
      return NextResponse.json({ success: true, deletedMessages: deleted.length });
    }

    return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
  } catch (error) {
    console.error("Admin moderation action error:", error);
    return NextResponse.json({ error: "Не удалось выполнить действие модерации" }, { status: 500 });
  }
}
