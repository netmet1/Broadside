import { useEffect, useMemo, useRef, useState } from "react";
import { FolderOpenIcon, TriangleAlertIcon } from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CommandTextarea } from "@/components/CommandTextarea";
import { sshStartupHits } from "@/lib/startupGuard";
import { sshFolderProblem } from "@/lib/sshStartupLine";
import type { GuardHit } from "@/lib/tauri/broadcast";
import { Label } from "@/components/ui/label";
import { errorMessage, type Host } from "@/lib/tauri/hosts";
import { type LocalShell } from "@/lib/tauri/local";
import {
  matchingCustomShell,
  sshHostId,
  UNMATCHED_CUSTOM,
  UNMATCHED_SSH,
  type ShellProfile,
} from "@/lib/localShellProfiles";
import { PALETTE } from "@/lib/palette";
import { RandomColorButton } from "@/components/RandomColorButton";
import { TerminalBgPicker } from "@/components/TerminalBgPicker";
import { useShellColors } from "@/lib/useShellColors";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shells offered in the dropdown: the detected shells the user has not
   * hidden in Settings, so the profile picker honors the same hide-list as the
   * launcher. */
  shells: LocalShell[];
  /** Saved SSH hosts, offered under the shells: a profile can open one, `cd`
   * to its folder and type its startup command there. */
  hosts: Host[];
  /** The profile being edited, or null to create a new one. */
  initial: ShellProfile | null;
  /** A new profile's starting values, for one made from an open tab ("Save
   * as profile"). Read only when `initial` is null; it is still a new
   * profile, saved under a fresh id. */
  draft?: Omit<ShellProfile, "id"> | null;
  /** Persist the built profile (insert or replace). */
  onSave: (profile: ShellProfile) => void;
  /** Every saved profile, for the random-color button: its pick matches none
   * of their colors. */
  profiles: ShellProfile[];
};

/** The only saved host with this name, compared trimmed and case-insensitively,
 * for re-pointing a profile whose host was deleted and added back. Two hosts
 * of that name match neither: picking one would be a guess about which machine
 * the startup command is typed on. */
function matchingHost(hosts: Host[], wanted: string): Host | undefined {
  const name = wanted.trim().toLowerCase();
  if (!name) return undefined;
  const named = hosts.filter((h) => h.label.trim().toLowerCase() === name);
  return named.length === 1 ? named[0] : undefined;
}

/** Create/edit form for a saved launch profile: a shell or an SSH host + a
 * working directory + an optional startup command. Reached from the Terminals
 * "+" launcher and the Hosts tab's Profiles side. */
