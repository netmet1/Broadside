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
  /** The prompt line Enter was last typed on, as it read at that moment. A
   * program that clears the screen without a screen of its own (`top` on
   * Debian) wipes the prompt it was started from, so the screen alone no
   * longer says what is running. */
  entered?: EnteredLine | null;
};

/**
 * A prompt line as it read when Enter was typed on it, and `above` the line
 * before it (Git Bash's folder). Not `wiped`: the line is still in the
 * buffer, at index `line`. `wiped`: it has been erased since, and `line` is
 * the first line drawn after the erase; the remembered line belongs just
 * before it, as everything from there down is newer.
 */
export type EnteredLine = {
  line: number;
  text: string;
  above: string;
  wiped: boolean;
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

/** Whether line `i` reads as a prompt. */
export function isPromptLine(lines: string[], i: number): boolean {
  return readPrompt(lines, i) !== null;
}

/** Whether line `i` is a prompt with a command worth remembering when Enter
 * is typed on it: not an empty prompt, and not a cd or clear, which are
 * passed over for the command before them here as on the screen. Keeping
 * the earlier memory is what lets `top`, `cd /var`, `clear` still say `top`
 * after `clear` has wiped the screen. */
export function isCommandLine(lines: string[], i: number): boolean {
  const p = readPrompt(lines, i);
  return !!p && !!p.command && !SKIPPED.test(p.command);
}

/** PowerShell's continuation lines, `>> dir`, under a prompt when one input
 * held several lines (a pasted block, an open brace). */
const PS_CONTINUATION = /^>> ?(.*)$/;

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
 * The command a prompt line entered, reading on through any PowerShell
 * continuation lines under it. Of several lines, the last that is not a cd
 * or clear is the one kept, the same as of several prompts. `end` is the
 * index of the block's last line.
 */
function enteredCommand(
  lines: string[],
  i: number,
  first: string,
): { command: string; end: number } {
  const parts = [first];
  let end = i;
  while (end + 1 < lines.length) {
    const m = PS_CONTINUATION.exec(lines[end + 1]);
    if (!m) break;
    parts.push(m[1].trim());
    end++;
  }
  const kept = parts.filter((p) => p && !SKIPPED.test(p));
  if (kept.length === 0) return { command: "", end };
  const last = kept[kept.length - 1];
  // A block that ends in a closing brace is one statement (a loop, a
  // function): the last line alone would be `}`, so it is kept whole.
  const command = /^[)}\]\s]+$/.test(last) ? kept.join("; ") : last;
  return { command, end };
}

/**
 * The folder the newest prompt shows and the last command entered at a
 * prompt, or empty strings for what the screen does not show.
 *
 * The newest prompt at or above the cursor gives the folder. Text after the
 * prompt on the cursor's own line has not been entered yet (it is still being
 * typed), so it is not a command; a prompt above the cursor with text after it
 * was entered, and so was one with a program still running below it.
 *
 * Where the line Enter was last typed on has been wiped, or no longer reads
 * as a prompt, a program has drawn over it, and the line as it read then
 * stands in: that is the program running now. A line that still reads as a
 * prompt is trusted over the memory, since it is the same line or a newer
 * prompt, and so is any prompt drawn after a wipe.
 */
export function readTabScreen(screen: ScreenLines): {
  cwd: string;
  lastCommand: string;
} {
  let { lines } = screen;
  let cursor = Math.min(screen.cursor, lines.length - 1);
  const entered = screen.entered;
  let typedHere = -1;
  if (entered && entered.line >= 0 && entered.line <= cursor) {
    if (entered.wiped) {
      // Slot it in before the first line drawn after the wipe, with the line
      // above it only where the prompt needs it (Git Bash).
      const add = isPromptLine([entered.text], 0)
        ? [entered.text]
        : [entered.above, entered.text];
      lines = [
        ...lines.slice(0, entered.line),
        ...add,
        ...lines.slice(entered.line),
      ];
      cursor += add.length;
      typedHere = entered.line + add.length - 1;
    } else if (!readPrompt(lines, entered.line)) {
      lines = lines.slice();
      lines[entered.line] = entered.text;
      if (entered.line > 0) lines[entered.line - 1] = entered.above;
      typedHere = entered.line;
    }
  }
  const stop = Math.max(0, cursor - MAX_LINES);
  let cwd: string | null = null;
  for (let i = cursor; i >= stop; i--) {
    const p = readPrompt(lines, i);
    if (!p) continue;
    if (cwd === null) cwd = p.cwd;
    if (!p.command) continue;
    const { command, end } = enteredCommand(lines, i, p.command);
    // Still being typed: the input reaches the cursor's line, and Enter was
    // not remembered there.
    if (end >= cursor && i !== typedHere) continue;
    if (!command) continue;
    return { cwd, lastCommand: command };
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
