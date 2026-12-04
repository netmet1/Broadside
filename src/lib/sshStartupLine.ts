/**
 * What an SSH profile types into the host's shell once the login screen is
 * drawn: `cd <folder>`, the startup command, or both joined with `&&` so the
 * command never runs in the wrong folder when the `cd` fails.
 *
 * A local profile hands its folder to the spawn; an SSH one has no such
 * channel (the shell is the host's login shell, started before anything here
 * can say where), so the folder is typed like the command is. It is quoted for
 * a POSIX shell (bash, zsh, fish, ksh...), which is what an SSH host runs. A
 * Windows OpenSSH server with cmd.exe as its shell would not understand the
 * quotes; the Help says the folder is for POSIX shells.
 */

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
 * type. Both inputs are trimmed. */
export function sshStartupLine(cwd?: string, startup?: string): string {
  const folder = cwd?.trim() ?? "";
  const command = startup?.trim() ?? "";
  if (!folder) return command;
  const cd = `cd ${remoteCdArg(folder)}`;
  return command ? `${cd} && ${command}` : cd;
}
