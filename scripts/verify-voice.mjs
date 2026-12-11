/**
 * End-to-end check for voice messages + admin privacy, run on the server:
 *   node /tmp/verify-voice.mjs
 *
 * Creates two throwaway accounts, sends a real OGG/Opus voice note through
 * /api/upload, plays it back through /api/voice, checks Range support and that
 * the admin moderation endpoint exposes no message content, then cleans up.
 */
import "dotenv/config";
import pg from "pg";
import bcrypt from "bcryptjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.VERIFY_BASE || "http://127.0.0.1:8010";
const suffix = Date.now().toString(36);
const userA = `voice_a_${suffix}`;
const userB = `voice_b_${suffix}`;
const password = "Smoke-test-12345";

let failures = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : ` — ${extra}`}`);
  if (!ok) failures += 1;
}

async function login(username) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const setCookie = res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  return { res, cookie, body: await res.json().catch(() => ({})) };
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

let aId = null;
let bId = null;
let chatId = null;

try {
  const hash = await bcrypt.hash(password, 10);
  const a = await client.query(
    "insert into users (username, display_name, password_hash, role) values ($1,$2,$3,'user') returning id",
    [userA, "Voice A", hash],
  );
  const b = await client.query(
    "insert into users (username, display_name, password_hash, role) values ($1,$2,$3,'user') returning id",
    [userB, "Voice B", hash],
  );
  aId = a.rows[0].id;
  bId = b.rows[0].id;

  const sessionA = await login(userA);
  const sessionB = await login(userB);
  check("both test accounts can log in", sessionA.res.ok && sessionB.res.ok);

  const chatRes = await fetch(`${BASE}/api/chats`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: sessionA.cookie },
    body: JSON.stringify({ targetUserId: bId }),
  });
  const chatBody = await chatRes.json();
  chatId = chatBody?.chat?.id;
  check("direct chat created", Boolean(chatId), `HTTP ${chatRes.status}`);

  // A real 2-second Opus recording, produced by ffmpeg on the server.
  const dir = mkdtempSync(join(tmpdir(), "verify-voice-"));
  const oggPath = join(dir, "voice.ogg");
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
    "-c:a", "libopus", "-b:a", "48k", "-ac", "1", "-ar", "48000",
    oggPath,
  ]);
  const ogg = readFileSync(oggPath);
  rmSync(dir, { recursive: true, force: true });
  check("test recording generated", ogg.length > 1000, `${ogg.length} bytes`);

  const form = new FormData();
  form.append("file", new Blob([ogg], { type: "audio/ogg" }), "voice.ogg");
  form.append("chatId", String(chatId));
  form.append("kind", "voice");
  form.append("duration", "2");
  const uploadRes = await fetch(`${BASE}/api/upload`, {
    method: "POST",
    headers: { cookie: sessionA.cookie },
    body: form,
  });
  const uploadBody = await uploadRes.json().catch(() => ({}));
  check("voice upload accepted", uploadRes.ok, `HTTP ${uploadRes.status} ${JSON.stringify(uploadBody).slice(0, 200)}`);
  const voiceId = uploadBody?.message?.id;
  check("voice message stored as 'voice'", uploadBody?.message?.messageType === "voice");
  check("duration saved", uploadBody?.message?.durationSeconds === 2, String(uploadBody?.message?.durationSeconds));
  check("transcoded or stored with audio mime",
    typeof uploadBody?.message?.mimeType === "string" && uploadBody.message.mimeType.startsWith("audio/"),
    String(uploadBody?.message?.mimeType));
  console.log(`      transcoded=${uploadBody?.transcoded} mime=${uploadBody?.message?.mimeType} size=${uploadBody?.message?.fileSize}`);

  const timeline = await fetch(`${BASE}/api/messages?chatId=${chatId}`, {
    headers: { cookie: sessionB.cookie },
  });
  const timelineBody = await timeline.json();
  check("recipient sees the voice message",
    Array.isArray(timelineBody?.messages) && timelineBody.messages.some((m) => m.id === voiceId));

  const playback = await fetch(`${BASE}/api/voice/${voiceId}`, { headers: { cookie: sessionB.cookie } });
  const audio = Buffer.from(await playback.arrayBuffer());
  // The stored file is the transcoded OGG, so its size differs from the source
  // recording; compare it with the size the API reported for the message.
  const storedSize = Number(uploadBody?.message?.fileSize) || 0;
  check("voice playback returns the stored audio",
    playback.ok && audio.length > 1000 && (storedSize === 0 || audio.length === storedSize),
    `HTTP ${playback.status} ${audio.length}/${storedSize} ${playback.headers.get("content-type")}`);
  check("voice playback is served as audio",
    (playback.headers.get("content-type") || "").startsWith("audio/"),
    String(playback.headers.get("content-type")));

  const range = await fetch(`${BASE}/api/voice/${voiceId}`, {
    headers: { cookie: sessionB.cookie, range: "bytes=0-99" },
  });
  check("Range request answered with 206", range.status === 206, `HTTP ${range.status}`);

  const stranger = await fetch(`${BASE}/api/voice/${voiceId}`);
  check("voice requires authentication", stranger.status === 401, `HTTP ${stranger.status}`);

  // Voice notes must not bypass the text-only checks of the old endpoint.
  const emptyUpload = new FormData();
  emptyUpload.append("file", new Blob([Buffer.alloc(64)], { type: "image/png" }), "x.png");
  emptyUpload.append("chatId", String(chatId));
  emptyUpload.append("kind", "voice");
  emptyUpload.append("duration", "2");
  const notAudio = await fetch(`${BASE}/api/upload`, {
    method: "POST",
    headers: { cookie: sessionA.cookie },
    body: emptyUpload,
  });
  check("non-audio file rejected as a voice note", notAudio.status === 400, `HTTP ${notAudio.status}`);

  // Admin privacy: the moderation endpoint must expose counters only.
  await client.query("update users set role = 'admin' where id = $1", [aId]);
  const adminSession = await login(userA);
  const moderation = await fetch(`${BASE}/api/admin/moderation`, {
    headers: { cookie: adminSession.cookie },
  });
  const moderationBody = await moderation.json().catch(() => ({}));
  const text = JSON.stringify(moderationBody);
  check("admin moderation endpoint responds", moderation.ok, `HTTP ${moderation.status}`);
  check("admin response has no message rows", Array.isArray(moderationBody?.chats) && !("messages" in moderationBody));
  check("admin response has no message text or filenames",
    !text.includes("voice.ogg") && !/"content"/.test(text) && !/"fileName"/.test(text));
  check("admin still sees counters",
    Array.isArray(moderationBody?.chats) && typeof moderationBody.chats[0]?.messageCount === "number");
} catch (error) {
  console.error("VERIFY ERROR:", error);
  failures += 1;
} finally {
  // Cleanup: drop the throwaway accounts (their chats, members and messages
  // cascade) and the Telegram copy of the test voice note.
  try {
    if (chatId) {
      const rows = await client.query("select telegram_message_id from messages where chat_id = $1", [chatId]);
      for (const row of rows.rows) {
        if (row.telegram_message_id && process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
          await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/deleteMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, message_id: row.telegram_message_id }),
          }).catch(() => undefined);
        }
      }
    }
    await client.query("delete from chats where id = $1", [chatId].filter(Boolean));
    await client.query("delete from users where id = any($1::int[])", [[aId, bId].filter(Boolean)]);
    console.log("cleanup: test users and chats removed");
  } catch (error) {
    console.error("cleanup failed:", error?.message || error);
  }
  await client.end();
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