export function ShellProfileDialog({
  open,
  onOpenChange,
  shells,
  hosts,
  initial,
  draft = null,
  onSave,
  profiles,
}: Props) {
  const [label, setLabel] = useState("");
  const [shellId, setShellId] = useState("");
  const [cwd, setCwd] = useState("");
  const [startupCommand, setStartupCommand] = useState("");
  const [color, setColor] = useState("");
  const [terminalBg, setTerminalBg] = useState("");
  /** The custom shell this profile is asking for, when it has none. Held so a
   * save that does not fix the shell (a rename, a new folder) keeps the note,
   * and carried straight back: the backend drops it the moment the profile
   * names a shell, so this form never has to clear it. */
  const [wantedShell, setWantedShell] = useState("");

  // The native color picker is open. It is a browser-level popup, drawn over
  // the page and outside our DOM, and it opens *downwards* from a swatch that
  // sits directly above the footer: it lands on Cancel and Save. The click that
  // dismisses it then goes through to whichever button is underneath, so
  // picking a color and clicking away threw the half-filled form out.
  //
  // While it is up, a transparent shield covers the dialog and swallows exactly
  // one click (see below). Nothing here can reach the popup, which is the point:
  // the shield only ever guards our own controls.
  const [pickerOpen, setPickerOpen] = useState(false);
  const colorInputRef = useRef<HTMLInputElement>(null);

  // `change` on a color input means the popup has closed and committed, which
  // is the one close we get told about. React's own onChange is the `input`
  // event here and fires continuously while the popup is still up, so it cannot
  // stand in for this. A close with no color chosen (Escape) reports nothing
  // at all, and the shield's own click is the backstop for that.
  useEffect(() => {
    const el = colorInputRef.current;
    if (!el) return;
    const done = () => setPickerOpen(false);
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, [open]);

  // A profile that points at no shell, naming the custom one it wants, and
  // that shell is on this machine now. The dropdown opens on it rather than on
  // "custom:none (unavailable)", so re-pointing a profile a restore orphaned is
  // Edit then Save. Not done for the operator: nothing about a restored file
  // gets to decide what a click launches, and picking the shell is the moment a
  // person says it should.
  const rematchShell =
    initial && initial.shellId === UNMATCHED_CUSTOM
      ? matchingCustomShell(shells, initial.wantedShell)
      : undefined;
  // The same for an SSH profile whose host was deleted: a host of that name
  // saved again since is picked, not saved for you.
  const rematchHost =
    initial && initial.shellId === UNMATCHED_SSH
      ? matchingHost(hosts, initial.wantedShell)
      : undefined;
  const rematch = rematchShell
    ? rematchShell.id
    : rematchHost
      ? `ssh:${rematchHost.id}`
      : undefined;

  // Seed the form when the dialog opens (new = blank; edit = the profile).
  // Adjusted during render rather than in an effect, React's documented way to
  // reset state derived from props: an effect would paint the previous
  // profile's values for one frame before replacing them, which on a dialog
  // that opens over the top of the list is visible.
  //
  // Not re-seeded when the hosts list changes: the Hosts tab re-reads it while
  // this form can be open, and that must not throw away what is being typed.
  const [seed, setSeed] = useState({ open, initial, draft, shells });
  if (
    seed.open !== open ||
    seed.initial !== initial ||
    seed.draft !== draft ||
    seed.shells !== shells
  ) {
    setSeed({ open, initial, draft, shells });
    // Cleared either way: a shield left standing from the last time this dialog
    // was open would eat the first click of the next one.
    setPickerOpen(false);
    if (open) {
      const from = initial ?? draft;
      setLabel(from?.label ?? "");
      setShellId(rematch ?? from?.shellId ?? shells[0]?.id ?? "");
      setCwd(from?.cwd ?? "");
      setStartupCommand(from?.startupCommand ?? "");
      setColor(from?.color ?? "");
      setTerminalBg(from?.terminalBg ?? "");
      setWantedShell(from?.wantedShell ?? "");
    }
  }

  // What the tab would look like with no color set here: the color the chosen
  // shell's kind carries. Shown rather than described, because "follow the
  // shell" means nothing until you can see which color that is.
  const shellColors = useShellColors();
  const isSsh = shellId.startsWith("ssh:");

  // An SSH profile's startup line checked against the destructive-command
  // rules as it is typed (a beat after the last key). A match is a warning,
  // not a refusal: the profile still saves, and opening it asks first.
  const [guardHits, setGuardHits] = useState<GuardHit[]>([]);
  const guardKey = isSsh && open ? `${cwd}\n${startupCommand}` : "";
  useEffect(() => {
    if (!guardKey) return;
    let alive = true;
    const t = setTimeout(() => {
      void sshStartupHits(cwd, startupCommand).then((hits) => {
        if (alive) setGuardHits(hits);
      });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [guardKey, cwd, startupCommand]);
  const shownHits =
    guardKey && (startupCommand.trim() || cwd.trim()) ? guardHits : [];
  // A folder on a host is typed into its shell, so only an ASCII allow-list
  // is accepted (the backend refuses the rest too; this says why before Save).
  const folderProblem = isSsh ? sshFolderProblem(cwd.trim()) : null;
  const pickedHostId = sshHostId(shellId);
  const pickedHost = hosts.find((h) => h.id === pickedHostId);
  // An SSH profile left alone wears its host's color, as the host's own tab
  // does.
  const inheritedColor = isSsh
    ? (pickedHost?.color ?? null)
    : (shellColors[shells.find((s) => s.id === shellId)?.kind ?? ""] ?? null);

  // The shell options: the offered shells, plus the profile's own shell if it
  // is not among them (hidden in Settings, or a removed WSL distro) so editing
  // never silently drops it. Flagged as unavailable so the user knows it needs
  // re-enabling (or reinstalling) before it will launch.
  const shellOptions = useMemo(() => {
    const opts = shells.map((s) => ({ id: s.id, label: s.label }));
    const known =
      shells.some((s) => s.id === shellId) ||
      hosts.some((h) => `ssh:${h.id}` === shellId);
    if (shellId && !known) {
      // A profile pointing at nothing is not naming a shell that got hidden,
      // so it reads as the blank it is rather than as an id.
      opts.push({
        id: shellId,
        label:
          shellId === UNMATCHED_CUSTOM
            ? "No shell yet"
            : shellId === UNMATCHED_SSH
              ? "No host yet"
              : shellId.startsWith("ssh:")
                ? "A host that isn't saved (unavailable)"
                : `${shellId} (unavailable)`,
      });
    }
    return opts;
  }, [shells, hosts, shellId]);
  const hostOptions = useMemo(
    () =>
      hosts.map((h) => ({
        id: `ssh:${h.id}`,
        label: h.label,
        detail: `${h.username}@${h.hostname}`,
      })),
    [hosts],
  );

  const browse = async () => {
    try {
      const picked = await openDialog({
        directory: true,
        defaultPath: cwd.trim() || undefined,
      });
      if (typeof picked === "string") setCwd(picked);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const trimmedLabel = label.trim();
  const canSave =
    trimmedLabel.length > 0 && shellId.length > 0 && folderProblem === null;

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      id: initial?.id ?? crypto.randomUUID(),
      label: trimmedLabel,
      shellId,
      cwd: cwd.trim(),
      startupCommand: startupCommand.trim(),
      color,
      terminalBg,
      wantedShell,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Scrolls inside the window: with both color fields it is taller than
          the shortest window Broadside allows, and Save must stay reachable. */}
      <DialogContent
        className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-md"
        keepOpenOnOutsideClick
      >
        {/* Swallows the click that dismisses the color popup, so it cannot
            land on Cancel (or Save) underneath. Deliberately covers the whole
            dialog rather than just the footer: the popup can open over any of
            it depending on where the window sits, and "the click that puts the
            picker away does nothing else" is a rule worth being able to state
            in one line. It clears itself on that click, so at most one is ever
            eaten, and it cannot reach the popup, which is not in our DOM. */}
        {pickerOpen && (
          <div
            className="absolute inset-0 z-50"
            aria-hidden="true"
            // Not on pointerdown: clearing there would unmount the shield
            // before the click was dispatched, and the click would find the
            // button after all, which is the bug. preventDefault keeps the
            // press from moving focus onto whatever is beneath.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setPickerOpen(false)}
          />
        )}
        <DialogHeader>
          <DialogTitle>{initial ? "Edit profile" : "New shell profile"}</DialogTitle>
          <DialogDescription>
            A named shell or SSH host that opens in a chosen folder and,
            optionally, runs a command on start. It appears in the + launcher.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="profile-label">Name</Label>
            <Input
              id="profile-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Your Profile Name"
              autoFocus
            />
          </div>

          <div className="grid gap-1">
            <Label htmlFor="profile-shell">Shell</Label>
            <Select value={shellId} onValueChange={setShellId}>
              <SelectTrigger id="profile-shell" className="w-full">
                <SelectValue placeholder="Choose a shell…" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {hostOptions.length > 0 && (
                    <SelectLabel>Local shells</SelectLabel>
                  )}
                  {shellOptions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
                {hostOptions.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>SSH hosts</SelectLabel>
                    {hostOptions.map((h) => (
                      <SelectItem key={h.id} value={h.id}>
                        {h.label}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {h.detail}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {/* Which shell this profile used to open, for a profile that has
                none. A restore never brings custom local shells over, and the
                profile's own name is a poor record of which one it was. */}
            {initial?.shellId === UNMATCHED_CUSTOM && initial.wantedShell && (
              <p className="text-xs text-muted-foreground">
                This profile opened the custom local shell{" "}
                <b>{initial.wantedShell}</b>.{" "}
                {rematchShell
                  ? "You have one by that name, so it is picked above: save to use it again."
                  : "Add it under Settings > Local shells, then pick it here."}
              </p>
            )}
            {initial?.shellId === UNMATCHED_SSH && (
              <p className="text-xs text-muted-foreground">
                {initial.wantedShell ? (
                  <>
                    This profile opened the SSH host{" "}
                    <b>{initial.wantedShell}</b>, which isn&apos;t saved here.{" "}
                  </>
                ) : (
                  "This profile's SSH host isn't saved here. "
                )}
                {rematchHost
                  ? "You have a host by that name, so it is picked above: save to use it."
                  : "Pick a host for it above."}
              </p>
            )}
          </div>

          <div className="grid gap-1">
            <Label htmlFor="profile-cwd">
              Working directory{" "}
              <span className="text-xs text-muted-foreground">(optional)</span>
            </Label>
            <div className="flex gap-2">
              <Input
                id="profile-cwd"
                value={cwd}
                onChange={(e) => setCwd(e.target.value)}
                placeholder={
                  isSsh
                    ? "Leave empty for the host's home folder"
                    : "Leave empty for your home folder"
                }
                className="font-mono text-sm"
              />
              {/* The picker browses this machine, which is no use for a
                  folder on the host. */}
              {!isSsh && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={browse}
                  aria-label="Browse for a folder"
                  title="Browse for a folder"
                >
                  <FolderOpenIcon className="h-4 w-4" />
                </Button>
              )}
            </div>
            {isSsh && !folderProblem && (
              <p className="text-xs text-muted-foreground">
                A folder on the host, such as ~/projects/app. Opened with cd
                once you are logged in.
              </p>
            )}
            {folderProblem && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {folderProblem}.
              </p>
            )}
          </div>

          <div className="grid gap-1">
            <Label htmlFor="profile-startup">
              Startup command{" "}
              <span className="text-xs text-muted-foreground">(optional)</span>
            </Label>
            <CommandTextarea
              id="profile-startup"
              value={startupCommand}
              onChange={setStartupCommand}
              placeholder="claude"
              className="font-mono text-sm"
            />
            <p className="text-xs text-muted-foreground">
              {isSsh
                ? "Typed into the host's shell once you are logged in (after the cd), as if you'd entered it."
                : "Typed into the shell once it opens, as if you'd entered it."}
            </p>
            {shownHits.length > 0 && (
              <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                <TriangleAlertIcon className="mt-px h-3.5 w-3.5 shrink-0" />
                <span>
                  Matches a destructive-command rule:{" "}
                  {shownHits.map((h) => h.description).join("; ")}. Opening it
                  asks you to type CONFIRM, and a template or snapshot opens it
                  waiting for Reconnect.
                </span>
              </p>
            )}
          </div>

          {/* A color of its own, because a profile is a purpose rather than a
              language: two profiles on the same pwsh want telling apart the way
              two hosts do, and the shell's own color cannot do that. Left
              alone it follows the shell, and the swatch on the left shows which
              color that is rather than making the reader guess. */}
          <div className="grid gap-1">
            <Label>
              Tab color{" "}
              <span className="text-xs text-muted-foreground">(optional)</span>
            </Label>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setColor("")}
                aria-label={
                  isSsh
                    ? "Follow the host's own color"
                    : "Follow the shell's own color"
                }
                title={
                  isSsh
                    ? "Follow the host's own color"
                    : "Follow the shell's own color"
                }
                className={`flex h-7 items-center gap-1.5 rounded-md border-2 px-2 text-xs ${
                  color === "" ? "border-foreground" : "border-transparent"
                }`}
              >
                <span
                  className="h-3.5 w-3.5 rounded-sm border border-border"
                  style={
                    inheritedColor
                      ? { backgroundColor: inheritedColor }
                      : undefined
                  }
                  aria-hidden="true"
                />
                {isSsh ? "Host's color" : "Shell's color"}
              </button>
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Pick color ${c}`}
                  className={`h-7 w-7 rounded-md border-2 ${
                    color.toLowerCase() === c.toLowerCase()
                      ? "border-foreground"
                      : "border-transparent"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
              {/* The preview doubles as the button for the native picker, the
                  same arrangement the Hosts form uses. */}
              <span className="relative h-7 w-7 shrink-0">
                <span
                  className="block h-full w-full rounded-md border-2 border-dashed border-border"
                  style={color ? { backgroundColor: color } : undefined}
                  aria-hidden="true"
                />
                <input
                  ref={colorInputRef}
                  type="color"
                  value={color || inheritedColor || "#3b82f6"}
                  onChange={(e) => setColor(e.target.value)}
                  onClick={() => setPickerOpen(true)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  aria-label="Pick any color"
                  title="Pick any color"
                />
              </span>
              <RandomColorButton
                what="profile"
                current={color}
                used={profiles
                  .filter((p) => p.id !== initial?.id)
                  .map((p) => p.color)}
                onPick={setColor}
              />
            </div>
          </div>

          {/* The pane's own background. An SSH profile left alone takes its
              host's, as it does the tab color; a local one takes the theme's. */}
          <div className="grid gap-1">
            <Label>
              Terminal background{" "}
              <span className="text-xs text-muted-foreground">(optional)</span>
            </Label>
            <TerminalBgPicker
              value={terminalBg}
              onChange={setTerminalBg}
              followLabel={isSsh ? "Host's background" : "Theme"}
              inherited={isSsh ? (pickedHost?.terminal_bg ?? null) : null}
              onPickerOpen={() => setPickerOpen(true)}
              onPickerClose={() => setPickerOpen(false)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {initial ? "Save changes" : "Create profile"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
