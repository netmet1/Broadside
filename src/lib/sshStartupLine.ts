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
 * Single quotes are not enough everywhere: fish reads a backslash before a
 * quote inside them as a quote, and cmd.exe (Windows OpenSSH) ignores them and
 * acts on `&`, `|` and the rest. A folder holding any of `SSH_FOLDER_FORBIDDEN`
 * is therefore never typed (the backend refuses to save one too), so an
 * imported profile cannot smuggle a command in through its folder.
 */

/** Characters an SSH profile's folder may not hold. The same list as
 * SSH_CWD_FORBIDDEN in src-tauri/src/db/shell_profiles.rs. */
export const SSH_FOLDER_FORBIDDEN = "'\"\\`&|;<>^%";

/** Why this folder cannot be an SSH profile's, or null when it can. */
export function sshFolderProblem(folder: string): string | null {
  const bad = [...folder].filter((c) => SSH_FOLDER_FORBIDDEN.includes(c));
  return bad.length > 0
    ? `A folder on a host can't contain ${[...new Set(bad)].join(" ")}`
    : null;
}

/** Single-quoted for a POSIX shell: nothing inside is expanded. */
function quote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** A folder as a `cd` argument. A leading `~` or `~/` stays unquoted, so it
 * still means the home folder, and the rest is quoted, so a space or a `$` in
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
