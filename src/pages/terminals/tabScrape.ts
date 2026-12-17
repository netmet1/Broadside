/**
 * What a tab's own screen says about where it is and what it last ran, for
 * "Save as profile" on a tab.
 *
 * Neither a local shell nor a host tells Broadside its working folder or the
 * commands typed into it, so this reads the prompt lines off the terminal's
 * screen instead: `PS C:\work> npm test`, `C:\work>dir`, `me@box:~/app$ make`.
 * Anything it cannot read comes back empty, and the profile form opens with
 * that field blank for the operator to fill. Nothing here is ever run: it only
 * fills in a form that is shown before anything is saved.
 *
 * Pure, so `npm run test:terminals` can check it with no terminal.
 */

/** One logical line of the screen (wrapped rows joined), right-trimmed. */
export type ScreenLines = {
  lines: string[];
  /** Index in `lines` of the line the cursor is on. */
  cursor: number;
};

/** A prompt line, split into the folder it shows and what was typed after
 * it. `cwd` is empty when the prompt shows no usable folder. */
type Prompt = { cwd: string; command: string };

/** PowerShell: `PS C:\work> cmd`, maybe after a `(venv) ` marker. */
const PS_PROMPT = /^(?:\([^)]*\)\s+)?PS ([^>]+)> ?(.*)$/;
/** Command Prompt: `C:\work>cmd`. */
const CMD_PROMPT = /^([A-Za-z]:\\[^>]*)>(.*)$/;
/** bash and friends, the Debian/Ubuntu default: `me@box:~/app$ cmd`. */
const POSIX_PROMPT = /^(?:\([^)]*\)\s+)?[\w.-]+@[\w.-]+:([^$#\s][^$#]*)[$#] ?(.*)$/;
/** Red Hat's default, `[me@box app]$ cmd`: the folder is only its last part,
 * which cannot be opened, so only the command is kept. */
const BRACKET_PROMPT = /^(?:\([^)]*\)\s+)?\[[\w.-]+@[\w.-]+ [^\]]*\][$#] ?(.*)$/;
/** fish: `me@box ~/app> cmd`. */
const FISH_PROMPT = /^[\w.-]+@[\w.-]+ ([~/][^>]*)> ?(.*)$/;
/** Git Bash puts the folder on a line of its own (`me@box MINGW64 ~/app`) and
 * the `$ cmd` on the next. */
const MINGW_HEADER = /^[\w.-]+@[\w.-]+ MINGW(?:64|32) (\S.*)$/;
const DOLLAR_LINE = /^[$#] ?(.*)$/;

function readPrompt(lines: string[], i: number): Prompt | null {
  const line = lines[i];
  let m = PS_PROMPT.exec(line);
  if (m) return { cwd: m[1].trim(), command: m[2].trim() };
  m = CMD_PROMPT.exec(line);
  if (m) return { cwd: m[1].trim(), command: m[2].trim() };
  m = POSIX_PROMPT.exec(line);
  if (m) return { cwd: m[1].trim(), command: m[2].trim() };
  m = BRACKET_PROMPT.exec(line);
  if (m) return { cwd: "", command: m[1].trim() };
  m = FISH_PROMPT.exec(line);
  if (m) return { cwd: m[1].trim(), command: m[2].trim() };
  m = DOLLAR_LINE.exec(line);
  if (m && i > 0) {
    const head = MINGW_HEADER.exec(lines[i - 1]);
    if (head) return { cwd: head[1].trim(), command: m[1].trim() };
  }
  return null;
}

/** A command that only moves to a folder or tidies the screen. The folder is
 * already the profile's working directory, so a profile that ran `cd app` on
 * start would be looking for `app` inside `app`; the command before it is the
 * one worth keeping. */
const SKIPPED = /^(?:cd|chdir|sl|set-location|pushd|popd|cls|clear)(?:\s|$)/i;

/** How far up the screen is read, in logical lines. */
const MAX_LINES = 500;

/**
 * The folder the newest prompt shows and the last command entered at a
 * prompt, or empty strings for what the screen does not show.
 *
 * The newest prompt at or above the cursor gives the folder. Text after the
 * prompt on the cursor's own line has not been entered yet (it is still being
 * typed), so it is not a command; a prompt above the cursor with text after it
 * was entered, and so was one with a program still running below it.
 */
export function readTabScreen(screen: ScreenLines): {
  cwd: string;
  lastCommand: string;
} {
  const { lines } = screen;
  const cursor = Math.min(screen.cursor, lines.length - 1);
  const stop = Math.max(0, cursor - MAX_LINES);
  let cwd: string | null = null;
  for (let i = cursor; i >= stop; i--) {
    const p = readPrompt(lines, i);
    if (!p) continue;
    if (cwd === null) cwd = p.cwd;
    if (i === cursor || !p.command || SKIPPED.test(p.command)) continue;
    return { cwd, lastCommand: p.command };
  }
  return { cwd: cwd ?? "", lastCommand: "" };
}

/**
 * The folder as a local profile can use it: `cwd` becomes the shell process's
 * starting folder, so on Windows it must be a Windows path. WSL's and Git
 * Bash's `/mnt/c/...` and `/c/...` are turned back into `C:\...`; a folder in
 * a Linux home (`~/app`) has no Windows path this side can know, so it is
 * dropped. On a Mac (`windows` false) an absolute path is kept as it is.
 */
export function localProfileFolder(folder: string, windows: boolean): string {
  const f = folder.trim();
  if (!f) return "";
  if (!windows) return f.startsWith("/") ? f : "";
  if (/^[A-Za-z]:\\/.test(f) || /^[A-Za-z]:$/.test(f)) return f;
  const m = /^(?:\/mnt)?\/([A-Za-z])(\/.*)?$/.exec(f);
  if (m) {
    const rest = (m[2] ?? "").replace(/\//g, "\\");
    return `${m[1].toUpperCase()}:${rest || "\\"}`;
  }
  return "";
}
