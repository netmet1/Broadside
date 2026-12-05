/**
 * The date and time at the front of a default file name, in this computer's
 * local time: what the clock on the screen said when the file was written.
 *
 * One source for every file Broadside names (backups, the hosts export, log
 * exports, saved sessions), so they cannot disagree. They used to: the backup
 * was local and the rest UTC, and a session saved at 15:46 was named 20-46
 * (smoke 97). The time goes first so the files sort by it.
 */

const p = (n: number) => String(n).padStart(2, "0");

/** `YYYYMMDD-HHMMSS`. The backup sends it to the backend, which checks the
 * shape and falls back to UTC (`clock::valid_stamp`), because the backend
 * cannot always read the local time zone. */
export function fileStamp(d: Date = new Date()): string {
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  );
}

/** `YYYY-MM-DD-HH-MM-SS`: the same moment, in the shape saved sessions have
 * always had, so a folder of them keeps sorting as one list. */
export function dashedFileStamp(d: Date = new Date()): string {
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-` +
    `${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
  );
}
