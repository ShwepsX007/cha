import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { messages, chatMembers } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { eq, and } from "drizzle-orm";
import { getFileFromTelegram } from "@/lib/telegram";

/**
 * Streams a voice note back to a chat member.
 *
 * Unlike /api/file/[messageId] (which forces a download for safety), audio is
 * served inline with its real MIME type and Range support, so the <audio>
 * player can seek without downloading the whole recording twice.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ messageId: string }> },
) {
  try {
    const payload = await getCurrentUser();
    if (!payload) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { messageId } = await params;
    if (!/^\d+$/.test(messageId)) {
      return NextResponse.json({ error: "Некорректный ID" }, { status: 400 });
    }
    const msgId = Number(messageId);

    const [msg] = await db
      .select({
        id: messages.id,
        chatId: messages.chatId,
        messageType: messages.messageType,
        mimeType: messages.mimeType,
        telegramFileId: messages.telegramFileId,
      })
      .from(messages)
      .where(eq(messages.id, msgId));

    if (!msg) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (msg.messageType !== "voice") {
      return NextResponse.json({ error: "Not a voice message" }, { status: 400 });
    }

    const [membership] = await db
      .select({ id: chatMembers.id })
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, msg.chatId), eq(chatMembers.userId, payload.userId)));
    if (!membership) {
      return NextResponse.json({ error: "Not a member" }, { status: 403 });
    }

    if (!msg.telegramFileId) {
      return NextResponse.json({ error: "Файл недоступен (хранилище не настроено)" }, { status: 404 });
    }

    const result = await getFileFromTelegram(msg.telegramFileId);
    if (!result) {
      return NextResponse.json({ error: "Не удалось получить запись" }, { status: 502 });
    }

    const buffer = result.buffer;
    const contentType = (msg.mimeType && msg.mimeType.startsWith("audio/"))
      ? msg.mimeType
      : "audio/ogg";

    const headers = new Headers({
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    });

    // Single-range requests only: players ask for one range at a time, and a
    // buffered 20 MB recording makes the slicing trivial.
    const range = req.headers.get("range");
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (match) {
        const hasStart = match[1] !== "";
        const hasEnd = match[2] !== "";
        let start = hasStart ? Number(match[1]) : 0;
        let end = hasEnd ? Number(match[2]) : buffer.length - 1;
        if (!hasStart && hasEnd) {
          start = Math.max(0, buffer.length - Number(match[2]));
          end = buffer.length - 1;
        }
        if (start > end || start >= buffer.length) {
          return new NextResponse(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${buffer.length}` },
          });
        }
        end = Math.min(end, buffer.length - 1);
        const chunk = buffer.subarray(start, end + 1);
        headers.set("Content-Range", `bytes ${start}-${end}/${buffer.length}`);
        headers.set("Content-Length", String(chunk.length));
        return new NextResponse(new Uint8Array(chunk), { status: 206, headers });
      }
    }

    headers.set("Content-Length", String(buffer.length));
    return new NextResponse(new Uint8Array(buffer), { status: 200, headers });
  } catch (error) {
    console.error("Voice download error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
