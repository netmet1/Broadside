/**
 * What an SSH profile types into the host's shell once the login screen is
 * drawn: `cd <folder>`, the startup command, or both joined with `&&` so the
 * command never runs in the wrong folder when the `cd` fails.
 *
 * A local profile hands its folder to the spawn; an SSH one has no such
 * channel (the shell is the host's login shell, started before anything here
 * can say where), so the folder is typed like the command is. It is quoted for
 * a POSIX shell (bash, zsh, ksh...), which is what an SSH host runs.
 *
 * Quoting alone does not make a folder safe to type, because it is the remote
 * line editor that reads the keystrokes, before any shell parses the quotes:
 * a control character (Ctrl-U, Enter) rewrites or runs the line; fish reads a
 * backslash inside single quotes; cmd.exe (Windows OpenSSH) ignores single
 * quotes and acts on `&` and `|`; PowerShell ends a single-quoted string at
 * any of the curly quotes U+2018..U+201B; and bash 4 in a C locale reads every
 * non-ASCII byte as an editing key. So a folder is typed only when every
 * character is on a short ASCII allow-list ({@link sshFolderProblem}), which
 * the backend enforces on save too (`ssh_folder_ok` in
 * src-tauri/src/db/shell_profiles.rs) and re-checks on a backup restore.
 */

/** The punctuation an SSH profile's folder may hold, besides ASCII letters
 * and digits. The same set as SSH_FOLDER_PUNCT in
 * src-tauri/src/db/shell_profiles.rs. */
export const SSH_FOLDER_PUNCT = " ._-~/+,@:=#()[]";

function folderCharOk(c: string): boolean {
  return /^[A-Za-z0-9]$/.test(c) || SSH_FOLDER_PUNCT.includes(c);
}

/** A character as the message names it: itself when it reads unambiguously,
 * otherwise its code point, so a curly quote, a no-break space or a control
 * character is not mistaken for something else, or for nothing. */
function shown(c: string): string {
  if (/^[\p{Alphabetic}\p{N}]$/u.test(c) || /^[!-/:-@[-`{-~]$/.test(c)) {
    return c;
  }
  const hex = c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
  return `U+${hex}`;
}

/** The most refused characters a message names before saying "and more". */
const MAX_NAMED = 10;

/** Why this folder cannot be an SSH profile's, or null when it can. */
export function sshFolderProblem(folder: string): string | null {
  const bad = [...new Set([...folder].filter((c) => !folderCharOk(c)))];
  if (bad.length === 0) return null;
  const named = bad.slice(0, MAX_NAMED).map(shown).join(" ");
  const more = bad.length > MAX_NAMED ? " and more" : "";
  return `A folder on a host can't contain ${named}${more}: only letters A-Z, digits, spaces and ${SSH_FOLDER_PUNCT.trim().split("").join(" ")}`;
}

/** Single-quoted for a POSIX shell: nothing inside is expanded. The
 * allow-list keeps quotes out of a folder, so this is belt and braces. */
function quote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** A folder as a `cd` argument. A leading `~` or `~/` stays unquoted, so it
 * still means the home folder, and the rest is quoted, so a space or a `#` in
 * a folder name is just a character. A folder starting with `-` gets `./` in
 * front, or `cd` would read it as an option. */
export function remoteCdArg(folder: string): string {
  if (folder === "~") return "~";
  if (folder.startsWith("~/")) {
    const rest = folder.slice(2);
    return rest ? `~/${quote(rest)}` : "~/";
  }
  return quote(folder.startsWith("-") ? `./${folder}` : folder);
}

/** The line to type (without the Enter), or empty when there is nothing to
 * type. Both inputs are trimmed. A folder that cannot be typed safely (see
 * `sshFolderProblem`) types nothing at all, rather than the command in the
 * wrong folder. */
export function sshStartupLine(cwd?: string, startup?: string): string {
  const folder = cwd?.trim() ?? "";
  const command = startup?.trim() ?? "";
  if (!folder) return command;
  if (sshFolderProblem(folder)) return "";
  const cd = `cd ${remoteCdArg(folder)}`;
  return command ? `${cd} && ${command}` : cd;
}
