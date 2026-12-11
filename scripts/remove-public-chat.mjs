/**
 * One-off removal of the public ("general") chat, including every message and
 * the Telegram copies of its attachments.
 *
 * Run this BEFORE applying drizzle/0013 (which drops the is_general column):
 *
 *   node scripts/remove-public-chat.mjs            # delete public chats
 *   node scripts/remove-public-chat.mjs --dry-run  # only report what would go
 *
 * Plain Node ESM (like db-setup.mjs) so it works with `npm ci --omit=dev`.
 * It is idempotent: after the first run there is nothing left to delete, and
 * once the column is gone the script simply reports that.
 */
import "dotenv/config";
import pg from "pg";

const dryRun = process.argv.includes("--dry-run");
const databaseUrl = process.env.DATABASE_URL?.trim();
const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
const storageChatId = process.env.TELEGRAM_CHAT_ID?.trim() || "";

if (!databaseUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

async function deleteTelegramMessage(messageId) {
  if (!botToken || !storageChatId || !Number.isSafeInteger(messageId)) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/deleteMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: storageChatId, message_id: messageId }),
    });
    const data = await res.json().catch(() => null);
    return Boolean(data?.ok);
  } catch {
    return false;
  }
}

async function main() {
  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  await client.connect();

  try {
    const column = await client.query(
      "select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chats' and column_name = 'is_general'",
    );
    if (column.rowCount === 0) {
      console.log("Column chats.is_general is already gone — nothing to remove.");
      return;
    }

    const chats = await client.query("select id, name from chats where is_general = true order by id");
    if (chats.rowCount === 0) {
      console.log("No public chats found — nothing to remove.");
      return;
    }

    for (const chat of chats.rows) {
      const [messageStats] = (
        await client.query(
          `select count(*)::int as total,
                  count(telegram_message_id)::int as stored
             from messages where chat_id = $1`,
          [chat.id],
        )
      ).rows;

      console.log(
        `Public chat #${chat.id} «${chat.name ?? ""}»: ${messageStats.total} messages, ` +
        `${messageStats.stored} Telegram attachments`,
      );

      if (dryRun) continue;

      // Telegram copies first: after the rows are gone we can no longer find
      // their ids, and orphaned files would stay in the storage chat forever.
      const attachments = await client.query(
        "select telegram_message_id from messages where chat_id = $1 and telegram_message_id is not null",
        [chat.id],
      );
      let removed = 0;
      for (const row of attachments.rows) {
        if (await deleteTelegramMessage(Number(row.telegram_message_id))) removed += 1;
      }

      // ON DELETE CASCADE clears messages, members, receipts and subscriptions.
      await client.query("delete from chats where id = $1", [chat.id]);
      console.log(`  deleted: chat row, ${messageStats.total} messages, ${removed} Telegram files`);
    }

    if (!dryRun) {
      const left = await client.query("select count(*)::int as n from chats where is_general = true");
      console.log(`Remaining public chats: ${left.rows[0].n}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Failed: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
