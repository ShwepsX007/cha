-- 0013: voice messages + removal of the public ("general") chat.
--
-- Voice notes are stored exactly like other attachments (Telegram file
-- storage + a PostgreSQL row) and only need their duration for the UI.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS duration_seconds integer;

-- The public chat is no longer part of the product. The rows themselves are
-- removed by scripts/remove-public-chat.mjs, which also deletes the Telegram
-- copies of every attachment; this block is the idempotent safety net.
DELETE FROM chats WHERE is_general = true;

ALTER TABLE chats DROP COLUMN IF EXISTS is_general;
