// The " 02" a duplicate tab carries: given once when it opens, never changed
// by closing or moving another tab (src/pages/terminals/session.ts).

import {
  duplicateSuffixes,
  numberNewSessions,
} from "../../src/pages/terminals/session.ts";

let seq = 0;
const ps = { id: "pwsh", label: "PowerShell", kind: "powershell" };
const cmd = { id: "cmd", label: "Command Prompt", kind: "cmd" };
const local = (shell, extra = {}) => ({
  id: `t${seq}`,
  type: "local",
  seq: seq++,
  workspaceId: "w",
  shell,
  ...extra,
});
const ssh = (hostId, extra = {}) => ({
  id: `t${seq}`,
  type: "ssh",
  seq: seq++,
  workspaceId: "w",
  host: { id: hostId, label: `host${hostId}` },
  ...extra,
});
const names = (tabs) => {
  const sfx = duplicateSuffixes(tabs);
  return tabs.map((t) => sfx.get(t.id));
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Open one at a time, as the + launcher does.
const openEach = (open, fresh) =>
  fresh.reduce((tabs, t) => [...tabs, ...numberNewSessions(tabs, [t])], open);

export default function (check) {
  {
    const tabs = openEach([], [local(ps), local(ps), local(ps)]);
    check("three opens number 1, 2, 3", same(names(tabs), ["", " 02", " 03"]));
    const closed = tabs.filter((_, i) => i !== 1);
    check(
      "closing 02 leaves 03 alone",
      same(names(closed), ["", " 03"]),
      JSON.stringify(names(closed)),
    );
    const again = openEach(closed, [local(ps)]);
    check(
      "the next one takes the lowest free number",
      same(names(again), ["", " 03", " 02"]),
      JSON.stringify(names(again)),
    );
    const firstGone = openEach(
      tabs.filter((_, i) => i !== 0),
      [local(ps)],
    );
    check(
      "closing the first frees the unnumbered name",
      same(names(firstGone), [" 02", " 03", ""]),
      JSON.stringify(names(firstGone)),
    );
    const moved = [tabs[2], tabs[0], tabs[1]];
    check("moving tabs keeps every number", same(names(moved), [" 03", "", " 02"]));
  }
  {
    const batch = numberNewSessions([], [ssh(1), ssh(1), ssh(2), ssh(1)]);
    check(
      "a batch numbers within itself, per host",
      same(names(batch), ["", " 02", "", " 03"]),
      JSON.stringify(names(batch)),
    );
    const more = [...batch, ...numberNewSessions(batch, [ssh(1), ssh(2)])];
    check(
      "a second batch carries on from the open tabs",
      same(names(more).slice(4), [" 04", " 02"]),
      JSON.stringify(names(more)),
    );
  }
  {
    const tabs = openEach([], [local(ps), local(cmd), local(ps)]);
    check("shells number apart", same(names(tabs), ["", "", " 02"]));
    const prof = openEach(tabs, [
      local(ps, { profileLabel: "Dev" }),
      local(ps, { profileLabel: "Dev" }),
    ]);
    check(
      "a profile numbers apart from its bare shell",
      same(names(prof).slice(3), ["", " 02"]),
      JSON.stringify(names(prof)),
    );
  }
  {
    const tabs = openEach([], [local(ps), local(ps), local(ps)]);
    const renamed = tabs.map((t, i) => (i === 1 ? { ...t, title: "Build" } : t));
    check("a renamed tab shows no number", same(names(renamed), ["", "", " 03"]));
    const next = openEach(renamed, [local(ps)]);
    check(
      "a renamed tab still holds its number",
      same(names(next), ["", "", " 03", " 04"]),
      JSON.stringify(names(next)),
    );
  }
  {
    const pure = [local(ps)];
    const a = numberNewSessions([], pure);
    const b = numberNewSessions([], pure);
    check("numbering is pure", same(a, b) && pure[0].dupNo === undefined);
  }
}
