import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Hard limit for a single voice note (also enforced by the API). */
export const MAX_VOICE_SECONDS = 300;

/** Anything longer than this is refused instead of being transcoded forever. */
export const MAX_VOICE_BYTES = 20 * 1024 * 1024;

const TRANSCODE_TIMEOUT_MS = 90_000;

/**
 * Re-encodes whatever the browser recorded (webm/opus, mp4/aac, ogg) into a
 * mono 48 kHz OGG/Opus file. That format is what Telegram's `sendVoice`
 * expects and what every Android/iOS browser can play back.
 *
 * Returns `null` when ffmpeg is missing or refuses the input: the caller then
 * stores the original recording, so voice messages keep working even on a
 * server without ffmpeg (the browser's own webm/opus plays fine in Chromium).
 */
export async function transcodeToOpus(input: Buffer): Promise<Buffer | null> {
  let dir: string | null = null;
  try {
    dir = await mkdtemp(join(tmpdir(), "chata-voice-"));
    const inputPath = join(dir, "input.bin");
    const outputPath = join(dir, "output.ogg");
    await writeFile(inputPath, input);

    const ok = await runFfmpeg([
      "-hide_banner",
      "-loglevel", "error",
      "-y",
      "-i", inputPath,
      "-vn",
      "-ac", "1",
      "-ar", "48000",
      "-c:a", "libopus",
      "-b:a", "48k",
      "-application", "voip",
      "-f", "ogg",
      outputPath,
    ]);

    if (!ok) return null;
    const result = await readFile(outputPath);
    return result.length > 0 ? result : null;
  } catch {
    return null;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function runFfmpeg(args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let child;
    try {
      child = spawn("ffmpeg", args, { stdio: "ignore" });
    } catch {
      finish(false);
      return;
    }

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(false);
    }, TRANSCODE_TIMEOUT_MS);

    child.on("error", () => {
      clearTimeout(timer);
      finish(false);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      finish(code === 0);
    });
  });
}
