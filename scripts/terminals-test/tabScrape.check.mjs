// "Save as profile" on a tab: the folder and last command read off its screen
// (src/pages/terminals/tabScrape.ts).

import {
  localProfileFolder,
  readTabScreen,
} from "../../src/pages/terminals/tabScrape.ts";

const at = (lines, cursor = lines.length - 1) => readTabScreen({ lines, cursor });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export default function (check) {
  // PowerShell: the live prompt gives the folder, the one above the command.
  let r = at(["PS C:\\work> npm test", "ok", "PS C:\\work\\app> "]);
  check("pwsh folder + last command", same(r, { cwd: "C:\\work\\app", lastCommand: "npm test" }), JSON.stringify(r));

  // Half-typed text on the cursor's line is not a command.
  r = at(["PS C:\\a> git status", "clean", "PS C:\\a> rm -rf"]);
  check("typing is not entered", r.lastCommand === "git status", JSON.stringify(r));

  // A program still running: its prompt is above the cursor, so it counts.
  r = at(["PS C:\\proj> claude", "", ""]);
  check("running program is the last command", same(r, { cwd: "C:\\proj", lastCommand: "claude" }), JSON.stringify(r));

  // cd and clear are passed over: the folder already says where.
  r = at(["PS C:\\> htop", "PS C:\\> cd work", "PS C:\\work> "]);
  check("cd skipped", same(r, { cwd: "C:\\work", lastCommand: "htop" }), JSON.stringify(r));

  r = at(["(venv) PS C:\\py> python app.py", "(venv) PS C:\\py> "]);
  check("venv marker", same(r, { cwd: "C:\\py", lastCommand: "python app.py" }), JSON.stringify(r));

  // Command Prompt.
  r = at(["C:\\Users\\me>dir", " Volume in drive C", "C:\\Users\\me>"]);
  check("cmd", same(r, { cwd: "C:\\Users\\me", lastCommand: "dir" }), JSON.stringify(r));

  // bash on a host.
  r = at(["me@web-01:~/app$ make deploy", "done", "me@web-01:~/app$ "]);
  check("bash", same(r, { cwd: "~/app", lastCommand: "make deploy" }), JSON.stringify(r));
  r = at(["root@db:/var/lib# ls", "x", "root@db:/var/lib# "]);
  check("bash root", same(r, { cwd: "/var/lib", lastCommand: "ls" }), JSON.stringify(r));

  // Red Hat's bracket prompt shows only the last folder: command only.
  r = at(["[me@box app]$ tail -f log", "line"]);
  check("bracket prompt", same(r, { cwd: "", lastCommand: "tail -f log" }), JSON.stringify(r));

  // Git Bash: folder on the line above the $.
  r = at(["me@PC MINGW64 /c/src", "$ npm run dev", "x", "", "me@PC MINGW64 /c/src", "$ "]);
  check("git bash", same(r, { cwd: "/c/src", lastCommand: "npm run dev" }), JSON.stringify(r));

  // Nothing that reads as a prompt: both empty.
  r = at(["hello", "world"]);
  check("no prompt", same(r, { cwd: "", lastCommand: "" }), JSON.stringify(r));
  r = at([]);
  check("empty screen", same(r, { cwd: "", lastCommand: "" }), JSON.stringify(r));

  // Lines below the cursor are not read.
  r = at(["PS C:\\a> one", "PS C:\\b> ", "PS C:\\c> two"], 1);
  check("below cursor ignored", same(r, { cwd: "C:\\b", lastCommand: "one" }), JSON.stringify(r));

  // A program that clears the screen without a screen of its own (`top` on
  // Debian) wipes the prompt it ran from: the line as Enter found it stands in.
  const topRows = ["top - 22:33 up 9 days", "Tasks: 8 total", "  PID USER", "    1 root"];
  r = readTabScreen({
    lines: ["smoke@box:/tmp$ uname -a", "Linux box", "", ...topRows],
    cursor: 5,
    entered: { line: 2, text: "smoke@box:/tmp$ top", above: "Linux box" },
  });
  check("cleared by top: remembered line", same(r, { cwd: "/tmp", lastCommand: "top" }), JSON.stringify(r));

  // Wiped with nothing left above: the remembered line is all there is.
  r = readTabScreen({
    lines: topRows,
    cursor: 3,
    entered: { line: 0, text: "smoke@box:/tmp$ top", above: "" },
  });
  check("cleared by top: whole screen", same(r, { cwd: "/tmp", lastCommand: "top" }), JSON.stringify(r));

  // The program parked the cursor on the very line Enter was typed on: still
  // entered, not being typed.
  r = readTabScreen({
    lines: ["    1 root", "   42 smoke"],
    cursor: 1,
    entered: { line: 1, text: "smoke@box:/tmp$ top", above: "" },
  });
  check("cleared by top: cursor on the line", same(r, { cwd: "/tmp", lastCommand: "top" }), JSON.stringify(r));

  // A line that still reads as a prompt beats the memory: a newer prompt
  // was drawn there (Ctrl+L after a cd).
  r = readTabScreen({
    lines: ["me@box:/x$ "],
    cursor: 0,
    entered: { line: 0, text: "me@box:~$ cd /x", above: "" },
  });
  check("newer prompt beats memory", same(r, { cwd: "/x", lastCommand: "" }), JSON.stringify(r));

  // Memory below the cursor (the screen was cleared and redrawn from the
  // top) is not read.
  r = readTabScreen({
    lines: ["me@box:~/a$ ", "", ""],
    cursor: 0,
    entered: { line: 2, text: "me@box:~$ make", above: "" },
  });
  check("memory below cursor ignored", same(r, { cwd: "~/a", lastCommand: "" }), JSON.stringify(r));

  // The remembered line was erased (xterm drops its marker): it slots in
  // before the first line drawn after the wipe. Older prompts above lose.
  r = readTabScreen({
    lines: ["me@box:~$ ls -la /usr/bin", "file1", "me@box:~$ cd /tmp", ...topRows],
    cursor: 6,
    entered: { line: 3, text: "me@box:/tmp$ top", above: "", wiped: true },
  });
  check("wiped: beats older scrollback", same(r, { cwd: "/tmp", lastCommand: "top" }), JSON.stringify(r));

  // After quitting: the fresh prompt under the wipe is newer for the folder.
  r = readTabScreen({
    lines: [...topRows, "", "me@box:/tmp$ "],
    cursor: 5,
    entered: { line: 0, text: "me@box:/tmp$ top", above: "", wiped: true },
  });
  check("wiped: after quit", same(r, { cwd: "/tmp", lastCommand: "top" }), JSON.stringify(r));

  // A prompt drawn after the wipe with a command of its own wins.
  r = readTabScreen({
    lines: ["me@box:/var$ uname -a", "Linux", "me@box:/var$ "],
    cursor: 2,
    entered: { line: 0, text: "me@box:/tmp$ top", above: "", wiped: true },
  });
  check("wiped: newer command wins", same(r, { cwd: "/var", lastCommand: "uname -a" }), JSON.stringify(r));

  // Git Bash: the folder line above comes back with the wiped line.
  r = readTabScreen({
    lines: topRows,
    cursor: 3,
    entered: { line: 0, text: "$ top", above: "me@PC MINGW64 /c/src", wiped: true },
  });
  check("wiped: git bash", same(r, { cwd: "/c/src", lastCommand: "top" }), JSON.stringify(r));

  // PowerShell: a pasted block is one input, its lines under `>>`. The last
  // that is not a cd is the command; the prompt under it gives the folder.
  r = at(["PS C:\\Users> cd C:\\Windows", ">> dir", ">> cd C:\\Users", ">> Get-Date", "", "Thursday", "PS C:\\Users> "]);
  check("pwsh pasted block", same(r, { cwd: "C:\\Users", lastCommand: "Get-Date" }), JSON.stringify(r));

  // A block ending in a brace is one statement: kept whole.
  r = at(["PS C:\\> foreach ($i in 1..3) {", ">> $i", ">> }", "1", "PS C:\\> "]);
  check("pwsh brace block", r.lastCommand === "foreach ($i in 1..3) {; $i; }", JSON.stringify(r));

  // A block still being typed reaches the cursor: not entered.
  r = at(["PS C:\\> git log", "x", "PS C:\\> foreach ($i in 1..3) {", ">> $i"]);
  check("pwsh block being typed", r.lastCommand === "git log", JSON.stringify(r));

  // Only cds in the block: the command before it.
  r = at(["PS C:\\> npm test", "ok", "PS C:\\> cd a", ">> cd b", "PS C:\\a\\b> "]);
  check("pwsh block of cds", same(r, { cwd: "C:\\a\\b", lastCommand: "npm test" }), JSON.stringify(r));

  // Local profile folders.
  check("win path kept", localProfileFolder("C:\\work", true) === "C:\\work");
  check("wsl /mnt", localProfileFolder("/mnt/d/src/app", true) === "D:\\src\\app");
  check("git bash /c", localProfileFolder("/c/src", true) === "C:\\src");
  check("drive root", localProfileFolder("/mnt/c", true) === "C:\\");
  check("linux home dropped", localProfileFolder("~/app", true) === "");
  check("linux abs dropped", localProfileFolder("/home/me", true) === "");
  check("mac abs kept", localProfileFolder("/Users/me/app", false) === "/Users/me/app");
  check("mac tilde dropped", localProfileFolder("~/app", false) === "");
}
