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
