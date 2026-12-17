/**
 * The words of the Help centre: every section, in the order they are read.
 *
 * Split out of `HelpPage.tsx`, which was the page and the book in one file. The
 * page is the filter box, the contents list and the scrolling; this is what it
 * shows. Two things read from here and both want the prose without the page
 * around it: the page itself, and the release build of the help PDF, which
 * renders these same elements into a document (see `scripts/help-pdf`).
 *
 * Everything here is a plain element tree built once at module load. No hooks,
 * and nothing touches the DOM until a link is clicked, so it renders on a
 * server as happily as in the app.
 *
 * The `data-h` attributes are how the PDF knows what a piece of prose *is*. The
 * Tailwind classes beside them style a screen and mean nothing on paper, so the
 * print stylesheet matches on these instead. Add one to any new wrapper here
 * that carries meaning rather than decoration.
 */

/* eslint-disable react-refresh/only-export-components */
// What this file exports is prose, not a component: the wrappers below are
// private, and there is no boundary here for fast refresh to hold on to.

import { type ReactNode } from "react";

import { IS_MAC, SHORTCUTS } from "@/lib/platform";
import { ShortcutMatrix, WarningMatrix } from "@/pages/help/matrices";
import { IfPowershell, Keys, OnMac, OnWindows, Plat } from "@/pages/help/platform";
import {
  HELP_HOSTS,
  HELP_SKILLS,
  HELP_TEMPLATES,
  HELP_TERMINALS,
} from "@/pages/help/sections";

/** Stable DOM id for a glossary entry, used by inline term links. */
function glossaryId(term: string): string {
  return "help-sec-glossary-" + term.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/** Smooth-scroll a section or glossary entry to the top of the scroll area.
 * The `help-sec-` scroll-margin rule in index.css keeps it clear of anything
 * pinned at the top. */
export function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** An inline link to another help section (not a glossary term). */
function SectionLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <a
      href={"#" + id}
      onClick={(e) => {
        e.preventDefault();
        scrollToId(id);
      }}
      data-h="link"
      className="font-medium text-primary underline decoration-dotted underline-offset-2 hover:decoration-solid"
    >
      {children}
    </a>
  );
}

/** An inline link to a glossary entry. Renders the term text and jumps to its
 * definition when clicked. */
function Term({ term, children }: { term: string; children?: ReactNode }) {
  return (
    <a
      href={"#" + glossaryId(term)}
      onClick={(e) => {
        e.preventDefault();
        scrollToId(glossaryId(term));
      }}
      data-h="term"
      className="font-medium text-primary underline decoration-dotted underline-offset-2 hover:decoration-solid"
      title="Jump to definition"
    >
      {children ?? term}
    </a>
  );
}

// Without children this puts the term itself on the page, and a walk of the
// element tree would find nothing there to search for. See ./help/searchText.
Term.searchProps = ["term"] as const;

/** Accent for the names of app areas and named controls (tabs, buttons, key
 * settings), so they stand out from the surrounding prose. Distinct from the
 * dotted-underline glossary links above and from the emerald/amber/red status
 * colors used elsewhere in the app. */
function Nav({ children }: { children: ReactNode }) {
  return (
    <span data-h="nav" className="font-medium text-sky-600 dark:text-sky-400">
      {children}
    </span>
  );
}

/** A high-level lead paragraph, visually distinct from the detail that follows. */
function Lead({ children }: { children: ReactNode }) {
  return (
    <p data-h="lead" className="text-[0.95rem] text-foreground">
      {children}
    </p>
  );
}

function Detail({ children }: { children: ReactNode }) {
  return (
    <div
      data-h="detail"
      className="space-y-2 border-l-2 border-border/60 pl-4"
    >
      {children}
    </div>
  );
}

function H3({ children }: { children: ReactNode }) {
  return (
    <h3 data-h="h3" className="font-heading text-sm font-semibold text-foreground">
      {children}
    </h3>
  );
}

// Listed under its section in the Help rail. See ./help/subheadings.
H3.isSubheading = true as const;

function Bullets({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}

/** Glossary terms, in display order. Each gets an anchor that inline term
 * links target. Definitions are written for a non-specialist reader. */
const GLOSSARY: { term: string; label: ReactNode; def: ReactNode }[] = [
  {
    term: "SSH",
    label: "SSH (Secure Shell)",
    def: (
      <>
        A network protocol for running commands on another computer over an
        encrypted connection. Broadside uses SSH to reach every host you add.
      </>
    ),
  },
  {
    term: "sftp",
    label: "SFTP (SSH File Transfer Protocol)",
    def: (
      <>
        A way to browse and copy files over an <Term term="SSH" /> connection,
        using the same login and encrypted channel as a remote shell. Broadside's
        SFTP tab uses it to move files to and from your hosts.
      </>
    ),
  },
  {
    term: "PTY",
    label: "PTY (pseudo-terminal)",
    def: (
      <>
        A two-way text channel that behaves like a real terminal screen and
        keyboard. Interactive programs (a login shell, a text editor, a progress
        bar) need a PTY so they can redraw the screen and read keystrokes. Each
        Terminals tab opens its own PTY.
      </>
    ),
  },
  {
    term: "ConPTY",
    label: "ConPTY (Windows pseudo-console)",
    def: (
      <>
        <OnWindows>
          Windows' built-in version of a <Term term="PTY" />. Broadside uses
          it to run local Windows shells (PowerShell, Command Prompt, WSL)
          inside a Terminals tab, the same way it runs remote shells over{" "}
          <Term term="SSH" />.
        </OnWindows>
        <OnMac>
          Windows' built-in version of a <Term term="PTY" />, which the
          Windows build of Broadside runs its local shells on. A Mac needs
          nothing of the kind: zsh and the other local shells run over the
          Unix PTY macOS has always had, the same way remote shells run
          over <Term term="SSH" />.
        </OnMac>
      </>
    ),
  },
  {
    term: "shell",
    label: "Shell",
    def: (
      <>
        The program that reads the commands you type and runs them, for example
        bash on Linux or <Plat win="PowerShell on Windows" mac="zsh on a Mac" />.
        A terminal tab is a window onto a shell.
      </>
    ),
  },
  {
    term: "posix",
    label: "POSIX",
    def: (
      <>
        <OnWindows>
          The standard that Unix-like systems follow, which is why a command
          written for Linux usually works on macOS or inside WSL. In
          Broadside, Bash-like terminals such as Git Bash, MSYS2 and Cygwin
          count as POSIX: they are tagged <code>posix</code> and join the{" "}
          <Nav>WSL / POSIX</Nav> tab in <Nav>PTY Broadcast</Nav>.
        </OnWindows>
        <OnMac>
          The standard that Unix-like systems follow, which is why a command
          written for Linux usually works on macOS. In Broadside, the
          Mac's own shells (zsh, bash) and any Bash-like terminal you add
          count as POSIX: they are tagged <code>posix</code> and join the{" "}
          <Nav>Local shells</Nav> tab in <Nav>PTY Broadcast</Nav>.
        </OnMac>
      </>
    ),
  },
  {
    term: "sudo",
    label: "sudo",
    def: (
      <>
        A Unix command that runs another command with administrator rights. It
        usually asks for your password first. Broadside can fill that password
        prompt for you when the feature is turned on (see the Security section).
      </>
    ),
  },
  {
    term: "TOFU",
    label: "TOFU and host keys",
    def: (
      <>
        Every <Term term="SSH" /> server has a unique host key, a fingerprint
        that proves it is the same machine you connected to before. TOFU (Trust
        On First Use) means the app remembers a host's key the first time you
        connect and warns you if it ever changes, which can signal that the
        connection is being intercepted.
      </>
    ),
  },
  {
    term: "key-vs-password",
    label: "SSH key vs password",
    def: (
      <>
        Two ways to prove who you are to an <Term term="SSH" /> server. A
        password is a secret you type. An SSH key is a pair of files (a private
        key you keep and a public key the server holds); the private key can be
        protected by a passphrase. Keys are generally more secure than passwords.
      </>
    ),
  },
  {
    term: "passphrase",
    label: "Key passphrase",
    def: (
      <>
        A secret that unlocks an SSH private key file, so that a copy of the
        file alone is useless. It is only used on your own machine and never
        sent to the host. Broadside stores it with your other secrets.
      </>
    ),
  },
  {
    term: "credential-manager",
    label: <Plat win="Windows Credential Manager" mac="macOS Keychain" />,
    def: (
      <>
        <OnWindows>
          A secrets vault built into Windows, tied to your Windows user
          account. Broadside stores passwords and passphrases here first so
          they are protected by your Windows login and never kept in plain
          text.
        </OnWindows>
        <OnMac>
          The secrets vault built into macOS, tied to your Mac user account.
          Broadside stores passwords and passphrases in your login keychain
          first, so they are protected by your Mac login and never kept in
          plain text. Keychain Access lists them under the name{" "}
          <code>broadside</code>.
        </OnMac>
      </>
    ),
  },
  {
    term: "argon2",
    label: "argon2",
    def: (
      <>
        A modern password-hashing algorithm. Hashing turns a passcode into a
        fixed fingerprint that cannot be reversed back into the original. The
        admin lock stores only this fingerprint, so the passcode itself is never
        saved anywhere.
      </>
    ),
  },
  {
    term: "csv",
    label: "CSV",
    def: (
      <>
        A plain-text spreadsheet format (comma-separated values) where each line
        is one record. Broadside can import a list of hosts from a CSV file.
        The importer never reads passwords from the file.
      </>
    ),
  },
  {
    term: "exec-channel",
    label: "Exec channel",
    def: (
      <>
        A way to run a single command on a host over <Term term="SSH" /> and
        collect its output, without opening a full interactive screen. Broadcast
        uses this. It is faster for one-shot commands but cannot drive
        interactive programs.
      </>
    ),
  },
];

export type HelpSection = {
  id: string;
  title: string;
  /** Words the section does *not* say that should still find it: the wrong name
   * for a thing, the symptom rather than the feature, the term someone arrives
   * with. What the section does say is searched from the body itself.
   *
   * Not a phrase another section *does* say. `16/20 sessions connected` was
   * kept here from when keywords were the whole index, and it listed Terminals
   * beside the Overview that could actually show the words, with nothing in it
   * to mark. Once a phrase is on the page, it belongs to the page that says it. */
  keywords: string;
  body: ReactNode;
};

/** Words a Mac reader searches with that the Windows-first keyword lists do
 * not have. Added, not swapped in, so a search that works on Windows still
 * works on a Mac; empty on Windows, where nothing changes. */
const onMac = (words: string): string => (IS_MAC ? ` ${words}` : "");

export const SECTIONS: HelpSection[] = [
  {
    id: "help-sec-overview",
    title: "Overview and getting started",
    keywords:
      "intro introduction start home rail sidebar navigation theme dark light light contrast cream beige warm soft too bright glare blinding white hurts eyes soft white yellow text unreadable on white pale output light terminal colors ansi palette maximize fullscreen status bar hint version window size dimensions resolution session count 2 of 17 sessions open workspaces total red number down in another workspace dropped disconnected elsewhere pixels how big width height 1024x700 minimum smallest font size terminal app application point px live readout bottom left corner what are those numbers three numbers keep disappearing hint replaces them hint stuck on screen stays forever wont go away numbers gone idle timeout seven seconds mouse resting on button walked away esc escape key does not exit fullscreen why not restore f11 only vi vim insert mode editor keeps the key session timeout 30m reminder fourth item bottom bar timeout is on open on a different tab start page startup tab dialog closed when i clicked outside lost my work clicked off the dialog modal disappeared click outside does not close toast history help sub headers subheadings contents list indented spinner in the status bar what is it doing something still running background work other tab activity in progress sftp transfer keeps spinning",
    body: (
      <>
        <Lead>
          Broadside is an SSH console built around one idea: send one command
          to many machines at once, while still giving each machine its own full
          interactive terminal when you need it. It also opens local{" "}
          <Plat
            win="Windows shells"
            mac="shells (zsh, bash)"
            both="shells (Windows shells, or zsh and bash on a Mac)"
          />{" "}
          in the same
          window.
        </Lead>
        <Detail>
          <H3>The left rail</H3>
          <p>
            The buttons down the left side switch between the main areas of the
            app: <Nav>Library</Nav>, <Nav>Templates</Nav>, <Nav>Terminals</Nav>,{" "}
            <Nav>Broadcast</Nav>, <Nav>PTY Broadcast</Nav>,{" "}
            <Nav>MultiTerminal</Nav>, <Nav>Skills</Nav> and <Nav>SFTP</Nav> at
            the top, and <Nav>Logs</Nav>, <Nav>Settings</Nav>, <Nav>Help</Nav>{" "}
            and <Nav>About</Nav> at the bottom. The rail shrinks to icons on
            narrow windows, or with the collapse button at the top. Drag its
            right edge to resize it, or double-click that edge to reset the
            width. Broadside opens on <Nav>Library</Nav>;{" "}
            <Nav>Settings → Startup</Nav> picks a different first tab.
          </p>
          <H3>Finding your way</H3>
          <Bullets>
            <li>
              Hover almost any control and a short explanation appears in the
              status bar along the bottom of the window. The right-hand end of
              the bar counts what the page is showing. On <Nav>Terminals</Nav>,{" "}
              <Nav>16/20 sessions connected</Nav> means 20 tabs are open and 4
              of them (the red ones) have no live connection.
            </li>
            <li>
              With sessions in more than one workspace, the count is for the
              workspace on screen out of all of them: <Nav>2 of 17 sessions
              open</Nav>, where 17 is the number beside <Nav>Terminals</Nav> in
              the left rail. A red number after it counts sessions that are down
              in other workspaces: hover it to see which, click it to go there.
            </li>
            <li>
              When nothing is hovered, the left-hand end shows the window size,
              the terminal font size and the app font size, and updates them as
              you resize or zoom. While the session timeout is on, it is shown
              there too (<Nav>Session timeout 30m</Nav>), so you always know it
              is set.
            </li>
            <li>
              Every message that pops up in the bottom corner (a toast) is also
              kept in <Nav>Logs</Nav> &rarr; <Nav>Toasts History</Nav>, so one
              that went by too fast can be read again.
            </li>
            <li>
              A spinner in the status bar with a short line such as{" "}
              <Nav>SFTP transfer in progress</Nav> means work is still running on
              another tab. It stays until that work finishes.
            </li>
            <li>
              The app version is shown next to the Broadside name at the top of
              the rail and in the About dialog.
            </li>
            <li>
              Pick a theme in <Nav>Settings</Nav>, under{" "}
              <Nav>Appearance</Nav>: Light, Light contrast, Dark, Cream, or
              System to follow your computer. Light is a soft white, Light
              contrast is greyer with firmer text, and Cream is warm paper. In
              every light theme, program output that is yellow or white is
              darkened so it stays readable.
            </li>
            <li>
              Press <Nav><Keys k={SHORTCUTS.maximize} /></Nav> (or the maximize button on a terminal tab) to
              fill the whole window with a single terminal, and <Nav><Keys k={SHORTCUTS.maximize} /></Nav>{" "}
              again to return. <Nav>Esc</Nav> does not come back out: it goes to
              the program in the terminal, because editors such as{" "}
              <code>vi</code> depend on it. <Nav><Keys k={SHORTCUTS.prevTab} /></Nav> /{" "}
              <Nav><Keys k={SHORTCUTS.nextTab} /></Nav> still change sessions while you are
              maximized.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: HELP_HOSTS,
    title: "Library and hosts",
    keywords:
      "server add edit import csv xlsx excel workbook spreadsheet first sheet xls old format not supported credentials password key sudo color random colour dice terminal background per host background color status online offline columns multi-select connect tags tag chip filter sort group untagged hidden missing fields resize column find by label search box query narrow amber chip warning login shell unsupported what does it mean shell integration auto always never console menu pfsense rc.initial no shell shell unread override command block tracking import export menu reconnect check ping icmp is it back yet rebooted server reboot waiting for machine to come up probe interval seconds port 22 tcp check pill green red how often ask still answering back disable disabled turned off green too soon already back that was fast went green then amber why did the pill go green during a reboot sshd still listening shell killed first drag column header move reorder rearrange columns order of columns put hostname first swap columns remembered across restarts reset defaults columns box scoped chips in settings drag the chips header label truncated cut off ellipsis la userna long line flashes on connect blink flicker flash before the banner what was that line where did it come from omni_precmd bash_version prompt_command typed by itself not mine setup line visible on slow connection vpn wireless remote high latency laggy link appears then disappears wiped cleared line in my shell history up arrow recalls it bash_history histcontrol ignorespace ignoreboth hist_ignore_space histtimeformat delete the entry remove from history broadside typed it not the user zsh cannot delete library tab where did the hosts tab go renamed hosts tab hosts templates profiles switch three sides third position profiles side of the hosts tab where is the profiles list manage shell profiles from the hosts tab export a single profile launch a profile from the hosts tab open a profile from the profiles list multi-profile multi profile button open several profiles at once tick profiles and open them terminal button on a profile row profile row launch reorder hosts drag a host row grip beside the checkbox my own order custom order new host at the end sort off third click back to my order unsort clear the sort double-click a host row double click to open a terminal double-click a profile row open a profile show password eye reveal what i typed see my password coloured colored digits blue numbers symbols red special characters one or lowercase l zero or capital o tell apart confusable characters fixed width monospace",
    body: (
      <>
        <Lead>
          The <Nav>Library</Nav> tab holds what sessions are opened from. Its{" "}
          <Nav>Hosts</Nav> list is your address book of machines to connect to:
          each host records how to reach it (address, port, username) and how to
          sign in.
        </Lead>
        <p>
          The switch at the top shows <Nav>Hosts</Nav>, <Nav>Profiles</Nav> or{" "}
          <Nav>Snapshots</Nav> (saved sets of workspaces, see{" "}
          <SectionLink id="help-sec-terminals">Terminals</SectionLink>).{" "}
          <Nav>Templates</Nav> in the same switch goes to the{" "}
          <Nav>Templates</Nav> tab's <Nav>List</Nav>, where templates are kept.
          The Library tab used to be called Hosts.
        </p>
        <Detail>
          <H3>Adding and editing hosts</H3>
          <Bullets>
            <li>
              Give each host a label, address, port and username. You can assign
              a color so the host is easy to spot across the app. The dice
              beside the colors picks a random one that no other host has.
            </li>
            <li>
              Choose how to sign in: a <Term term="key-vs-password">password</Term>{" "}
              or an <Term term="key-vs-password">SSH key</Term> (with an optional{" "}
              <Term term="passphrase" />). You can also store a{" "}
              <Term term="sudo" /> password for administrator commands.
            </li>
            <li>
              When you pick a key file, Broadside checks straight away whether
              it is protected by a passphrase. If it is, the passphrase becomes
              required, and a wrong one is refused before you save. This is the
              only place a key passphrase is asked for: a terminal never prompts
              for it.
            </li>
            <li>
              For your safety, saved passwords and passphrases are never shown
              again after you save them. You can replace a secret, but the app
              will not display the stored value. See the{" "}
              <SectionLink id="help-sec-security">Security section</SectionLink>{" "}
              for where these are kept.
            </li>
            <li>
              The eye beside any password, passphrase or passcode box shows what
              you have typed. Shown, it is in a fixed-width font with digits in
              blue and symbols in red, so <code>1</code>, <code>l</code> and{" "}
              <code>I</code>, or <code>0</code> and <code>O</code>, cannot be
              mixed up. The recovery code is colored the same way.
            </li>
            <li>
              A host row can carry a small amber chip, most often naming a login
              shell Broadside cannot fully work with (fish, for example). Other
              pages show the same mark as an amber triangle beside the host. The
              host is never hidden, and terminals and broadcasts to it still
              work.{" "}
              <SectionLink id="help-sec-warnings">
                Warnings and messages
              </SectionLink>{" "}
              explains every chip, banner and error.
            </li>
            <li>
              <b>Shell integration</b>, at the foot of the host's form, controls
              a short setup line Broadside sends when a terminal opens. It lets
              Broadside see where each command starts and ends, which{" "}
              <Nav>MultiTerminal</Nav> and <Nav>Skills</Nav> rely on.{" "}
              <Nav>Auto</Nav>, the default, decides from what the host reports.{" "}
              <Nav>Always</Nav> is for a bash or zsh host that will not say what
              its shell is (a restricted account, for example).{" "}
              <Nav>Never</Nav> sends nothing and leaves the login screen exactly
              as the host draws it. Devices that greet you with a menu instead
              of a shell are detected and left alone automatically. A change
              applies to the next terminal you open on that host.
            </li>
            <li>
              On some hosts that setup line is saved in the shell's history, so
              the <Nav>Up</Nav> arrow finds it instead of your last command.{" "}
              <Nav>Settings &gt; Security</Nav> can remove it for you; see the{" "}
              <SectionLink id="help-sec-security">Security section</SectionLink>.
            </li>
            <li>
              <b>Reconnect check</b> helps when you have just rebooted a
              machine. When a terminal on this host loses its connection, a pill
              on its <Nav>Reconnect</Nav> banner keeps checking whether the host
              is back: red while it is down, green once it answers, so you do
              not have to keep clicking <Nav>Reconnect</Nav> to find out.
              <br />
              Right after you type <code>reboot</code> the pill may read{" "}
              <Nav>SSH still answering</Nav>, because the machine has not gone
              down yet. Wait for <Nav>SSH back</Nav>: that is the one that means
              you can reconnect.
              <br />
              The setting picks how often it checks (every 1 to 10 seconds, 3 by
              default), or <Nav>Disable</Nav> turns it off for this host. The
              check only looks for the host's SSH port answering. It never logs
              in, and it stops when you reconnect or close the tab.
            </li>
          </Bullets>
          <H3>Importing many hosts</H3>
          <p>
            <Nav>Import hosts…</Nav> and <Nav>Export hosts…</Nav> are both in
            the <Nav>Import / Export</Nav> menu at the top of the page.{" "}
            <Nav>Import</Nav> loads a list of hosts from a{" "}
            <Term term="csv" /> file or an Excel .xlsx workbook (only its first
            sheet is read). Older .xls workbooks are not supported: save them as
            .xlsx or .csv first. The importer only reads connection details,
            never passwords. If a label is already in use for a different machine,
            the import keeps both by adding a numbered suffix (for example web
            becomes web-2).
          </p>
          <p>
            Tip: to build that file without guessing the format, add one host
            here manually first, use <Nav>Export</Nav> to save the list to a CSV
            or spreadsheet, then fill in the rest of your hosts in that same file
            (keeping its column headers) and <Nav>Import</Nav> it back.
          </p>
          <p>
            In a CSV export, a cell that starts with <code>=</code>,{" "}
            <code>+</code>, <code>-</code> or <code>@</code> gets an apostrophe
            in front, so a spreadsheet shows it as text instead of running it
            as a formula. <Nav>Import</Nav> takes the apostrophe off again.
          </p>
          <H3>Working with the list</H3>
          <Bullets>
            <li>
              The <Nav>Status</Nav> column shows whether each host currently
              answers on the network.
            </li>
            <li>
              A colored dot marks hosts that have a live terminal connection open
              right now.
            </li>
            <li>
              Select several hosts and open a terminal for all of them at once.
              Double-click a host's row to open a terminal on just that one.
            </li>
            <li>
              Drag a host by the grip beside its checkbox to change its place in
              the list. The Terminals <Nav>+</Nav> menu and the broadcast lists
              use the same order, and a new host goes to the end.
            </li>
            <li>
              Click a column header to sort by it, again to reverse, and a third
              time to go back to your own order. Dragging a host while the list
              is sorted keeps the order you see as your own and turns the sort
              off.
            </li>
            <li>
              The <Nav>Find by label…</Nav> box at the top right narrows the table
              to hosts whose label matches what you type. It works together with
              the tag filter and clears with the <Nav>x</Nav>.
            </li>
            <li>
              You can hide columns you do not use from <Nav>Settings</Nav>, under{" "}
              <Nav>Appearance</Nav>. When a column is hidden, each row gets a small
              tag/label icon in its <Nav>Actions</Nav>; click it to see that host's
              values for the hidden columns.
            </li>
            <li>
              Drag a column's name in the header to move the column, or drag the
              thin strip on the header's right edge to resize it. The order is
              remembered across restarts. You can also reorder the columns in{" "}
              <Nav>Settings → Appearance</Nav>, where <Nav>Reset defaults</Nav>{" "}
              puts them back. The checkbox, color swatch and{" "}
              <Nav>Actions</Nav> columns stay where they are.
            </li>
          </Bullets>
          <H3>Tags</H3>
          <Bullets>
            <li>
              Give a host one or more tags to group machines (for example prod,
              web, eu). Separate multiple tags with commas. Each tag shows as its
              own small chip in the <Nav>Tag</Nav> column; untagged hosts show a
              dash. As you type a tag on the host form, a dropdown suggests
              matching tags already used elsewhere, so spellings stay consistent.
            </li>
            <li>
              Click the <Nav>Tag</Nav> header to sort by the host's first tag
              (untagged hosts sink to the bottom, or rise to the top when you
              reverse the sort).
            </li>
            <li>
              The filter icon in the <Nav>Tag</Nav> header opens a checklist of
              every tag in use. Uncheck tags to hide the hosts that only carry
              them; a host stays visible while any of its tags is checked. The
              icon is highlighted while a filter is on, and the filter resets
              when you restart the app.
            </li>
            <li>
              Drag the separator on the right edge of the <Nav>Tag</Nav> column to
              resize it, or double-click that edge to fit it to the contents. The
              width is remembered.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: HELP_TEMPLATES,
    title: "Templates",
    keywords:
      "template templates profile profiles saved arrangement layout set of sessions open several at once workspace preset scene morning routine daily check drag drop canvas grid preview boxes plus box reorder move a box remove a session placeholder unresolved host reference does not match no host here point it at a host export import json file another machine share send a template to a colleague startup launch at startup open at startup connect at startup autostart auto start run on launch only one template can open at startup checkbox tick several multi-template multi template open several templates at once in order which opens first top of the list play button double-click a row double click to open reorder templates drag a template grip save as template save the grid as a template from the terminals tab serial console left out of template keep this layout button appears disappears matches a template add to the front add to the end cancel already open terminals arrangement will not match how many sessions eight too many slow name colour color chip badge random colour dice edit pencil delete a template empty state create your first template where is the templates list home editor list switch where is the list start screen opens on home x button gone close the editor nothing launches from the editor why is there no open button preview does not match my grid columns row fill stretch tall gaps settings grid one more box than sessions plus box counted shell profiles group custom terminals group local shells hidden in settings sort inside each group grid settings popover change columns without leaving the page drag a session here strip band at the bottom duplicate name same name twice numbered 02 03 renamed automatically duplicate a template copy a template clone save as rename instead of copy make a variant swap sessions two templates called the same thing show all templates recent five import from the splash screen closed editor deleted somewhere else deleted while open create it again discard greyed button no tooltip why is the button grey status bar hint on a disabled button back to the hosts tab templates list library tab templates button get to the list from the editor sizes saved tile sizes row height column width resize the boxes in the editor drag the edges between boxes forget sizes save sizes to template replace what is on the canvas unsaved changes lost overwritten keep editing replaced my template asks before replacing two sessions only two boxes side by side top and bottom stacked up and down vertical horizontal split orientation",
    body: (
      <>
        <Lead>
          A <Nav>template</Nav> is a saved arrangement of terminal sessions.
          Build it once, and one action opens the whole set: four servers and a
          local shell, in the order you want them, without opening five things
          by hand every morning.
        </Lead>
        <p>
          The <Nav>Templates</Nav> tab has three views, switched at its top
          left: <Nav>Home</Nav> (start a template, import one, or pick up a
          recent one), <Nav>Editor</Nav> (build and change one; nothing launches
          from it) and <Nav>List</Nav> (every template, and where they are
          opened). <Nav>Templates</Nav> on the <Nav>Library</Nav> tab also goes
          to the List.
        </p>
        <Detail>
          <H3>Building one</H3>
          <Bullets>
            <li>
              The rail on the left of the editor has four groups: your saved{" "}
              <Nav>hosts</Nav>, the <Nav>local shells</Nav> this machine has,
              your <Nav>custom terminals</Nav> (<Plat win="Git Bash and the like" mac="a Homebrew fish and the like" />) and your
              saved <Nav>shell profiles</Nav>. Drag a row into a box, or click
              it to add it at the end.
            </li>
            <li>
              Sorting works within each group, so hosts, shells and profiles
              never get mixed together. A shell hidden in{" "}
              <Nav>Settings → Appearance</Nav> is hidden here too.
            </li>
            <li>
              Drag a box onto another to change the order, and use the small{" "}
              <Nav>x</Nav> on a box to take that session out. The number in the
              corner is the order it opens in.
            </li>
            <li>
              The same host can appear more than once.
            </li>
            <li>
              To keep a grid you already have open, press{" "}
              <Nav>Save as template</Nav> on the Terminals tab (beside{" "}
              <Nav>Grid Titles</Nav>). This tab opens with those sessions on the
              canvas, in tile order, and the tile sizes; name it and press{" "}
              <Nav>Create</Nav>. The button shows in Grid with two or more
              tiles, when no saved template already opens exactly those.
              Templates can&apos;t hold serial consoles: with one on the grid,
              it asks first and leaves it out.
            </li>
            <li>
              When the grid is a saved template's sessions but you have resized
              its tiles, the same button (now a save icon) asks,
              then writes the sizes to that template. Opening the template in a
              workspace of its own puts them back.
            </li>
          </Bullets>
          <H3>The preview</H3>
          <p>
            The boxes are laid out with the same grid settings as the{" "}
            <SectionLink id="help-sec-terminals">Terminals</SectionLink> grid,
            so what you see is what launching will build.{" "}
            <Nav>Grid settings</Nav>, in the line under the canvas, changes them
            without leaving the page. There is one set of grid settings, so a
            change here changes Terminals too. Drop new sessions on the dashed{" "}
            <Nav>Drag a session here</Nav> strip.
          </p>
          <p>
            A template saves the sessions and their order. It can also keep
            the tile sizes: saved from a grid you resized, or set by dragging
            the lines between the boxes, or a box&apos;s corner, in the editor,
            the same way as on the Terminals grid. A box that would be left
            narrower than the <Nav>Minimum tile width</Nav> moves down a row,
            and a box you move to another place keeps its size. Widths are
            shares of the window and heights are lines of text, so it looks the
            same on a laptop or a wall of monitors. <Nav>Forget sizes</Nav>, on
            the line under the canvas, drops them.
          </p>
          <p>
            A template with exactly two sessions has its own choice under the
            canvas: <Nav>Side by side</Nav> or <Nav>Top and bottom</Nav>. It
            opens that way in a new workspace, whatever <Nav>View</Nav> says
            on the Terminals tab. Picking the other one clears the sizes
            dragged for the old arrangement.
          </p>
          <H3>Names, and finding one again</H3>
          <Bullets>
            <li>
              Two templates cannot share a name. Save a second &ldquo;Morning
              check&rdquo; and it is stored as <Nav>Morning check 02</Nav>.
            </li>
            <li>
              Changing the name of a saved template and pressing{" "}
              <Nav>Save</Nav> renames it; it does not make a copy. To copy one,
              use the <Nav>Duplicate</Nav> button on its row in the{" "}
              <Nav>List</Nav>. The copy is numbered like a clashing name, appears
              directly under the original, and never opens at startup.
            </li>
            <li>
              The color button beside the name gives the template a color in
              the <Nav>List</Nav>. Its dice picks a random color no other
              template has.
            </li>
            <li>
              The tab opens on <Nav>Home</Nav> each time Broadside starts. A
              template you opened in the editor stays there while you visit other
              tabs, until you press <Nav>Home</Nav> or <Nav>List</Nav>.
            </li>
            <li>
              <Nav>Home</Nav> or <Nav>List</Nav> closes the editor. With unsaved
              changes they ask first: <Nav>Discard</Nav> closes it,{" "}
              <Nav>Keep editing</Nav> stays. <Nav>Editor</Nav> is greyed while
              nothing is open in it.
            </li>
            <li>
              Putting something else on the canvas while it has unsaved changes
              asks first: another template from the menu, <Nav>Edit</Nav> or{" "}
              <Nav>Duplicate</Nav> in the Terminals
              tab's <Nav>plus button</Nav> menu, <Nav>Save as template</Nav> on
              the Terminals tab, or an import. <Nav>Keep editing</Nav> leaves your work as it was.
            </li>
            <li>
              If a template is deleted while it is open in the editor (from the
              Terminals tab's <Nav>plus button</Nav> menu), nothing on the canvas
              is lost: <Nav>Create</Nav> saves it again as a new template, or{" "}
              <Nav>Discard</Nav> closes the editor.
            </li>
          </Bullets>
          <H3>Opening one</H3>
          <Bullets>
            <li>
              On the <Nav>List</Nav>, press the play button on a row, or
              double-click the row. It opens every session in the saved order and
              takes you to the Terminals tab. The pencil opens it in the editor.
            </li>
            <li>
              Or open one from the <Nav>Templates</Nav> section of the Terminals
              tab's <Nav>plus button</Nav> menu.
            </li>
            <li>
              To open several, tick them and press <Nav>Multi-template</Nav>.
              They open one after another, top of the list first, and a dialog
              shows that order before anything opens. Drag a row by the grip
              beside its checkbox to change the order.
            </li>
            <li>
              With terminals already open you are asked where the new tabs go:{" "}
              <Nav>New workspace</Nav> (a workspace of their own, named after
              the template), <Nav>add to the front</Nav> or{" "}
              <Nav>add to the end</Nav> of the workspace on screen, or{" "}
              <Nav>cancel</Nav>. Several templates with New workspace get one
              workspace each. Once there is more than one workspace, a line
              under the front and end buttons names the one they add to.
              Opening a template never closes anything.
            </li>
            <li>
              Anything the template names that this machine does not have (a
              deleted host, <Plat win="a removed WSL distro" mac="a shell that is no longer installed" />) is listed in that dialog and
              skipped. The rest still opens.
            </li>
          </Bullets>
          <H3>Opening at startup</H3>
          <p>
            One template, at most, can open itself when Broadside starts. The
            setting is in the editor's top bar and has two on positions:
          </p>
          <Bullets>
            <li>
              <Nav>Open the tabs at startup</Nav> opens the tabs without
              connecting. Each one waits on its <Nav>Reconnect</Nav> button.
            </li>
            <li>
              <Nav>Open and connect at startup</Nav> also connects them, so live
              sessions start as soon as Broadside does. Saving this asks you to
              confirm.
            </li>
          </Bullets>
          <p>
            Choosing it on one template takes it off whichever one had it.
            While a template opens at startup, Broadside starts on{" "}
            <Nav>Terminals</Nav> and <Nav>Settings → Startup</Nav> is greyed.
          </p>
          <H3>Export and import</H3>
          <Bullets>
            <li>
              An exported file lists each host by label, address, port and user
              name. It never contains credentials.
            </li>
            <li>
              Importing matches those against <Plat win="this PC's" mac="this Mac's" /> hosts. Anything that
              does not match arrives as a named box for you to point at a real
              host. Importing never creates or changes a host, and never sets a
              template to open at startup.
            </li>
            <li>
              Local shells and profiles belong to one <Plat win="PC" mac="Mac" />. They travel by name,
              so a template made elsewhere still tells you what it wanted when{" "}
              <Plat win="this PC" mac="this Mac" /> does not have it.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: HELP_TERMINALS,
    title: "Terminals",
    keywords:
      "terminal tab interactive shell profile ssh profile folder allowed characters accented letter umlaut refused cant contain folder not typed opened without its folder profiles import export reorder grip survive reset backup restore startup command run again rerun play icon local powershell pwsh wsl cmd command prompt drag reorder find search maximize close all conpty pty plus launcher reconnect divider launcher section height taller shorter resize a section drag the bottom edge reset section heights session disconnected scrollback stack clean screen mouse reporting stuck htop garbage path restart shortcut commands scope shortcut label friendly name which command will it run see the command alt arrow switch next previous keyboard navigation copy paste clipboard right-click select ctrl shift c v go to session jump scroll center grid tiled layout split screen tabs toggle side by side watch several settings columns across item width height characters rows starting layout default size auto profile profiles saved launch working directory folder browse startup command name label how many claude open in directory eye hide show title bar header chrome peek hover outline host colour selected active tile denser rename pencil tab name title exclude ignore hide from grid order rearrange match two terminals side by side full window fullscreen ctrl shift g keyboard shortcut not f10 mc nano function key strip reveal slide focus controls ctrl shift t toolbar keyboard reach tab key drag resize tile edge corner handle reset size back to settings resize one tile only independent tile sizes resize tiles together lock unlock different sized tiles corner grip shorter tile than its row blank space under a tile shaded empty area two tiles cant resize line between two tiles ticking resets the grid grid locked status bar lock icon click to unlock lock grid freeze the grid stop resizing cant resize tiles any more handles gone accidentally resized nudged moved the line by mistake splitter drag the line between tiles top edge of the bottom tile make the bottom terminal shorter taller row bigger column wider full width tile minimum tile width moves down to the next row wraps drops to the next row blank space beside a tile empty space narrower tile alone in its row row height taller tile does not shrink the others scroll down fit rows to the window minimum tile height tiles too small many terminals unusable single terminal fills ignores grid settings custom terminal application git bash msys2 cygwin exe program arguments browse add your own posix family command language broadcast rail send to several at once composer targets in place reset display redraw garbled stuck full screen prompt dialog box debconf needrestart kernel upgrade escape sequences echoed arrow keys not working enter tab unresponsive noninteractive ctrl l redraw prompt blank pane after reset why no ctrl c interrupt stray ^l character while command running sleep long command still clears output disappeared missing after reset display screen wiped when command finished full reset lost my history scrollback gone after reset display claude code garbled withdraw redraw type ahead kept reset grid drag never changes settings short last row stretch tall tile in the last column leave the gap fill hole uneven columns trimmed to terminals open auto fit fewer than columns try again retry failed connection unreachable close tab focus ring where is the keyboard esc leaves the strip back to the terminal tab wraps does not go into the grid hidden buttons appear when focused status bar count sessions connected red tab not connected magnify enlarge shrink squint hard to read focus follows mouse hover highlight which tile is active where does my typing go paste lands wrong terminal mouse over outline moves view menu sessions menu grouped controls toolbar crowded buttons missing where did the button go reset grid reset display side by side compact tab labels small window narrow 1024 rail fits tiles too small grid unusable ridiculous cramped one column stacked single column instead of two why did the grid stack minimum window size small screen laptop 16 inch large monitor app font size big text buttons lost their labels icons only sessions button cut off clipped edge horizontal scrollbar chrome too big too many terminals open at once how many can i watch greyed out ghosted dimmed pale disabled menu entry vanished where did reset grid go why cant i click it full tab labels checkbox tick empty box unchecked initials dot esc does nothing in fullscreen does not exit maximized terminal grid ctrl shift g only vi vim editor keeps escape empty grid nothing to show view menu disappears behind strip menu cut off top of screen dropdown clipped in fullscreen pull tab handle grabber top centre middle of the top edge how do i get the toolbar back controls gone cant find the toolbar in fullscreen top edge does not open the strip any more moving the mouse to the top does nothing click the tab tab does not open the strip nothing happens when i hover the tab strip blinks flickers bounces after closing a menu focus changes too fast moving to the toolbar sweeping across tiles crossing a tile on the way wrong tile became active settle pause delay before focus moves shortcut list changed to the wrong session go button keeps the keyboard stuck in the toolbar cannot type after pressing go have to click the tile again serial console com port baud rate line speed 9600 115200 8n1 console cable usb serial adapter router switch firewall rs232 db9 rj45 rollover port already in use access denied putty tera term blank pane press enter garbage characters wrong speed unplugged disconnected select a tab with the keyboard arrow keys along the tab strip cannot reach the tabs by tabbing home end enter choose session no mouse typing went into the other window wrong application typed in my browser by mistake keystrokes lost window not focused not the active window inactive background looks active but is not scroll bars appear on hover when unfocused alt tab back to broadside outline moved while i was away click to activate first click activates and selects hover does not focus the window focus follows mouse across applications how many matches find bar does not say how many no count number of results 3 of 17 which match am i on next previous match highlight all matches yellow search scrollback for a word ctrl f in a terminal search says nothing found when there are matches retry all close failed unhide all bulk repair reconnect everything red tabs at once clear away dead tabs remove failed connections tidy up serial shortcut scope greyed go button disabled no commands for com port no serial shortcuts empty picker list nothing to pick manage shortcuts add the first one console cable cisco ios show version tab colour color random colour dice unused colour local shell tint powershell blue command prompt wsl which tab am i typing in profile colour terminal background background color background colour per host per profile red background production prod server dark background in light theme light background in dark theme pane color text color flips preview theme follow host's background my font is missing inter segoe ui arial proportional not in the list why cant i pick my favourite font variable width scrollback scroll back buffer history how far up can i scroll output cut off truncated lost older lines gone only 1000 lines 5000 lines memory per pane raise the limit end a session hang up disconnect without closing the tab unplug keep the pane keep the output stay on screen close the shell not the tab mangled garbled box drawing characters question marks accents emoji utf-8 unicode code page 437 chcp 65001 claude logo ascii art broken corners weird symbols in powershell local shell encoding disconnect all hang up every session at once keep all the tabs bulk unplug ask before acting on more than confirmation threshold are you sure stop asking me so often too many prompts guard limit 5 default 1 to 11 broadcast button greyed disabled one terminal only nothing to broadcast to rail hidden ssh pill is it back yet rebooted reconnect check icmp ping port check green red amber percentage last two minutes advanced grid settings collapsed section starting number seed default unchecking auto lands on your own numbers 80x24 classic terminal size reset defaults just the advanced section session timeout idle close automatically inactivity why did my terminal close by itself left it overnight closed while i was away keep alive keepalive nat firewall state table connection dropped silently hangs after a while disable the timeout never close sleep 120 long running command was closed while it was running foreground background job ampersand tmux screen vim editor full screen program never times out how does it know paste mode plain sh dash device cli no shell integration falls back spinner connecting forever stuck on connecting nothing happening is it frozen hung blank pane black screen after connecting no prompt taking ages slow to open which half is slow signed in waiting for the login screen wireless vpn latency why does it take ten seconds save as profile save tab as profile make a profile from this tab turn a tab into a profile last command current folder already a profile duplicate a profile copy clone make another one like this second profile same shell different folder profile copy numbered delete profile double click doubleclick two clicks confirm dialog ok cancel are you sure guard accidental deletion undo a deleted profile single click does nothing bin trash icon copy of a copy nested copy copy numbering collapses close others close other tabs keep only this one close everything except this tab close other ssh close other command prompts close other powershell right click a tab menu filter by kind show only ssh hide powershell hide local shells view filter all none tabs missing where did my tabs go hidden by filter select then right click to copy right click copies highlight does not copy any more clipboard overwritten by selecting import profile import profiles export profile export profiles importing profiles exporting profiles profile file profiles file json file of profiles share profiles copy profiles to another pc move profiles another machine carry my profiles back up profiles restore profiles profile import preview startup command shown before importing profile already taken numbered copy on import custom terminal matched by name struck through after import which shell did this profile use remembers the name of the missing shell hover a struck through profile tells you which terminal to re-add edit pre-picks the shell after you add it back profiles on the hosts tab third switch position profiles list table manage profiles somewhere bigger export a single profile export one profile export just this one tick boxes export selected profiles per profile export where do i see the folder and startup command without hovering launch a profile from the hosts tab open profiles from the profiles list multi-profile multi profile open several profiles at once open four shells in one go greyed multi-profile button nothing ticked opening the same profile twice does not ask second shell same folder ticked profile missing shell skipped hosts in the plus menu open a host from the terminals tab launcher hosts section saved hosts list in the launcher without leaving terminals collapse section roll up sections expand collapse twisty chevron fold sections away remembered across restarts persisted collapsed menu too long scrolling past hosts to reach profiles how many applies to hosts open three sessions to one host already open host second session to the same host does not ask why does the hosts tab ask and the plus menu not menu cut off at the bottom serial console cut off profiles cut off have to scroll the window to reach it menu taller than the window fits the window resize add a host from the plus menu new host from the terminals tab reorder profiles on the hosts tab drag a profile row grip move profile columns resize profile columns hide profile columns paste double spaced blank line between every line extra empty lines crlf windows line endings vs code notepad multi-line paste runs each line bracketed paste waits for enter right click goes to tmux menu claude code pasted twice double paste shift right click mouse program save as template save the grid as a template keep this layout as a template template button next to the eye workspace workspaces group tabs groups of tabs switch between sets of tabs hide these tabs show only these tabs new workspace move tab to workspace rename workspace close workspace workspace row strip reorder workspaces drag a workspace change the order of workspaces too many workspaces scroll the workspace row off the end saved workspaces gone after restart snapshot snapshots save snapshot button update snapshot button snapshot changed save workspaces back camera button refresh button controls row snapshot color dot snapshot colour rename a snapshot snapshot workspaces save all workspaces serial console left out of snapshot open every workspace again restore my workspaces connect button not connected waiting held add alongside replace connect all workspaces connect everything at once reconnect every workspace staggered batches a few at a time stop connecting close all workspaces close every workspace which workspace does the template go into grid in one workspace tabs in another each workspace its own view tabs or grid per workspace both workspaces switch to grid together controls row toolbar hidden tucked away where did the toolbar go buttons gone top of the terminals tab tab at the top centre hover to show the controls keep the toolbar on screen auto-hide controls view menu reorder the sections of the plus menu move sections drag section heading put templates first change the order of the launcher templates in the plus menu open a template from the terminals tab launcher templates section edit a template duplicate a template copy a template delete a template reorder templates apt progress bar left behind twice duplicate progress line after closing a tile stale status line resize leftovers closed a tab by accident clicked the x twice closed the wrong tab ask before closing a connected terminal close tab confirmation turn the close question back on renumber renumbered numbers changed after closing a tab 03 became 02 tab number moved down lowest free number reused tab numbers launcher columns two columns three columns side by side sections move a section to another column new column serial console draggable move serial to the top reset launcher layout menu too wide fewer columns filter the launcher type to filter find a profile in the plus menu search hosts profiles templates shells long list more than ten filter box no matches enter opens top match details card hover card popup tooltip full name cut off truncated dots ellipsis what does this profile run see the startup command without opening edit which folder which shell sign-in key file notes what does this template open launcher width wider menu long names fit the name three quarters of the window ultrawide advanced search names only search details too blue button filter by name only startup command not found" +
      onMac(
        "zsh bash fish login shell etc shells homebrew command key cmd c cmd v option arrow word jump alt drag cu.usbserial usbmodem dev cu screen minicom coolterm mac",
      ),
    body: (
      <>
        <Lead>
          <Nav>Terminals</Nav> gives you full, interactive terminal sessions, one
          per tab. Each tab is a real <Term term="shell" /> running over a{" "}
          <Term term="PTY" />, so editors, progress bars and anything that needs a
          live screen all work normally.
        </Lead>
        <Detail>
          <H3>Remote and local shells</H3>
          <Bullets>
            <li>
              Open a remote shell from the <Nav>Library</Nav> tab, or from the{" "}
              <Nav>Hosts</Nav> section of the <Nav>plus button</Nav> menu at the
              end of the tab strip. The connection runs over{" "}
              <Term term="SSH" />.
            </li>
            <li>
              <OnWindows>
                The same <Nav>plus button</Nav> opens local Windows shells:
                Windows PowerShell, PowerShell 7 (pwsh), Command Prompt and any
                installed WSL distributions.
              </OnWindows>
              <OnMac>
                The same <Nav>plus button</Nav> opens the Mac's own shells:
                your login shell (zsh, unless you changed it) first, then bash
                and the others macOS lists as shells
                <IfPowershell>
                  , and PowerShell while PowerShell 7 (<code>pwsh</code>) is
                  installed
                </IfPowershell>
                . Each starts as a login
                shell in your home folder, so your profile, your PATH and the
                Homebrew tools on it are all there.
              </OnMac>
            </li>
            <li>
              While terminals are open, the row of controls at the top (
              <Nav>Tabs</Nav>, <Nav>Grid</Nav>, <Nav>View</Nav>,{" "}
              <Nav>Sessions</Nav> and the <Nav>plus button</Nav>) is tucked away
              behind a small tab at the top centre. Hover or click the tab to
              bring the row down; it goes back up once you have used it, and{" "}
              <Nav><Keys k={SHORTCUTS.focusControls} /></Nav> brings it down with the keyboard in it. To
              keep it on screen, untick <Nav>View</Nav> &gt;{" "}
              <Nav>Auto-hide controls</Nav>, or{" "}
              <Nav>Settings → Sessions → Controls row</Nav>: they are the same
              switch.
            </li>
            <li>
              Under the <Nav>How many</Nav> box the menu has five sections:{" "}
              <Nav>Local shells</Nav>, <Nav>Hosts</Nav>, <Nav>Profiles</Nav>,{" "}
              <Nav>Templates</Nav> and <Nav>Serial console</Nav>. Click the
              arrow beside a section's name to roll it up; it stays rolled up
              until you open it again. Long lists scroll inside the menu.
            </li>
            <li>
              A section with more than 10 entries has a <Nav>Filter</Nav> box
              under its heading. Type one or more words: a row stays when every
              word is in its name. <Nav>Enter</Nav> opens the top match, which
              is outlined, and <Nav>Esc</Nav> clears the box.
            </li>
            <li>
              The button at the right end of a filter box turns on{" "}
              <Nav>Advanced search</Nav>, for every box at once: the details
              count too, such as a profile&apos;s folder or startup command, or
              a host&apos;s address, tag or notes. The button is blue while it
              is on. It is off by default, and also in <Nav>Settings → Appearance → Launcher layout</Nav>.
            </li>
            <li>
              Rest the pointer on a profile, host, template or local shell for a
              details card beside its column. It shows the full name and what the
              row does: the shell or host it opens, the folder and startup
              command, a host&apos;s address and sign-in, or the sessions a
              template opens.
            </li>
            <li>
              The sections sit in columns side by side, two by default: local
              shells and hosts on the left, the rest on the right. Choose 1, 2
              or 3 columns in <Nav>Settings → Appearance → Launcher layout</Nav>. A
              column with nothing in it is not shown, and a window too narrow
              for the columns shows fewer. Each column widens to show the
              longest name in it, until the menu is three quarters as wide as
              the window; a name longer than that is cut short.
            </li>
            <li>
              Drag a section by the grip at the left of its heading to move it,
              to any place in any column. While you drag, a{" "}
              <Nav>New column</Nav> box at the right starts another column, up
              to the number set in Settings. Where each section sits is kept
              across restarts.
            </li>
            <li>
              Fewer columns in Settings moves the sections of the columns that
              go to the bottom of the last one left. More columns lays the
              sections out in that number's default columns.
            </li>
            <li>
              To change a section height, drag the bottom edge of an open
              section to make it taller or shorter; the height is kept across
              restarts. In a full column, a section grows by taking height from
              the others in it, down to three rows each, or fewer when the
              window is too short for three. Double-click the edge
              to give that section back its own height.{" "}
              <Nav>Reset launcher layout</Nav> in{" "}
              <Nav>Settings → Appearance</Nav> puts every section back in its
              default column at its own height.
            </li>
            <li>
              Click a template under <Nav>Templates</Nav> to open it. If tabs are
              already open, you are asked whether the new ones go at the front
              or the end. Hover a template for <Nav>edit</Nav>,{" "}
              <Nav>duplicate</Nav> and <Nav>delete</Nav>: edit and duplicate open
              it on the <Nav>Templates</Nav> tab. A duplicate arrives named
              with the next free number (<Nav>Name 02</Nav>) and is not saved
              until you save it there. Drag the grip to change the order, which
              is the same order as the Templates tab's List.
            </li>
            <li>
              <Nav>How many</Nav> applies to hosts as well: set it to three and
              one click opens three sessions. A host that already has a tab is
              marked <Nav>already open</Nav>, and picking it opens another.{" "}
              <Nav>New</Nav> beside the <Nav>Hosts</Nav> heading takes you to the
              form for adding a host.
            </li>
            <li>
              Rename a local shell tab with the <Nav>pencil</Nav> on the tab:
              type a name and press <Nav>Enter</Nav> (or <Nav>Esc</Nav> to
              cancel). An empty name puts the shell's own name back. The new
              name lasts until you close Broadside.
            </li>
            <li>
              A second tab on the same shell or host is numbered:{" "}
              <Plat
                win={
                  <>
                    <Nav>PowerShell</Nav>, then <Nav>PowerShell 02</Nav>,{" "}
                    <Nav>PowerShell 03</Nav>
                  </>
                }
                mac={
                  <>
                    <Nav>zsh</Nav>, then <Nav>zsh 02</Nav>, <Nav>zsh 03</Nav>
                  </>
                }
              />
              . A tab keeps its number: moving or closing other tabs never
              renumbers it, and a new tab takes the lowest number that is free.
            </li>
          </Bullets>
          <H3>Workspaces</H3>
          <Bullets>
            <li>
              A workspace is a group of open tabs. The Terminals tab shows one
              workspace at a time; the terminals in the others keep running out
              of sight.
            </li>
            <li>
              Start one with <Nav>New workspace</Nav> in the{" "}
              <Nav>Sessions</Nav> menu, or <Nav>Move to a new workspace</Nav>{" "}
              on a tab's right-click menu. Once there are two, a row of
              workspaces appears above the tabs: click one to show it, and its
              <Nav>+</Nav> starts another.
            </li>
            <li>
              Drag a workspace along the row to change the order. When there
              are more than fit, the row scrolls sideways with the mouse wheel
              or its scrollbar.
            </li>
            <li>
              Anything you open lands in the workspace on screen. Move a tab to
              another by right-clicking it, or by dragging it onto that
              workspace in the row.
            </li>
            <li>
              Double-click a workspace to rename it. Right-click it for a color
              (<Nav>Custom color</Nav> picks any color,{" "}
              <Nav>Random color</Nav> one no other workspace has) or{" "}
              <Nav>Close workspace</Nav>, which closes every tab in it after
              asking. <Nav>Close all workspaces</Nav>, at the bottom of the{" "}
              <Nav>Sessions</Nav> menu, closes every tab in every workspace,
              also after asking.
            </li>

            <li>
              Opening a template while terminals are open offers{" "}
              <Nav>New workspace</Nav>, which puts its tabs in a workspace named
              after the template. A template opened into an empty, unnamed
              workspace gives it its name too.
            </li>
            <li>
              <Nav>Close all</Nav>, <Nav>Close others</Nav>, the Filter, the
              grid and the <Nav>Broadcast</Nav> rail only see the workspace on
              screen, so nothing is sent to a terminal you cannot see.
            </li>
            <li>
              Each workspace has its own <Nav>Tabs</Nav> / <Nav>Grid</Nav>{" "}
              choice, so one can be a grid of tiles while another shows one
              tab at a time; switching workspace switches the view with it. A
              new workspace starts with the view of the one on screen, and
              after a restart the first workspace starts with the view you
              last chose. A template doesn&apos;t change it. The rest of the{" "}
              <Nav>View</Nav> menu (hidden tiles, title bars,{" "}
              <Nav>Resize tiles together</Nav>, <Nav>Lock grid</Nav>) is the same in every
              workspace. Leaving the grid also leaves grid fullscreen.
            </li>
            <li>
              A workspace that loses its last tab goes away. Workspaces are not
              saved on their own: when Broadside closes they are gone. To keep
              one, use <Nav>Save as template</Nav>; to keep them all, save a
              snapshot.
            </li>
          </Bullets>
          <H3>Snapshots</H3>
          <Bullets>
            <li>
              A <Nav>snapshot</Nav> keeps every open workspace under one name:
              its tabs in order, its name and color, Tabs or Grid, and its
              grid sizes. Save
              one with <Nav>Sessions</Nav> &gt;{" "}
              <Nav>Snapshot workspaces</Nav>, or{" "}
              <Nav>Save open workspaces</Nav> on <Nav>Library</Nav> &gt;{" "}
              <Nav>Snapshots</Nav>. Snapshots can&apos;t hold serial consoles:
              the save warns when one is open and leaves it out.
            </li>
            <li>
              Open one from <Nav>Library</Nav> &gt; <Nav>Snapshots</Nav> with its
              play button, or by double-clicking the row. With tabs already
              open you are asked first: <Nav>Add alongside</Nav> keeps them,{" "}
              <Nav>Replace</Nav> closes every open tab in every workspace.
            </li>
            <li>
              A snapshot with more than two workspaces opens without connecting.
              Each workspace shows a <Nav>Connect</Nav> button in the middle,
              which connects that workspace&apos;s sessions and no others. Change
              the number, or have every snapshot connect at once, in{" "}
              <Nav>Settings → Sessions → Snapshots</Nav>; turning that on asks
              first.
            </li>
            <li>
              To connect every waiting workspace at once, use{" "}
              <Nav>Connect all workspaces</Nav> in the <Nav>Sessions</Nav> menu,
              or the second button under <Nav>Connect</Nav>. Local shells start
              straight away; SSH sessions start a few at a time, at most three to
              one host, and a toast counts them with <Nav>Stop</Nav> to hold the
              rest.
            </li>
            <li>
              A snapshot has no editor. The pencil changes its name and the
              color dot before it (the palette, any color, or the dice for one
              no other snapshot has). The update button replaces what it holds
              with what is open now (asks first) and keeps its color, and the bin
              deletes it.
            </li>
            <li>
              The Terminals controls row has the same buttons. After you open,
              save or update a snapshot there and then change the workspaces, an
              update button appears to save the changes back to it (asks
              first). Two or more workspaces that match no snapshot show a
              camera button to save them as a new one. Switching workspaces is
              not a change.
            </li>
          </Bullets>
          <H3>
            <Plat
              win="Serial consoles (COM ports)"
              mac="Serial consoles"
              both="Serial consoles (COM ports on Windows)"
            />
          </H3>
          <Bullets>
            <li>
              <OnWindows>
                The <Nav>plus button</Nav> menu lists this PC's COM ports under{" "}
                <Nav>Serial console</Nav>. Picking one opens the console cable
                as an ordinary terminal tab, beside your SSH sessions. Where
                Windows knows the adapter's product name, it is shown under the
                port.
              </OnWindows>
              <OnMac>
                The <Nav>plus button</Nav> menu lists this Mac's serial ports
                under <Nav>Serial console</Nav>, by their device names (a USB
                adapter is usually <Nav>cu.usbserial-…</Nav> or{" "}
                <Nav>cu.usbmodem…</Nav>). Picking one opens the console cable as
                an ordinary terminal tab, beside your SSH sessions. Where macOS
                knows the adapter's product name, it is shown under the port.
              </OnMac>
            </li>
            <li>
              The box beside each port is the <Nav>line speed</Nav> (baud). It
              starts at <Nav>9600</Nav>, the usual console speed; if your device
              wants another, such as <Nav>115200</Nav>, its documentation will
              say. The speed you use is remembered for that port.
            </li>
            <li>
              A new serial tab stays empty until the device says something.
              Press <Nav>Enter</Nav> to bring up its prompt. If you get garbage
              instead of text, the speed is probably wrong; it is shown on the
              tab (
              <Nav>
                <Plat win="COM3 @ 9600" mac="cu.usbserial-1420 @ 9600" />
              </Nav>
              ).
            </li>
            <li>
              <OnWindows>
                A COM port can be open in only one program at a time. If another
                program (PuTTY, Tera Term) has it, close that one and press{" "}
                <Nav>Try again</Nav>.
              </OnWindows>
              <OnMac>
                A serial port can be open in only one program at a time. If
                another program (screen, minicom, CoolTerm) has it, close that
                one and press <Nav>Try again</Nav>.
              </OnMac>
            </li>
            <li>
              <Nav>How many</Nav> does not apply to serial ports, and resizing
              the pane does not tell the device its new size.
            </li>
            <li>
              Serial tabs can be broadcast to from{" "}
              <SectionLink id="help-sec-ptybroadcast">
                PTY Broadcast
              </SectionLink>{" "}
              and the <Nav>Broadcast</Nav> rail. Every serial send asks for
              confirmation first.
            </li>
          </Bullets>
          <H3>How local shells are detected (important)</H3>
          <Bullets>
            <li>
              <OnWindows>
                Broadside finds shells through your Windows PATH, so it does not
                matter where they are installed as long as the installer added
                them to PATH. A shell that is not on PATH (an unzipped portable
                copy, for example) will not appear in the list.
              </OnWindows>
              <OnMac>
                Broadside finds shells in <code>/etc/shells</code>, the Mac's own
                list of login shells. The ones macOS comes with are always there;
                a shell you install yourself (fish from Homebrew, for example)
                appears once it is added to that file, which is the same step
                that lets you make it your login shell. Your login shell is
                listed first. PowerShell 7 (<code>pwsh</code>) is listed as{" "}
                <Nav>PowerShell</Nav> whenever it is installed, from Homebrew
                or Microsoft's installer, with no need to add it anywhere; it
                leaves the list if it is removed.
              </OnMac>
            </li>
            <li>
              Broadside reads <Plat win="PATH" mac="the list" /> when it starts.
              If you install a new shell while the app is already running,
              restart Broadside for it to show up in the launcher.
            </li>
            <li>
              Hide shells you do not use in <Nav>Settings</Nav> under{" "}
              <Nav>Appearance</Nav>.
            </li>
          </Bullets>
          <H3>Your own terminal applications</H3>
          <Bullets>
            <li>
              <OnWindows>
                Detection only finds the shells Broadside knows how to look for.
                For anything else, such as <Nav>Git Bash</Nav>, MSYS2 or Cygwin,
                open <Nav>Settings</Nav> and the <Nav>Custom terminals</Nav>{" "}
                section and add it yourself. <Nav>Add Git Bash</Nav> fills in
                the usual path and options for you.
              </OnWindows>
              <OnMac>
                Detection only finds the shells in <code>/etc/shells</code>
                <IfPowershell> and PowerShell</IfPowershell>. For anything else,
                such as a shell you have not registered there, open{" "}
                <Nav>Settings</Nav> and the <Nav>Custom terminals</Nav> section
                and add it yourself.
              </OnMac>
            </li>
            <li>
              Give it a name (used in the launcher and as the tab title), the
              full path to the program (<Nav>Browse</Nav> finds it), any
              arguments it needs, and which command language it speaks.{" "}
              <OnWindows>
                For Git Bash, the arguments <code>--login -i</code> give you its
                familiar colored prompt and the full set of Unix tools.
              </OnWindows>
              <OnMac>
                For a shell, <code>--login</code> loads your profile, and with
                it the tools on your PATH.
              </OnMac>
            </li>
            <li>
              The program must be a full path to{" "}
              <Plat
                win={
                  <>
                    a real <code>.exe</code>
                  </>
                }
                mac="a file that exists and is marked executable"
              />
              ; Broadside checks this when you save.
            </li>
            <li>
              The command language decides which <Nav>PTY Broadcast</Nav> tab
              the terminal joins, so a broadcast command always suits every
              shell it reaches. A Bash-like (<Term term="posix" />) terminal
              joins the <Nav><Plat win="WSL / POSIX" mac="Local shells" /></Nav> tab.
            </li>
            <li>
              A terminal you add appears in the <Nav>+</Nav> menu straight away,
              with no restart, and can be used by a saved shell profile like any
              other shell. Removing one takes it out of the launcher; a profile
              still pointing at it is flagged rather than silently broken.
            </li>
          </Bullets>
          <H3>Tab colors</H3>
          <Bullets>
            <li>
              A host's tabs and grid tiles wear the host's color. Local tabs are
              colored by the kind of shell (one color each for{" "}
              <Plat
                win="PowerShell, Command Prompt, WSL, Bash-like terminals and serial"
                mac={
                  <IfPowershell without="Bash-like shells such as zsh and bash, and serial">
                    Bash-like shells such as zsh, PowerShell and serial
                  </IfPowershell>
                }
              />
              ), so you can
              see at a glance which command language you are about to type in.
              Change them, or set any to <Nav>None</Nav>, in{" "}
              <Nav>Settings</Nav> under <Nav>Custom terminals</Nav>;{" "}
              <Nav>Defaults</Nav> puts them all back. The dice on a row picks a
              random color no other kind of shell has.
            </li>
            <li>
              A <b>profile</b> can have its own color, picked when you create
              it, so two profiles on the same shell can be told apart. Left
              alone, it uses its shell's color. The dice picks a random color
              no other profile has.
            </li>
          </Bullets>
          <H3>Terminal backgrounds</H3>
          <Bullets>
            <li>
              A host or a profile can have its own{" "}
              <Nav>Terminal background</Nav>, set in the host form on the{" "}
              <Nav>Hosts</Nav> tab or in the profile form. Every pane it opens
              uses it, which makes a production server hard to mistake. Pick a
              preset, any color from the last swatch, or <Nav>Theme</Nav> to
              follow the app theme again.
            </li>
            <li>
              An SSH profile left on <Nav>Host's background</Nav> uses its
              host's; a profile's own background wins over its host's. A change
              reaches tabs that are already open.
            </li>
            <li>
              Text and program colors follow the background: a dark background
              gets light text and a light one dark text, whatever the theme. The
              preview under the swatches shows how it will read.
            </li>
          </Bullets>
          <H3>Shell profiles</H3>
          <Bullets>
            <li>
              A profile is a saved local shell that opens the way you want it: a
              chosen shell, a working directory, and an optional command that
              runs the moment the shell is ready. Open the{" "}
              <Nav>plus button</Nav> and use the <Nav>Profiles</Nav> section at
              the bottom of the menu to create, launch, edit or delete them.
            </li>
            <li>
              <Nav>New</Nav> opens a short form: a name (which becomes the tab
              label), the shell, a <Nav>Working directory</Nav> (type it or use{" "}
              <Nav>Browse</Nav>; leave it empty to start in your home folder), an
              optional <Nav>Startup command</Nav>, and an optional{" "}
              <Nav>Tab color</Nav> and <Nav>Terminal background</Nav>.
            </li>
            <li>
              Launching a profile opens the shell in that folder and, once the
              prompt appears, types the startup command and presses Enter for
              you. For example, a profile can open{" "}
              <Plat win="PowerShell 7" mac="zsh" /> in a project folder and
              start a command-line tool there in one click.
            </li>
            <li>
              <b>Save a tab as a profile:</b> right-click the tab and pick{" "}
              <Nav>Save as profile</Nav>. The form opens filled in with the
              tab&apos;s name, its shell or host, a new color, and the folder
              and last command read from its prompt, so check them before you
              save. A field the prompt does not show is left with what the tab
              opened with, or empty. A tab that is already a profile asks
              first and offers <Nav>Duplicate</Nav>.
            </li>
            <li>
              <b>Run the startup command again</b> with the play icon on the
              tab (hover it) or the tab&apos;s right-click menu, for example
              after quitting the tool it started. It types the command into
              whatever is running in that tab, so use it at the shell prompt.
            </li>
            <li>
              <b>A profile can open an SSH host.</b> Pick the host under{" "}
              <Nav>SSH hosts</Nav> in the <Nav>Shell</Nav> list. Once you are
              logged in, the profile types <code>cd</code> to its{" "}
              <Nav>Working directory</Nav> (a folder on the host, such as{" "}
              <code>~/projects/app</code>) and then its startup command. The
              folder works with POSIX shells such as bash, zsh and fish.
            </li>
            <li>
              <b>An SSH profile&apos;s folder</b> can only use the letters A to
              Z, digits, spaces and <code>{". _ - ~ / + , @ : = # ( ) [ ]"}</code>.
              For a folder with any other character, such as an accented
              letter, leave <Nav>Working directory</Nav> empty and start the
              startup command with <code>cd</code> instead. A profile saved
              before this rule that breaks it opens without its folder or
              startup command, and says so.
            </li>
            <li>
              <b>A destructive startup command on an SSH profile</b> (one that
              matches a Broadcast guard rule, such as <code>rm -rf</code>) gets
              an amber warning in the form. Opening the profile asks you to type{" "}
              <Nav>CONFIRM</Nav>, unless you ticked{" "}
              <Nav>Don&apos;t ask me again</Nav> there (turn it back on under{" "}
              <Nav>Settings</Nav> &gt; <Nav>Security</Nav> &gt;{" "}
              <Nav>Dismissed warnings</Nav>). That includes opening one profile
              from <Nav>Library</Nav> &gt; <Nav>Profiles</Nav>. A template, a
              snapshot or several profiles opened together open it waiting for{" "}
              <Nav>Reconnect</Nav>, and{" "}
              <Nav>Reconnect all</Nav> or a workspace&apos;s <Nav>Connect</Nav>{" "}
              leave it alone.
            </li>
            <li>
              Profiles honour the <Nav>How many</Nav> count. A profile with a
              startup command asks before opening more than one copy, since each
              copy runs the command again.
            </li>
            <li>
              Hover a profile in the launcher for <Nav>edit</Nav>,{" "}
              <Nav>duplicate</Nav> and <Nav>delete</Nav>. <Nav>Duplicate</Nav>{" "}
              puts a <Nav>(copy)</Nav> just below the original, which is the
              quick way to make profiles that differ by one setting.{" "}
              <Nav>Delete</Nav> needs a double-click and then a confirmation, so
              a stray click cannot remove one. Terminals already opened from a
              deleted profile keep running.
            </li>
            <li>
              Drag a profile by the grip at the left of its row to change its
              place in the list.
            </li>
            <li>
              <b>The Library tab has a fuller list.</b> Set the switch at the
              top of the <Nav>Library</Nav> tab to{" "}
              <Nav>Profiles</Nav> for a table that shows each profile's folder
              and startup command. Everything the launcher does works there too,
              and you can also export a single profile, or just the ones you
              tick. The terminal button on a row, or a double-click on the row,
              opens that profile, and{" "}
              <Nav>Multi-profile</Nav> opens every ticked one, each in its own
              tab. The columns can be moved, resized and hidden like the Hosts
              table's (hide them in <Nav>Settings</Nav> &rarr;{" "}
              <Nav>Appearance</Nav>).
            </li>
            <li>
              <Nav>Export</Nav> saves all your profiles to a file, to carry them
              to another <Plat win="PC" mac="Mac" />. <Nav>Import</Nav> shows every profile in a file,
              including its startup command in full, before anything is saved.{" "}
              <b>Read those commands</b>: a startup command runs every time the
              profile opens, so only import a file you trust. A profile whose
              name you already use comes in as a numbered copy.
            </li>
            <li>
              A profile whose shell is not on <Plat win="this PC" mac="this Mac" />{" "}
              (<Plat win="a removed WSL distribution" mac="a shell that is no longer installed, one saved on Windows" />, or a
              custom terminal you do not have) is shown struck
              through and will not launch. Hover it to see which shell it wants.
              Once you add that shell, <Nav>Edit</Nav> on the profile has it
              already picked, and you just save. An SSH profile whose host was
              deleted, or that came from a file whose host is not saved here, is
              shown the same way; pick a host for it in <Nav>Edit</Nav>.
            </li>
            <li>
              Profiles never store passwords or keys. They are kept by{" "}
              <Nav>Settings → Reset everything</Nav> and included in backups. A
              restore brings them back with their startup commands empty, so
              type those again afterwards. An SSH profile folder that breaks
              the folder rule above also comes back empty.
            </li>
          </Bullets>
          <H3>How long a session stays open</H3>
          <Bullets>
            <li>
              <Nav>Settings → Sessions → Keep alive</Nav> stops a firewall or
              router quietly dropping a connection you have left idle. It is on
              by default and applies to connections opened after you change it.
            </li>
            <li>
              <Nav>Settings → Sessions → Session timeout</Nav> closes an SSH
              terminal that has been idle for the time you set. It is{" "}
              <strong className="font-semibold">off</strong> by default. Idle
              means nothing typed, nothing printed and no command running, so a
              long quiet command, an editor, <code>tmux</code> or{" "}
              <code>screen</code> keeps the session open; a job left running in
              the background does not. On a very basic shell (a plain{" "}
              <code>sh</code>, or a device's own menu) Broadside cannot tell
              whether a command is running, so only silence counts.
            </li>
            <li>
              A pane closed by the timeout keeps its output, says the timeout
              closed it, and offers <Nav>Reconnect</Nav>. Local shells and
              serial consoles are never timed out.
            </li>
          </Bullets>
          <H3>Working with tabs</H3>
          <Bullets>
            <li>Drag tabs to reorder them. Reordering never disconnects a session.</li>
            <li>
              A remote tab whose connection is down (still connecting, dropped or
              failed) shows its label in <span className="font-medium text-red-600 dark:text-red-400">red</span>; use{" "}
              <Nav>Reconnect</Nav> to bring it back. Local shell tabs never show
              this.
            </li>
            <li>
              A pane that is opening shows <Nav>Connecting</Nav>. If that takes
              more than a few seconds, a second line says whether the wait is on
              the network or on the host.
            </li>
            <li>
              <Nav><Keys k={SHORTCUTS.nextTab} /></Nav> and <Nav><Keys k={SHORTCUTS.prevTab} /></Nav> switch to the next
              and previous tab, even while you are typing in a terminal. To reach
              the tabs without a mouse, <Nav>Tab</Nav> into the tab strip, move
              along it with <Nav>Left</Nav> and <Nav>Right</Nav>, and press{" "}
              <Nav>Enter</Nav> to choose one.
              <OnMac>
                {" "}
                <Nav>⌥←</Nav> and <Nav>⌥→</Nav> on their own stay with the
                shell, where they move the cursor a word at a time, as they do in
                Terminal.
              </OnMac>
            </li>
            <li>
              Maximize a single terminal to fill the window (also{" "}
              <Nav><Keys k={SHORTCUTS.maximize} /></Nav>). Close one tab with its <Nav>x</Nav>, or all of
              them with <Nav>Close all</Nav> in the <Nav>Sessions</Nav> menu.
            </li>
          </Bullets>
          <H3>Grid view</H3>
          <Bullets>
            <li>
              The <Nav>Tabs</Nav> / <Nav>Grid</Nav> toggle above the tab strip
              switches between one terminal at a time and every terminal tiled
              at once, for the workspace on screen (each workspace keeps its
              own). Tiles follow the order of the tabs and resize with the
              window. When there are too many to read comfortably, they keep a
              readable size and the grid scrolls. Each tile has its own maximize
              and close buttons.
            </li>
            <li>
              <b>In Grid, the tile under the mouse is the active one.</b> It is
              outlined in its host's color, and it gets whatever you type,
              paste, search for or run from the shortcut menu. Passing over a
              tile does not select it; the pointer has to rest there for a
              moment (a click selects it straight away). Choosing a tab, using{" "}
              <Nav><Keys k={SHORTCUTS.prevTab} /></Nav> / <Nav><Keys k={SHORTCUTS.nextTab} /></Nav> or picking from{" "}
              <Nav>Sessions</Nav> selects a tile until you move the mouse onto a
              different one. While another app is in front, the mouse does not
              change the active tile; click a tile to come back to Broadside.
            </li>
            <li>
              <b>Short of room?</b> <Nav><Keys k={SHORTCUTS.gridFullscreen} /></Nav> gives the grid the
              whole screen (see below). <Nav>Grid Titles</Nav> (the eye) hides
              every tile's title bar. The grid button on a tab takes that
              terminal out of the grid without closing it (the button turns
              amber; click it again, or <Nav>Unhide all</Nav> in the{" "}
              <Nav>Sessions</Nav> menu, to bring it back). <Nav><Keys k={SHORTCUTS.maximize} /></Nav> gives
              one terminal the whole window.
            </li>
            <li>
              <Nav>Save as template</Nav>, next to <Nav>Grid Titles</Nav>, turns
              the tiles on screen into a new template on the Templates tab. It
              shows with two or more tiles, and hides while the grid matches a
              template you already saved.
            </li>
            <li>
              <Nav>Fullscreen</Nav> (<Nav><Keys k={SHORTCUTS.gridFullscreen} /></Nav>) gives the grid the
              whole screen. The toolbar, tabs, sidebar and status bar slide away
              behind a small tab in the middle of the top edge; hover or click
              that tab to bring them back, and they hide again once you have used
              one. <Nav><Keys k={SHORTCUTS.focusControls} /></Nav> also brings them down and moves the
              keyboard into them: <Nav>Tab</Nav> moves between controls and{" "}
              <Nav>Esc</Nav> goes back to the terminal. Press{" "}
              <Nav><Keys k={SHORTCUTS.gridFullscreen} /></Nav> again to leave (closing the last terminal
              also leaves). <Nav>Esc</Nav> does not leave fullscreen, so it
              still reaches programs such as <code>vi</code>.
            </li>
            <li>
              With <Nav>Resize tiles together</Nav> ticked in the{" "}
              <Nav>View</Nav> menu (the default), drag the right or bottom edge
              of a tile, or its corner, to resize{" "}
              <strong className="font-semibold">every</strong> tile at once.
              With two tiles, drag the line between them instead.
            </li>
            <li>
              To give tiles different sizes, untick{" "}
              <Nav>Resize tiles together</Nav> (Grid only). Each line between
              two tiles is then a handle in the gap, which lights when the
              pointer is over it. Dragging the line beside a tile moves it in
              that row only: one tile grows and the other shrinks. Ticking or
              unticking it never changes what is on screen, only what the next
              drag does.
            </li>
            <li>
              With it unticked, the grip in a tile&apos;s bottom-right corner
              sizes that tile alone. Drag it up to make the tile shorter than
              its row, or left to make it narrower; the room it leaves shows as
              shaded blank space. Drag it back to the bottom of the row to fill
              the row again.
            </li>
            <li>
              The line under a row (the gap below it, or the bottom edge of
              the last row) sets that row's height. The rows below move down, and when
              the rows no longer fit the window the grid scrolls; no other tile
              gets shorter. Drag a row past the bottom of the grid and the grid
              scrolls with you. To have the rows always fit the window instead,
              so the line between two rows trades row height between them, tick{" "}
              <Nav>Fit rows to the window</Nav> in <Nav>Settings → Grid</Nav>.
            </li>
            <li>
              The mouse wheel over a terminal scrolls that terminal&apos;s
              scrollback. To scroll the grid, use the wheel over the gap between
              tiles, or the grid&apos;s scrollbar.
            </li>
            <li>
              Drag a tile wider until the one to its right would be narrower
              than <Nav>Minimum tile width</Nav> (<Nav>Settings → Grid</Nav>,
              15% by default), and that tile moves down to share the next row.
              The wide tile keeps the width you gave it, with blank space
              beside it; drag its right edge back to bring the other tile up
              again. A tile alone in its row can be made narrower from its
              right edge.
            </li>
            <li>
              All of these sizes belong to the workspace on screen, and each
              tab keeps its own, so a new tab opens at the usual size. A new row
              gets an even share of the window, and never less than the{" "}
              <Nav>Minimum tile height</Nav>. They are kept in a template or a
              snapshot, or forgotten when Broadside closes.{" "}
              <Nav>Reset grid</Nav> puts the workspace back to the starting
              layout in <Nav>Settings → Grid</Nav>.
            </li>
            <li>
              Tick <Nav>Lock grid</Nav> in the <Nav>View</Nav> menu (Grid only,
              off by default) and nothing on the grid can be dragged: no tile
              edge, corner or line between tiles. The sizes stay as they are,
              and <Nav>Resize tiles together</Nav> and <Nav>Reset grid</Nav> are
              greyed until you untick it. While it is on, the status bar shows{" "}
              <Nav>Grid locked</Nav>; click that to unlock. It applies in every
              workspace and is kept after a restart.
            </li>
            <li>
              <Nav>Settings → Grid</Nav> sets the starting layout a grid opens
              with. Leave everything on <Nav>Auto</Nav>, or set{" "}
              <Nav>Columns across</Nav> and the tile <Nav>Item width</Nav> /{" "}
              <Nav>Item height</Nav> in characters; tiles of a set width wrap to
              the next row when the next one does not fit. Dragging in the grid
              changes the workspace on screen, never these.{" "}
              <Nav>Minimum tile height</Nav> (13 lines by default) is the
              smallest row height the grid gives tiles before it scrolls instead
              (a tile you drag can still go down to 4 lines); raise it if many
              terminals become too small to use. One or two terminals always
              fill the space whatever these say, and a column count larger than
              the number of open terminals is reduced to fit. The{" "}
              <SectionLink id="help-sec-templates">Templates</SectionLink>{" "}
              editor uses the same settings.
            </li>
            <li>
              The collapsed <Nav>Advanced</Nav> part of{" "}
              <Nav>Settings → Grid</Nav> sets the number a field starts at when
              you untick its <Nav>Auto</Nav> (3 columns and 80x24 unless you
              change it).
            </li>
            <li>
              <Nav>Short last row</Nav> in <Nav>Settings → Grid</Nav> decides
              what happens when the terminals do not fill the last row:{" "}
              <strong className="font-semibold">Stretch the row</strong> (the
              default) widens the tiles on it,{" "}
              <strong className="font-semibold">
                Tall tile in the last column
              </strong>{" "}
              grows the tile above the gap down into it, and{" "}
              <strong className="font-semibold">Leave the gap</strong> keeps
              every tile the same size. A width or height you have set yourself
              always wins, and the gap stays.
            </li>
          </Bullets>
          <H3>The broadcast rail</H3>
          <Bullets>
            <li>
              The <Nav>Broadcast</Nav> button opens a rail down the left side:
              pick a shell language, tick the sessions you want, type a command
              at the bottom, and it is typed into all of them at once. Pair it
              with <Nav>Grid</Nav> to watch them all answer.
            </li>
            <li>
              It works on one shell language at a time, so a command always
              suits every session it reaches. The safety checks are the same as
              on the <Nav>PTY Broadcast</Nav> tab: a destructive command asks
              before going to SSH hosts, and every local-shell send is
              confirmed.
            </li>
            <li>
              <Nav>Up</Nav> and <Nav>Down</Nav> recall commands sent from any of
              the broadcast pages. <Nav>Clear history</Nav> clears the recall on
              this rail only, and the{" "}
              <SectionLink id="help-sec-logs">Logs</SectionLink> record is left
              as it was.
            </li>
            <li>
              A disconnected session stays in the list in red, but cannot be
              ticked until you reconnect it.
            </li>
          </Bullets>
          <H3>Copy, paste and find</H3>
          <Bullets>
            <li>
              <strong className="font-semibold">Copy</strong> by selecting text
              and right-clicking, or with <Nav><Keys k={SHORTCUTS.copy} /></Nav>. Selecting on
              its own copies nothing.{" "}
              <Plat
                win=""
                mac="A Control-click or a two-finger click counts as a right-click."
                both="On a Mac, a Control-click or a two-finger click counts as a right-click."
              /> Double-click selects a word and
              triple-click a line. In a program that uses the mouse itself (tmux
              or vim with the mouse on), hold{" "}
              <Nav>
                <Plat win="Shift" mac="Option (⌥)" />
              </Nav>{" "}
              while you drag.
            </li>
            <li>
              <strong className="font-semibold">Paste</strong> with a{" "}
              <Nav>right-click</Nav> when nothing is selected, or with{" "}
              <Nav><Keys k={SHORTCUTS.paste} /></Nav>.{" "}
              <Plat
                win={
                  <>
                    Plain <Nav>Ctrl+C</Nav> and <Nav>Ctrl+V</Nav> go to the
                    shell as usual
                  </>
                }
                mac={
                  <>
                    <Nav>Ctrl+C</Nav> and the other Ctrl keys go to the shell as
                    usual
                  </>
                }
              />
              , so Ctrl+C still stops a running command. In Grid, a paste goes to the outlined tile. A
              toast confirms each copy and paste, and says how many lines a
              multi-line paste contained.
            </li>
            <li>
              In a program that uses the mouse itself (tmux, vim, Claude Code), a
              right-click goes to the program instead. Hold{" "}
              <Nav>
                <Plat win="Shift" mac="Option (⌥)" />
              </Nav>{" "}
              and right-click to copy or paste there. To make a right-click always
              copy or paste, turn off{" "}
              <Nav>Settings → Sessions → Right-click</Nav>.
            </li>
            <li>
              Text copied from <Plat win="Windows programs" mac="other apps" />{" "}
              pastes with single line breaks,
              not double-spaced. In bash, zsh and most editors a multi-line
              paste arrives as one block and waits for you to press{" "}
              <Nav>Enter</Nav>; a shell without that support runs each line as it
              arrives.
            </li>
            <li>
              <strong className="font-semibold">Find</strong> with{" "}
              <Nav><Keys k={SHORTCUTS.find} /></Nav>. Matches are highlighted and counted (
              <Nav>3 of 17</Nav>); the arrows, or <Nav>Enter</Nav> and{" "}
              <Nav>Shift+Enter</Nav>, move between them. The toggles beside the
              box are regular expression, match case and whole word.{" "}
              <Nav>Esc</Nav> closes the bar.
            </li>
            <li>
              <strong className="font-semibold">Text too small?</strong> Hold{" "}
              <Nav>
                <Plat win="Ctrl" mac="⌘" />
              </Nav>{" "}
              and turn the mouse wheel over a terminal to zoom
              every terminal in or out. The size is saved in{" "}
              <Nav>Settings</Nav> under <Nav>Appearance</Nav>. If a program you
              use needs <Plat win="Ctrl" mac="⌘" /> and the wheel for itself, tick{" "}
              <Nav>Strict</Nav>{" "}
              beside the terminal font size there to turn the zoom off.
            </li>
            <li>
              <strong className="font-semibold">Scrollback</strong> is 5,000
              lines per pane by default, and older lines are dropped. Change it
              with <Nav>Terminal scrollback</Nav> in <Nav>Settings</Nav> under{" "}
              <Nav>Appearance</Nav>. More lines use more memory (5,000 is about
              12 MB per pane), and lowering it drops lines above the new limit
              straight away.
            </li>
            <li>
              Every key Broadside takes is listed in{" "}
              <SectionLink id="help-sec-shortcuts">
                Keyboard shortcuts
              </SectionLink>
              .
            </li>
          </Bullets>
          <H3>The Sessions and View menus</H3>
          <Bullets>
            <li>
              <Nav>Sessions</Nav>, at the top right, lists every terminal: pick
              one to jump to it. It also holds the bulk actions, each shown only
              when there is something for it to do: <Nav>Reconnect all</Nav> and{" "}
              <Nav>Close failed</Nav> for panes whose connection failed or
              dropped, <Nav>Disconnect all</Nav> to end every session but keep
              the tabs, <Nav>Unhide all</Nav>, <Nav>Close others</Nav> and{" "}
              <Nav>Close all</Nav>.
            </li>
            <li>
              The small unplug button on each row of the <Nav>Sessions</Nav>{" "}
              menu ends that one session but keeps its tab and output, as if you
              had typed <code>exit</code>. The pane then offers{" "}
              <Nav>Reconnect</Nav>.
            </li>
            <li>
              Right-click a tab for the same actions as its icons, plus{" "}
              <Nav>Open another session</Nav> (a new session on the same host or
              shell, placed next to it) and <Nav>Close others</Nav>. When the
              other tabs are of mixed kinds you also get entries such as{" "}
              <Nav>Close other SSH</Nav> or{" "}
              <Nav>
                <Plat win="Close other Command Prompts" mac="Close other serial consoles" />
              </Nav>
              . Tabs hidden by the{" "}
              <Nav>Filter</Nav> are never closed this way.
            </li>
            <li>
              <b>Confirmations.</b> Bulk actions ask first when they would
              affect more than five sessions. Change that number (1 to 11) with{" "}
              <Nav>Ask before acting on more than</Nav> in <Nav>Settings</Nav>{" "}
              under <Nav>Performance</Nav>. <Nav>Close all</Nav> always asks,{" "}
              <Nav>Close others</Nav> asks whenever it would close two or more,
              and a profile with a startup command asks before opening more than
              one copy.
            </li>
            <li>
              Closing one tab whose session is still connected asks first,
              whether from its <Nav>x</Nav>, the grid tile&apos;s <Nav>x</Nav>,{" "}
              <Nav>Close tab</Nav>, or <Nav>Close others</Nav> on a single tab. A
              tab still connecting or already dropped closes at once. Tick{" "}
              <Nav>Don&apos;t ask me again</Nav> in the question to stop it;{" "}
              <Nav>Ask before closing a connected terminal</Nav> in{" "}
              <Nav>Settings</Nav> under <Nav>Performance</Nav> turns it back on.
            </li>
            <li>
              After a reconnect, the old session's output stays in the
              scrollback above a line showing when it ended, and the new session
              starts on a clean screen.
            </li>
            <li>
              The <Nav>View</Nav> menu holds the display options: fullscreen,{" "}
              <Nav>Full tab labels</Nav>, <Nav>Tab bar</Nav>,{" "}
              <Nav>Auto-hide controls</Nav>, <Nav>Filter</Nav>,
              flipping two terminals between side by side and stacked,{" "}
              <Nav>Reset grid</Nav> and <Nav>Reset display</Nav>. An entry that
              cannot be used right now is greyed; hover it and the status bar
              says why. The side by side or stacked choice is kept after a
              restart; with <Nav>Columns across</Nav> set to 1, two terminals
              are always stacked. A workspace opened from a two-session
              template that picks one keeps its own, and flipping it there
              changes that workspace only.
            </li>
            <li>
              <Nav>View</Nav> &gt; <Nav>Filter</Nav> shows or hides whole kinds
              of session (SSH, each local shell, serial consoles). Hidden
              sessions keep running, <Nav><Keys k={SHORTCUTS.prevTab} /></Nav> / <Nav><Keys k={SHORTCUTS.nextTab} /></Nav>{" "}
              skip them, and the <Nav>View</Nav> button is marked while anything
              is hidden. A kind comes back by itself when you open or jump to one
              of its sessions, and every kind is shown again when Broadside
              restarts.
            </li>
            <li>
              <Nav>View</Nav> &gt; <Nav>Tab bar</Nav> (Grid only) hides the tab
              strip to give its row to the tiles. The strip always comes back
              in <Nav>Tabs</Nav> view.
            </li>
          </Bullets>
          <H3>Full-screen prompts, and a stuck one</H3>
          <p>
            Box-drawing prompts, such as the questions an upgrade asks, work as
            normal: arrow keys, <Nav>Tab</Nav> and <Nav>Enter</Nav> all reach
            them.
          </p>
          <p>
            If one ignores your keys and they show up as <code>^[[A</code> or{" "}
            <code>^[</code> instead, the prompt was started by a script rather
            than from your terminal and cannot hear you. Press{" "}
            <Nav>Ctrl+C</Nav>, then run the command yourself, or put{" "}
            <code>DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a</code> in
            front of an <code>apt</code> command so those prompts do not appear
            at all.
          </p>
          <p>
            <Nav>Reset display</Nav>, in the <Nav>View</Nav> menu, clears a
            garbled pane and has it redrawn: a shell redraws its prompt, and a
            full-screen program such as Claude Code or vim repaints itself. The
            scrollback is kept, and a running command is never interrupted. If
            the pane is still wrong, <Nav>Full reset</Nav> on the message that
            appears clears the scrollback as well.
            <OnWindows>
              {" "}
              In a <Nav>Command Prompt</Nav> tab, press <Nav>Enter</Nav>{" "}
              afterwards for a fresh prompt.
            </OnWindows>
          </p>
          <H3>Shortcut commands</H3>
          <Bullets>
            <li>
              The <Nav>Shortcut command</Nav> dropdown runs a saved command in the
              active tab. Each shortcut has a scope:{" "}
              <Nav>
                <Plat win="SSH / WSL (Linux)" mac="SSH / local shells (Unix)" />
              </Nav>
              ,{" "}
              <IfPowershell without="or ">
                <Nav>
                  <Plat win="Command Prompt / PowerShell" mac="PowerShell" />
                </Nav>
                , <Nav>Both</Nav> for commands that work in either (for example
                whoami), or{" "}
              </IfPowershell>
              <Nav>
                <Plat win="Serial console (COM port)" mac="Serial console" />
              </Nav>
              .
            </li>
            <li>
              <OnWindows>
                The dropdown only offers shortcuts that suit the current tab, so
                a Linux command is never offered in a Windows shell. WSL tabs use
                the Linux ones.
              </OnWindows>
              <OnMac>
                The dropdown only offers shortcuts that suit the current tab. A
                Mac's own shells (zsh, bash) speak the same language as an SSH
                host, so they use the SSH ones
                <IfPowershell without=".">
                  ; the PowerShell scope is for PowerShell tabs.
                </IfPowershell>
              </OnMac>
            </li>
            <li>
              A shortcut with a label shows the label in the dropdown, with
              its command beside it in the open list (untick <Nav>Show command</Nav>
              next to the label in Settings to show the label alone). Point at
              the picker or{" "}
              <Nav>Go</Nav> to see the command that will run in the status bar.
            </li>
            <li>
              Serial tabs only get <Nav>Serial console</Nav> shortcuts (
              <Nav>Both</Nav> does not include them), and none come built in,
              since every device is different. Add your own with{" "}
              <Nav>Manage shortcuts…</Nav> in the dropdown, or in{" "}
              <Nav>Settings</Nav> under Shortcut commands.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-broadcast",
    title: "Broadcast",
    keywords:
      "broadcast many hosts one command exec non-interactive output history autoscroll headers timeout guard destructive parallel concurrency rail filter tag label search find select all sort collapse go to terminal icon on every rail row end of the row past the connection dot open new connection tab always opens a new one even if already open not a jump no icon on the block header any more collapsed rail initials icon only on hover appears when pointer on the row hidden until hovered hover a result block lights highlights the host row in the rail two way link collapsed tooltip leads with the label name first then address and tags color dots colour dots",
    body: (
      <>
        <Lead>
          <Nav>Broadcast</Nav> sends one command to many hosts at the same time
          and gathers each host's output in one place. It is the fastest way to
          run the same one-shot command everywhere.
        </Lead>
        <Detail>
          <H3>How it runs</H3>
          <Bullets>
            <li>
              Pick the hosts, type a command, and send. Each host runs it over an{" "}
              <Term term="exec-channel" /> and returns its output, which is
              grouped per host.
            </li>
            <li>
              Because the exec channel is not interactive, <Nav>Broadcast</Nav>{" "}
              is best for commands that finish on their own and print a result.
              For anything that prompts you or needs a live screen, use a{" "}
              <Nav>Terminals</Nav> tab or <Nav>PTY Broadcast</Nav> instead.
            </li>
            <li>
              A per-command time limit stops hosts that take too long. The output
              area keeps your history and follows new output as it arrives, and
              you can hide the per-host headers if you prefer a compact view.
            </li>
            <li>
              Hover a host in the rail for a <Nav>terminal</Nav> icon that opens
              a new terminal to that host. Hover a block of output and the host
              it came from lights up in the rail.
            </li>
          </Bullets>
          <H3>Choosing and filtering hosts</H3>
          <Bullets>
            <li>
              Pick targets in the host rail on the left. It collapses to color
              dots with the arrow button, has a <Nav>Sort</Nav> dropdown and a{" "}
              <Nav>Select all</Nav> box, and its collapse state is remembered. No
              hosts are selected by default; you choose the targets for each
              broadcast.
            </li>
            <li>
              Two filters narrow the rail: a <Nav>Find by label…</Nav> box that
              matches host labels as you type, and a <Nav>Filter tags</Nav>{" "}
              dropdown that works like the tag filter on the{" "}
              <SectionLink id="help-sec-hosts">Library</SectionLink> tab's Hosts table. The two
              combine, and both reset when you restart the app.
            </li>
            <li>
              A host the filter hides is also unticked, and stays unticked when
              you clear the filter, so a hidden host can never be swept into a
              broadcast. <Nav>Select all</Nav> only picks visible hosts. The same
              rail filter is on{" "}
              <SectionLink id="help-sec-ptybroadcast">PTY Broadcast</SectionLink>,{" "}
              <SectionLink id="help-sec-multiterminal">MultiTerminal</SectionLink>{" "}
              and <SectionLink id="help-sec-sftp">SFTP Broadcast</SectionLink>.
            </li>
          </Bullets>
          <H3>Safety</H3>
          <p>
            A destructive-command guard can warn you before sending commands that
            look dangerous, and ask you to confirm first. You configure which
            patterns count as destructive in <Nav>Settings</Nav>.
          </p>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-ptybroadcast",
    title: "PTY Broadcast",
    keywords:
      "pty broadcast type every open terminal interactive live shells mirror keystrokes difference rail filter tag label search select all tabs ssh powershell command prompt cmd wsl local fan out danger banner confirm carriage return serial console com port switches routers several consoles at once fifth tab go to terminal icon on every rail row end of the row past the connection dot jump switch select that exact tab per session not per host works on dropped and exited rows too no icon on the dispatch report rows any more collapsed rail initials icon only on hover appears when pointer on the row hidden until hovered hover a dispatch report row lights highlights that session in the rail reloaded run lights nothing collapsed tooltip leads with the label and the 02 number",
    body: (
      <>
        <Lead>
          <Nav>PTY Broadcast</Nav> types one command into every open interactive
          terminal at once. Unlike plain <Nav>Broadcast</Nav>, it drives the live
          shells you already have running in the <Nav>Terminals</Nav> tab.
        </Lead>
        <Detail>
          <H3>When to use it</H3>
          <Bullets>
            <li>
              Use it when you want the same keystrokes delivered into several live
              sessions, for example to start the same interactive program on many
              hosts or local shells.
            </li>
            <li>
              It types into real shells exactly as if you typed in each tab, so
              there is no completion signal and no time limit. Use{" "}
              <Nav>Broadcast</Nav> for one-shot commands that return a result,
              and <Nav>PTY Broadcast</Nav> for interactive ones.
            </li>
          </Bullets>
          <H3>One tab per shell language</H3>
          <Bullets>
            <li>
              The page is split into fixed tabs: <Nav>SSH</Nav>,{" "}
              <Plat
                win={
                  <>
                    <Nav>PowerShell</Nav>, <Nav>Command Prompt</Nav>,{" "}
                    <Nav>WSL</Nav>
                  </>
                }
                mac={
                  <>
                    <IfPowershell>
                      <Nav>PowerShell</Nav>,{" "}
                    </IfPowershell>
                    <Nav>Local shells</Nav>
                  </>
                }
              />{" "}
              and <Nav>Serial consoles</Nav>. Each open terminal shows up under
              its own tab, so a single command is always valid for the shells it
              reaches. A small count on each tab shows how many of that kind are
              open.
            </li>
            <li>
              Take most care on <Nav>Serial consoles</Nav>: a line typed there
              goes into several pieces of network hardware at once, with no
              undo. Every send outside the <Nav>SSH</Nav> tab asks first.
            </li>
            <li>
              The <Nav>SSH</Nav> tab has the same <Nav>Find by label…</Nav> box
              and <Nav>Filter tags</Nav> dropdown as{" "}
              <SectionLink id="help-sec-broadcast">Broadcast</SectionLink>, and
              keeps a history of past runs.
            </li>
            <li>
              A session that has disconnected, or a local shell that has exited,
              stays in the rail with a red dot but cannot be ticked.
            </li>
            <li>
              Hover a row in the rail for a <Nav>terminal</Nav> icon that takes
              you to that exact tab on <Nav>Terminals</Nav>. Hover a row of the
              run report and its session lights up in the rail.
            </li>
            <li>
              <Nav>Up</Nav> and <Nav>Down</Nav> recall commands sent from any of
              the broadcast pages. <Nav>Clear command history</Nav> clears the
              recall on this page only; the{" "}
              <SectionLink id="help-sec-logs">Logs</SectionLink> record is left
              as it was.
            </li>
          </Bullets>
          <H3>
            <Plat
              win="Local shells (PowerShell, Command Prompt, WSL)"
              mac={
                <IfPowershell without="Local shells (zsh, bash)">
                  Local shells (PowerShell, zsh, bash)
                </IfPowershell>
              }
              both="Local shells (PowerShell, Command Prompt, WSL; zsh and bash on a Mac)"
            />
          </H3>
          <Bullets>
            <li>
              <IfPowershell without="The Local shells tab fans">
                The <Plat win="three" mac="two" /> local tabs fan
              </IfPowershell>{" "}
              a command out to the shells running on{" "}
              <em>this machine</em>. A persistent yellow banner marks the danger:
              the command runs in every checked shell immediately, with no undo.
            </li>
            <li>
              Every local send asks you to confirm first, listing the exact
              command and the shells it will run in. Cancelling sends nothing.
            </li>
            <li>
              The report for local runs is cleared when you close Broadside.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-multiterminal",
    title: "MultiTerminal",
    keywords:
      "multiterminal aggregate combined output color colour tint per host block log delete two open compare rail select clear results command history close all headers collapse copy jump mirror show manual activity typed layers icon indicator marker recorded composer filter tag label search find selectable connected go to terminal icon moved off the block header onto the rail row end of row past the connection dot per session not per host second session 02 which tab does it open icon only on hover appears when pointer on the row hidden until hovered hover a block lights highlights the session that produced it in the rail which of the two web-01 rows was that reloaded block lights nothing collapsed tooltip leads with the label and the 02 number",
    body: (
      <>
        <Lead>
          <Nav>MultiTerminal</Nav> runs a command across the terminals you choose
          and shows every host's output together, each tinted with that host's
          color so you can compare results at a glance.
        </Lead>
        <Detail>
          <H3>How it works</H3>
          <Bullets>
            <li>
              Pick which open sessions to target in the host rail on the left, type
              a command in the composer, and send. The rail collapses to color
              dots with the arrow button.
            </li>
            <li>
              The rail carries the same <Nav>Find by label…</Nav> box and{" "}
              <Nav>Filter tags</Nav> dropdown as{" "}
              <SectionLink id="help-sec-broadcast">Broadcast</SectionLink>. Only{" "}
              connected, unfiltered sessions are selectable, and hiding a session
              with the filter unchecks it.
            </li>
            <li>
              Each command produces a block in the log, labeled with the command
              that ran. You can delete an individual block to keep the view tidy.
            </li>
            <li>
              Two sessions on the same host are listed separately and numbered
              the way their tabs are (<code>web-01</code>,{" "}
              <code>web-01 02</code>). A note above the composer tells you when
              two of the sessions you have ticked are on the same machine.
            </li>
            <li>
              Turn on <Nav>Show Manual Activity</Nav> to also capture commands you
              type by hand in a <Nav>Terminals</Nav> tab, for the hosts ticked in
              the rail. While it is on, those tabs show a small{" "}
              <Nav>layers</Nav> icon so you know they are being recorded.
            </li>
          </Bullets>
          <H3>Block headers</H3>
          <Bullets>
            <li>
              With <Nav>Headers</Nav> on, each block has a header you can click to
              collapse or expand its output. Hover the header for a{" "}
              <Nav>copy</Nav> icon, which copies that block's output.
            </li>
            <li>
              With <Nav>Headers</Nav> off, blocks show output only, with no header
              to collapse or copy from.
            </li>
            <li>
              Hover a block and the session that produced it lights up in the
              rail. Hover that row for a <Nav>terminal</Nav> icon that takes you
              to its tab.
            </li>
          </Bullets>
          <H3>Rail actions</H3>
          <Bullets>
            <li>
              <Nav>Clear results</Nav> empties the block log (and the saved
              history). <Nav>Clear command history</Nav> clears the Up/Down
              recall on this page only. <Nav>Close all terminals</Nav> closes
              every open terminal after a confirmation.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: HELP_SKILLS,
    title: "Skills",
    keywords:
      "skill skills sequence step steps run expect send wait pattern regex branch ok fail match no match stop next start at renumber interactive timeout pause flow map diagram overview orphan loop transfer handoff to terminal root inputs parameters placeholder import export json reorder move up down builder editor pencil go to a step on timeout goto recovery retry jump timeout branch clone copy duplicate variant collapse expand fold steps step log narration progress which step of how many repeat cap runaway loop limit stop after runs times post to skill log log step note warning error message cancelled itself reason why self documenting rerun run again repeat run active step highlight tint selected scroll to new step infinite loop unlimited no cap forever never ends dangerous run until stopped jump go to step button follow branch scroll to target orange tint skill file version newer broadside cannot import older app unknown variant malformed take over takeover give me the keyboard type into a running host let me drive interrupt a skill mid run step in manually cannot type nothing happens when i type keyboard locked pause it now after this step waiting printf bsdone marker junk after my command what is that ugly line completion marker hidden quiet shell integration echo off stty clean pane blink flicker flash stty -echo appears briefly narrow pane long prompt leftover fragment status dot colour legend key what do the colours mean green dark green amber red grey online offline reachable port check probe is this host up before i run sort online first collapse the rail hide the sidebar more room expand button pin a skill dropdown pinned card frozen top of the list favourite most used skill green tint highlight moved to another skill which one am i working on dropdown will not open first click does nothing two clicks to open the pinned list missing from the list disappeared from the list where did my skill go cannot move the pinned skill arrows greyed double click to pin double clicking a skill quicker way to pin pinning shows the flow flow does not follow the dropdown outline left behind highlight on the wrong skill ring stuck on a row nothing selected but still highlighted save and close save cancel discard unsaved changes stay in the editor keep editing first save creates it",
    body: (
      <>
        <Lead>
          A <Nav>skill</Nav> is a saved sequence of steps that Broadside runs
          against every host you check, in a real interactive shell it opens for
          each one. Because it is a real shell rather than a one-shot command, a
          skill can become root and stay root, answer questions a program asks,
          and drive things that repaint the screen, while you watch each host's
          terminal live.
        </Lead>
        <Detail>
          <H3>The five kinds of step</H3>
          <Bullets>
            <li>
              <Nav>run</Nav> sends a command and waits for it to finish, then
              branches on whether it succeeded.
            </li>
            <li>
              <Nav>wait for</Nav> watches the output for a pattern, optionally
              sending a reply the moment it appears. This is how you answer a
              prompt: wait for <code>Password:</code>, send the password.
            </li>
            <li>
              <Nav>send</Nav> types something with no waiting, for a keystroke a
              program is already sitting there expecting.
            </li>
            <li>
              <Nav>hold</Nav> pauses for a fixed number of seconds, sending
              nothing, so a status screen has time to settle.
            </li>
            <li>
              <Nav>post to the skill log</Nav> writes a line into that host's run
              log and carries on. It does nothing on the host.
            </li>
          </Bullets>
          <H3>A skill that explains itself</H3>
          <p>
            <Nav>Post to the skill log</Nav> lets a skill record which way it
            went, for example <em>already on the current kernel, nothing to
            do</em>. Pick a <Nav>Log type</Nav> (<Nav>Note</Nav>,{" "}
            <Nav>Warning</Nav> or <Nav>Error</Nav>), write the message (inputs
            work here), and say where to go next.
          </p>
          <p>
            An <Nav>Error</Nav> whose <Nav>Then</Nav> is <Nav>stop</Nav> ends
            that host as a <span className="font-medium">failure</span> with your
            message, which is how a skill turns a host away in its own words. An{" "}
            <Nav>Error</Nav> that goes anywhere else is only logged, and the
            skill carries on.
          </p>
          <H3>Patterns</H3>
          <p>
            A <Nav>wait for</Nav> pattern is a regular expression tested against
            the output with the color codes stripped out. Its anchors are line
            anchors, so <code>^Ready$</code> means a line that says Ready, not the
            whole screen.
          </p>
          <H3>Interactive steps</H3>
          <p>
            Normally a <Nav>run</Nav> step knows the command finished because the
            shell comes back to a prompt. Some commands never do:{" "}
            <code>sudo -i</code> opens a nested shell, and an installer stops on a
            question. Tick <Nav>Interactive</Nav> on those, and the step moves on
            once the output goes quiet instead. You then drive the rest with{" "}
            <Nav>wait for</Nav> and <Nav>send</Nav>.
          </p>
          <H3>Branching</H3>
          <Bullets>
            <li>
              Every step says where to go next. <Nav>next</Nav> means the
              following step in the list, so a straight-through skill needs no
              wiring at all. <Nav>stop</Nav> finishes that host successfully.
            </li>
            <li>
              A <Nav>run</Nav> step branches on the command's exit code by
              default: one target if it worked, another if it did not.
            </li>
            <li>
              Tick <Nav>branch on the output</Nav> instead to decide on what the
              command printed. Give it a pattern and two targets, and the output
              test outranks the exit code entirely. Useful for a command that
              reports what it found without failing, such as{" "}
              <code>systemctl is-active</code>.
            </li>
          </Bullets>
          <H3>Timeouts</H3>
          <p>
            Each waiting step has a time budget. When it runs out the default is
            to <Nav>pause and wait for you</Nav>: that host goes yellow and you
            choose to wait again, treat the step as done and carry on, or stop the
            host. Nothing is ever quietly reported as finished because a timeout
            expired.
          </p>
          <p>
            You can instead choose to fail (which ends the host for a{" "}
            <Nav>Wait for output</Nav> step, or takes the{" "}
            <Nav>if it fails</Nav> branch for a <Nav>Run a command</Nav> step),
            or <Nav>go to a step</Nav> of your choosing, such as a retry or a
            recovery path.
          </p>
          <H3>Inputs</H3>
          <p>
            Declare inputs to avoid hard-coding values into commands. Write{" "}
            <code>{"{{service}}"}</code> in a step and Broadside asks you for{" "}
            <Nav>service</Nav> just before the run. Go templates such as{" "}
            <code>{"docker ps --format '{{.Names}}'"}</code> pass through
            untouched, so they are safe to use. In a command, a value is
            always passed as plain text, whether or not you put quotes around
            the input. A value can&apos;t contain a line break, a tab or another
            control character.
          </p>
          <p>
            A value made of letters, digits, spaces and{" "}
            <code>{"_ . , : / @ + = - % ~"}</code> can go anywhere in a
            command. A value with any other character (a quote,{" "}
            <code>$</code>, <code>;</code> and so on) is refused when the
            command uses <code>$( )</code>, backticks, <code>{"${ }"}</code>,
            arithmetic such as <code>$(( ))</code>, <code>[[ ]]</code>, a
            here-document or a <code>#</code> comment, and the message says
            which. Rewrite the step without that, or use a plainer value. A
            command that runs its argument as code (<code>eval</code>,{" "}
            <code>sh -c</code>, <code>ssh host</code>) gets the value as code.
          </p>
          <H3>The flow map</H3>
          <Bullets>
            <li>
              Clicking a skill's name opens its <Nav>overview</Nav>: what it does,
              the inputs it asks for, and a diagram of how its steps connect.
              Clicking the pencil skips straight to the editor instead.
            </li>
            <li>
              Click any step in the diagram to see its settings. The zoom controls
              sit at the top right; clicking the percentage returns to 100%.
            </li>
            <li>
              Amber warnings above the diagram point out a step nothing leads
              to, which will never run, and a loop with no way out, which will
              hit the repeat limit and fail the host. Loops are drawn as dashed
              amber arrows running back up the left. Warnings never stop you
              saving.
            </li>
          </Bullets>
          <H3>Runaway loops</H3>
          <p>
            A step that loops back is a fine way to wait until something is
            ready, so Broadside limits loops rather than forbidding them.{" "}
            <Nav>Stop a host after a step runs N times</Nav> in the editor sets
            how many times any one step may run on a host (100 by default, which
            is also the maximum).
          </p>
          <p>
            <Nav>Let steps repeat without limit</Nav> removes the limit, and it
            is{" "}
            <span className="font-semibold">
              dangerous: use it only if you truly know what you are doing
            </span>
            . A skill that loops then runs until you stop it with{" "}
            <Nav>Stop host</Nav> or <Nav>Emergency stop</Nav>, repeating
            whatever it does (writing files, installing things) on every pass.
            It is off by default, and the flow map and the run confirmation both
            warn you when it is on.
          </p>
          <H3>Running one</H3>
          <Bullets>
            <li>
              Check hosts in the rail, then press play on the skill. Steps that
              match a <SectionLink id="help-sec-broadcast">guard rule</SectionLink>{" "}
              need the same typed confirmation a dangerous broadcast does.
            </li>
            <li>
              Each host gets its own live terminal pane. A host that pauses shows
              its options there. <Nav>Stop host</Nav> ends one host and leaves the
              rest running; the <Nav>Emergency stop</Nav> button at the foot of the
              rail ends all of them at once, which can leave a host mid-upgrade.
            </li>
            <li>
              <b>Taking a host over.</b> While a skill is running, typing into
              its pane does nothing. Press <Nav>Take over</Nav> in the pane's
              header: the skill finishes the step it is on (the button reads{" "}
              <Nav>After this step…</Nav> meanwhile) and then hands you the
              shell. The other hosts carry on.
            </li>
            <li>
              When you are done, <Nav>Resume</Nav> hands the host back to the
              skill at the next step, or <Nav>Stop host</Nav> ends it. Anything
              you left half-typed is cleared first.
            </li>
            <li>
              A host that pauses <em>on its own</em>, because a step timed out,
              offers the same choices plus <Nav>Skip step</Nav>, which treats
              that step as done and carries on.
            </li>
            <li>
              Each pane's header names the current step, with its countdown.{" "}
              <Nav>Log</Nav> in the header shows what the skill decided for that
              host: each step, what matched, what was sent, what timed out and
              which branch it took.
            </li>
            <li>
              <Nav>Rerun</Nav>, beside <Nav>Close run</Nav>, closes the finished
              run and takes you back to the confirmation to start it again.
            </li>
          </Bullets>
          <H3>Keeping the shell afterwards</H3>
          <p>
            A skill normally closes each shell when it is done. Turn on{" "}
            <Nav>Allow transfer</Nav> and the shell stays open instead, so you can
            press <Nav>To terminal</Nav> and carry on by hand in a{" "}
            <Nav>Terminals</Nav> tab, with the run's scrollback intact. Broadside
            checks whether that shell is root and warns you before you leave a
            privileged one open. Closing the run closes any it still holds.
          </p>
          <H3>Building one</H3>
          <Bullets>
            <li>
              Steps in the editor fold down to one line each; click a step to
              open it, or use <Nav>Expand all</Nav>. The step you last clicked
              is tinted, so you can follow it as you move it with the arrows.
            </li>
            <li>
              <Nav>Renumber</Nav> renames the ids to s1, s2, s3 in their current
              order and rewrites every branch to match, so the flow is unchanged.
              Use it to tidy up after reordering.
            </li>
            <li>
              Amber notes below the steps are advice, not errors: they never stop
              you saving or running. Only the red list does that.
            </li>
            <li>
              <Nav>Save</Nav> saves and keeps you in the editor;{" "}
              <Nav>Save and close</Nav> does both. <Nav>Cancel</Nav> leaves
              without saving, and asks first if there are unsaved changes.
            </li>
          </Bullets>
          <H3>The rail</H3>
          <Bullets>
            <li>
              Each host has a status dot, with a key to the colors under the
              list. <strong className="font-semibold">Green</strong>: a terminal
              is open to it. <strong className="font-semibold">Dark green</strong>
              : its SSH port answered the last check.{" "}
              <strong className="font-semibold">Amber</strong>: it did not.{" "}
              <strong className="font-semibold">Red</strong>: not being checked
              (no terminal open, and checking is turned off for it on the Hosts
              page). <strong className="font-semibold">Grey</strong>: no answer
              yet. Hosts are checked every 15 seconds while this page is open.
            </li>
            <li>
              <Nav>Sort: Online first</Nav> puts the hosts you can use right now
              at the top: those with a terminal open first, then those that
              answered.
            </li>
            <li>
              The panel icon at the top of the rail collapses it, to give the
              editor more room.
            </li>
          </Bullets>
          <H3>Organising them</H3>
          <Bullets>
            <li>
              The arrows on each skill in the rail move it up and down the list.
              The order is yours and it is remembered.
            </li>
            <li>
              The card above the list pins one skill to the top of the rail, so
              the one you use most is always in reach. Choose it from the
              dropdown in the card's title, or double-click a skill in the list.
              Pinning a skill opens its flow map, and the branching icon on the
              card brings the map back later. A pinned skill is not repeated in
              the list below.
            </li>
            <li>
              A faint green tint marks the skill shown on the right.
            </li>
            <li>
              <Nav>Clone</Nav> starts a new skill from a copy of an existing one,
              named <Nav>(clone)</Nav>, which is the way to build a variant of
              something that works. It opens in the editor unsaved, so nothing is
              written until you press <Nav>Create skill</Nav>, and the original is
              untouched whatever you do next.
            </li>
            <li>
              <Nav>Export</Nav> writes a skill to a <code>.json</code> file, and{" "}
              <Nav>Import</Nav> reads one back, showing you its steps before
              anything is saved. Files carry the definition only, never
              credentials.
            </li>
            <li>
              A skill that uses newer features cannot be imported into an older
              version of Broadside; the message says it was{" "}
              <em>made by a newer Broadside</em>. Update the copy you are
              importing into.
            </li>
          </Bullets>
          <H3>What a skill needs from the host</H3>
          <p>
            Skills need a <Nav>bash</Nav>, <Nav>zsh</Nav> or <Nav>sh</Nav> login
            shell. A host with any other shell carries an amber chip on the{" "}
            <SectionLink id="help-sec-hosts">Library</SectionLink> tab and in the
            list here. It can still be ticked, but it reports a failure when the
            run starts, and the skill carries on with the other hosts.
          </p>
          <H3>What you see in the pane</H3>
          <p>
            The pane shows your commands as you wrote them and what the host
            printed. On some hosts you may also see a <code>printf</code> added
            to each command and a line like <code>__bsdone_0__</code> under it.
            That is harmless: it is how Broadside tells when a command has
            finished on a shell it cannot follow otherwise (one that is not bash
            or zsh, a host with shell integration set to <Nav>never</Nav>, or a
            nested shell).
          </p>
          <H3>What a run leaves behind</H3>
          <p>
            Out of the box, in <Nav>Logs</Nav> &rarr; <Nav>Skills</Nav>: one
            entry per host per run, with the exit codes and the timings, and as
            much of the step-by-step as you ask for. Your host's own shell
            history is left alone, because Broadside asks each shell it opens to
            stop recording for the duration.
          </p>
          <p>
            If you would rather the commands stayed in the host's history, where
            an <Nav>Up</Nav> arrow finds them, that is{" "}
            <Nav>Settings</Nav> &rarr; <Nav>Skills</Nav> &rarr;{" "}
            <Nav>Where to log</Nav>. You can have either or both.
          </p>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-sftp",
    title: "SFTP",
    keywords:
      "sftp file transfer browse upload download put get commander dual two pane local remote folder directory navigate drag drop delete recycle bin make folder clash mode overwrite all newer only skip existing download refused name refusing unsafe remote entry name path traversal windows cannot hold reserved device name con nul com1 trailing dot space rename on the server broadcast multi-host per-host progress bar create path confirm host key tofu concurrency queue tab remember multi-select ctrl shift click range select many files group wildcard glob star pattern match asterisk parallel several at once simultaneous four cancel one cancel all stacked bars stack how many waiting queued slow download speed up faster distant host latency round trip partial file part written stopped mid transfer deleted removed cleaned up half file truncated corrupt incomplete leftover status bar still going other tab in progress spinner scanning scan cancel scan large transfer dialog 100 files 100 mb asks before summary one message toast covering cancel button empty folder left behind kept finished files rename f2 pencil double click open enter backspace up arrow keys single click select skipped single file still uploaded overwrote anyway skip existing ignored slow even though it exists already there not newer open terminal from sftp go to terminal ssh into this host shell button type to jump type ahead first letter find select all files ctrl a cmd a command a whole window highlighted file by name quick search keyboard" +
      onMac("trash finder cmd click volumes mac"),
    body: (
      <>
        <Lead>
          <Nav>SFTP</Nav> browses and moves files over the same secure{" "}
          <Term term="SSH" /> connection as the rest of the app (see{" "}
          <Term term="sftp" />). It has two tabs: <Nav>Commander</Nav>, a two-pane
          file manager for a single host, and <Nav>Broadcast</Nav>, which sends or
          pulls one path across many hosts at once.
        </Lead>
        <Detail>
          <H3>Commander (one host)</H3>
          <Bullets>
            <li>
              A two-pane view: your <Plat win="PC" mac="Mac" /> on the left, the
              remote host on the right.
              Click an item to select it; double-click a folder, or press{" "}
              <Nav>Enter</Nav>, to open it. <Nav>Backspace</Nav> goes up a folder
              and the arrow keys move the selection.
            </li>
            <li>
              Type the start of a name to jump to it: <Nav>h</Nav> selects the
              first item starting with h, and <Nav>he</Nav> typed quickly the first
              starting with he. If nothing starts with it, the first name that
              contains it is picked. Pressing the same letter again moves to the
              next match. <Nav><Keys k="mod+a" /></Nav> selects everything in the
              pane.
            </li>
            <li>
              Transfer by dragging an item from one side to the other. Folders copy
              recursively, with a progress bar and a running byte count.
            </li>
            <li>
              Select several items as in{" "}
              <Plat win="Windows Explorer" mac="the Finder" /> (
              <Nav>
                <Plat win="Ctrl+click" mac="⌘-click" />
              </Nav>{" "}
              for individual files, <Nav>Shift+click</Nav> for a range), then drag
              any of them to transfer the whole selection.
            </li>
            <li>
              Up to four transfer at a time and the rest wait. Each running
              transfer, and each folder still being scanned, gets a row in the bar
              along the bottom with its own <Nav>Cancel</Nav>;{" "}
              <Nav>Cancel all</Nav> also clears whatever is waiting.
            </li>
            <li>
              A folder over 100 files or 100 MB asks before it starts. Dragging
              several large folders asks about each one in turn.
            </li>
            <li>
              When everything in one drag has finished, a single message sums it
              up. Anything that failed or was cancelled gets its own message.
            </li>
            <li>
              Cancelling keeps the files that had already finished and deletes the
              one that was part-way through, along with any folder it left empty. A
              failed transfer does the same. A file that was being overwritten is
              not restored: cancelling leaves neither the old copy nor the new one.
              To keep files that are already there, set{" "}
              <Nav>When a file already exists</Nav> to <Nav>Skip existing</Nav>{" "}
              before you drag.
            </li>
            <li>
              Several at once helps most on a distant host; on your own network it
              is barely faster.
            </li>
            <li>
              You can make a new folder on either side, and rename or delete
              items. Local deletes go to the{" "}
              <Plat
                win={
                  <>
                    Windows <Nav>Recycle Bin</Nav>
                  </>
                }
                mac={<Nav>Trash</Nav>}
              />{" "}
              so they are recoverable. A remote folder must be empty before it can be
              deleted.
            </li>
            <li>
              Rename with the pencil on a row, or select it and press{" "}
              <Nav>F2</Nav>. A rename never replaces an item that already has the
              new name. On the host side, rename and delete are unavailable while
              a transfer is running.
              <OnMac>
                {" "}
                F2 may need <Nav>fn</Nav> held down, as the top row of a Mac
                keyboard is media keys first.
              </OnMac>
            </li>
            <li>
              The terminal button beside <Nav>Disconnect</Nav> opens a new
              terminal to the connected host and takes you to the Terminals tab.
              The SFTP session stays open.
            </li>
          </Bullets>
          <H3>Broadcast (many hosts)</H3>
          <Bullets>
            <li>
              The <Nav>PUT / GET</Nav> toggle sets the direction: <Nav>PUT</Nav>{" "}
              sends one local file or folder to every selected host;{" "}
              <Nav>GET</Nav> pulls one remote path from every host into its own
              subfolder on your <Plat win="PC" mac="Mac" /> (one folder per host label, so files from
              different hosts never collide). Each host gets its own progress
              bar, and a few hosts transfer at a time while the rest wait their
              turn.
            </li>
            <li>
              On <Nav>GET</Nav>, the remote path may end in a wildcard (
              <Nav>*</Nav> or <Nav>?</Nav>) to pull several files at once, for
              example <Nav>/home/user/*.log</Nav> fetches every matching file from
              each host. Only the last part of the path is matched; the folders
              leading up to it are taken literally.
            </li>
            <li>
              Because a broadcast write can overwrite data on many machines at
              once, it is gated: an amber banner explains the risk and you must
              type <Nav>CONFIRM</Nav> before <em>every</em> run. By default no
              hosts are selected, and the rail has the same tag + label filter as{" "}
              <SectionLink id="help-sec-broadcast">Broadcast</SectionLink>.
            </li>
            <li>
              Point at a host in the rail and a terminal button appears at the
              end of its row: it opens a new terminal to that host and takes you
              to the Terminals tab.
            </li>
            <li>
              <Nav>Create path if it doesn't exist</Nav> (PUT only) makes the
              destination directory on each host when it is missing; it is a
              session-only toggle that resets on restart.
            </li>
            <li>
              Hosts you have not connected to before are gathered into one{" "}
              <Nav>trust</Nav> dialog after the run (see <Term term="TOFU" />),
              and trusting them retries those hosts. A host whose key has{" "}
              <em>changed</em> is refused.
            </li>
          </Bullets>
          <H3>When a file already exists</H3>
          <p>
            The selector on the tab row applies to <em>both</em> tabs:{" "}
            <Nav>Overwrite all</Nav> always replaces, <Nav>Newer only</Nav>{" "}
            replaces only when the source is newer, and <Nav>Skip existing</Nav>{" "}
            leaves same-named files untouched. It applies to every transfer, a
            single file as well as each file in a folder, and is remembered
            across restarts. A file it leaves alone is not sent at all, and the
            summary message says it was skipped.
          </p>
          <H3>A download refused for a file's name</H3>
          <p>
            A remote name that would land outside the folder you picked, such as
            one containing <Nav>..</Nav>, <Nav>/</Nav>, <Nav>\</Nav> or{" "}
            <Nav>:</Nav>, stops the download with a message naming it.
            {!IS_MAC && (
              <>
                {" "}So does a name Windows cannot keep as a file: one ending in a
                dot or a space, a device name such as <Nav>CON</Nav>,{" "}
                <Nav>NUL</Nav> or <Nav>COM1</Nav> (with or without an extension),
                or one holding <Nav>{"< > \" | ? *"}</Nav>.
              </>
            )}{" "}
            Rename the file on the server, then download it again.
          </p>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-logs",
    title: "Logs",
    keywords:
      "logs saved sessions audit log command history search export json pretty print viewer skills skill log skill runs what did the skill do exit codes step log run panel toast history toasts history notification popup message disappeared too fast vanished what did that message say read it again missed the toast corner message restore warning after reload",
    body: (
      <>
        <Lead>
          The <Nav>Logs</Nav> tab is your record of what happened: saved terminal
          sessions, an audit log of security-relevant actions, your past
          commands, what your skill runs did, every toast the app has shown, and
          the errors.
        </Lead>
        <Detail>
          <H3>What you can find</H3>
          <Bullets>
            <li>
              Saved sessions let you reopen and read the captured output of an
              earlier terminal session.
            </li>
            <li>
              The audit log records important actions over time. You can switch it
              between compact and pretty-printed views, and turn audit logging on
              or off in <Nav>Settings</Nav>.
            </li>
            <li>Command history lists commands you have run, and every view has a search box.</li>
            <li>
              <Nav>Skills</Nav> holds one entry per host per skill run: what ran,
              how it ended, and how long it took. How much detail each entry
              carries, whether entries are written at all, and whether they are
              shown as readable text or raw JSON are set in <Nav>Settings</Nav>{" "}
              &rarr; <Nav>Skills</Nav>. <Nav>Export</Nav> always writes JSON.
            </li>
            <li>
              <Nav>Toasts History</Nav> lists the last 500 toasts (the messages
              that pop up in the bottom corner), newest first, with the time and
              whether each was a success, a warning or an error. It is not
              affected by a restore and is not part of a backup.{" "}
              <Nav>Clear history</Nav> empties it and <Nav>Export</Nav> saves it
              to a file.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-settings",
    title: "Settings",
    keywords:
      "settings performance network probe ssh profile folder emptied after restore template no longer connects at startup after restore only opens its tabs destructive guard shortcut commands appearance theme light contrast cream dark mode columns column order drag reorder reset defaults chips drag a chip reorder from settings sessions session timeout idle keep alive keepalive backup restore csv hosts audit security admin lock reset jump search danger zone delete wipe all hosts credentials terminal font family dropdown list monospace fixed width installed fonts my font is missing cannot find my font nerd font cascadia consolas jetbrains fira code hack typeface change the font picker preview restart to see a new font applies instantly no save needed save font sizes button which settings need saving why is there a save button font applies as you pick it skills skill log where to log logging type output style remote history bash_history up arrow recall keep my history clean summary itemized run panel debug restore only a backup you made yourself trusted host keys not restored custom local shells not restored profile struck through after a restore profile lost its custom shell profile points at nothing which custom shell did it use name of the wanted shell remembered re-add the shell then edit has it chosen already backup from someone else untrusted backup file restore removed my saved passwords host changed in the backup restore locked admin passcode startup start page open on which tab first tab home greyed template holds startup panel table of contents left side section list highlight follows scroll jump to hidden narrow window profile table columns profiles columns hide shell folder startup command column restore warning disappeared too fast restore closed my terminals tabs gone after restore reset closed my sessions right-click right click mouse programs tmux claude code paste twice gpu webgl draw terminals with the gpu graphics renderer slow scrolling" +
      onMac("keychain cmd command key menlo sf mono zsh fish"),
    body: (
      <>
        <Lead>
          <Nav>Settings</Nav> is where you tune how Broadside behaves. The list
          on the left jumps to each section, and the search box above it
          narrows the page to what you type.
        </Lead>
        <Detail>
          <H3>What you can change</H3>
          <Bullets>
            <li>
              <Nav>Startup</Nav>: which tab Broadside opens on (<Nav>Library</Nav>{" "}
              by default). It is greyed while a template is set to open at
              startup, because that always opens on <Nav>Terminals</Nav>.
            </li>
            <li>
              <Nav>Performance</Nav>: how many hosts the app talks to at once,
              and <Nav>Draw terminals with the GPU (WebGL)</Nav>, on by default.
            </li>
            <li>
              <Nav>Network probe</Nav>: how the app checks whether hosts are
              reachable for the <Nav>Status</Nav> column.
            </li>
            <li>
              <Nav>Destructive command guard</Nav>: the patterns that trigger a
              confirmation before a risky command is sent.
            </li>
            <li>
              <Nav>Shortcut commands</Nav>: reusable commands for the dropdown on
              the Terminals and Broadcast pages, each for{" "}
              <IfPowershell without="Unix shells">
                <Plat win="Linux, Windows" mac="Unix shells, PowerShell" />, both,
              </IfPowershell>{" "}
              or serial consoles. See{" "}
              <SectionLink id="help-sec-terminals">Terminals</SectionLink>.
            </li>
            <li>
              <Nav>Sessions</Nav>: the idle session timeout (off by default),
              keep alive (on by default), when a snapshot waits for Connect (past two workspaces), and whether a right-click goes to a
              program that uses the mouse (on by default). See{" "}
              <SectionLink id="help-sec-terminals">Terminals</SectionLink>.
            </li>
            <li>
              <Nav>Appearance</Nav>: the theme, the terminal font and
              its size, the size of the app's text, which columns the{" "}
              <Nav>Hosts</Nav> and <Nav>Profiles</Nav> tables show and in what
              order, and which local shells appear in the{" "}
              <Nav>plus button</Nav> menu. Changes apply as you make them,
              except the two font sizes, which need <Nav>Save font sizes</Nav>.
              <br />
              <b>A font missing from the list?</b> <Nav>Terminal font</Nav>{" "}
              only lists installed fixed-width fonts, because a terminal needs
              every character to be the same width. Look for a version with{" "}
              <i>Mono</i> in its name. A font installed while Broadside is
              running appears after a restart.
            </li>
            <li>
              <Nav>Skills</Nav>: what a skill run records, and where.
              <br />
              <b>Where to log</b>: <Nav>Skill log only</Nav> (recommended)
              records runs in <Nav>Logs</Nav> &rarr; <Nav>Skills</Nav> and keeps
              the commands out of each host's shell history.{" "}
              <Nav>Remote history only</Nav> leaves them in the host's history,
              where <Nav>Up</Nav> finds them, and records nothing here.{" "}
              <Nav>Both</Nav> does both.
              <br />
              <b>Logging type</b>: <Nav>Skill summary</Nav> (one entry per host
              per run), <Nav>Itemized</Nav> (adds a line per step with its exit
              code), <Nav>Run panel log</Nav> (the full step log as the run
              panel showed it) or <Nav>Debug</Nav> (adds exactly what was sent
              and what the host replied).
              <br />
              <b>Output style</b> only changes how entries are displayed, and
              applies to entries already recorded too.
            </li>
            <li>
              <Nav>Backup &amp; Restore</Nav>: save a copy of your app data, or
              restore from one. Backups contain your host list, settings, saved
              shell profiles, templates and skills but never your passwords or
              key passphrases (those stay in the{" "}
              <SectionLink id="help-sec-security">Security section</SectionLink>{" "}
              vault), so a backup file cannot leak a secret. Tick{" "}
              <Nav>Also include hosts CSV</Nav> to additionally write a plain
              spreadsheet of your hosts alongside the backup.
              <br />
              <b>Restore only a backup you made yourself.</b> A restore replaces
              your hosts, history, profiles, templates, skills and preferences.
              Some things are never taken from the file and stay as they are on
              this machine: custom local shells, trusted host keys, shortcut
              commands, the admin lock, and the sudo auto-fill, history
              clean-up, audit log and skill log location switches. Profile
              startup commands come back empty, as does an SSH profile folder
              with a character a profile can&apos;t type. A template set to
              connect at startup comes back set only to open its tabs. A
              profile that used a
              custom local shell comes back struck through: add the shell, then
              open <Nav>Edit</Nav> on the profile and save it. A host the backup
              leaves out, or gives a different address, port or user, loses its
              saved passwords, so enter them again. With an admin passcode set,
              unlock first. The reload closes every open terminal and SFTP
              connection, on every tab; the confirm says how many. A list of
              what changed is shown once the app reloads, and kept in{" "}
              <Nav>Logs</Nav> &rarr; <Nav>Toasts History</Nav>.
            </li>
            <li>
              <Nav>Audit log</Nav>: turn audit recording on or off.
            </li>
            <li>
              <Nav>Security</Nav>: the sudo auto-fill switch, whether a connect
              deletes its own setup line from the host's shell history, and the
              admin lock. All three are described in the Security section below.
            </li>
            <li>
              <Nav>Reset</Nav>: return every setting to its default, behind a
              confirmation.
            </li>
            <li>
              <Nav>Danger Zone</Nav>: <Nav>Delete all hosts &amp; credentials</Nav>{" "}
              removes every host and its stored secrets in one step. It cannot be
              undone, so the dialog offers to back up first (optionally including
              the hosts CSV) before it wipes anything.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-security",
    title: "Security",
    keywords:
      "security credentials storage credential manager age encrypted file sqlite transmitted telemetry tofu host key sudo auto-fill auto-fill is off in this tab stopped filling after ssh nested login su docker exec reconnect to turn it back on admin lock argon2 recovery code isolation separate logins privacy why was my password not typed nothing filled in did not fill shell history bash_history history -d delete entry up arrow long line setup line keep my history clean stop broadside writing to my host histcontrol ignorespace ignoreboth ignoredups hist_ignore_space echo $histcontrol how do i tell if my host records it switch does nothing no difference on or off cannot tell what it does audit record of what happened on the box show passcode eye recovery code colored coloured colored digits coloured digits blue symbols host color colour red" +
      onMac("keychain keychain access login keychain allow always allow prompt"),
    body: (
      <>
        <Lead>
          Broadside handles passwords and connects to your machines, so it is
          worth understanding exactly what it stores, what it sends, and the
          controls you have.{" "}
          <strong className="font-semibold text-red-600 dark:text-red-400">
            There is no telemetry and the app never phones home.
          </strong>
        </Lead>
        <Detail>
          <H3>How your credentials are stored</H3>
          <Bullets>
            <li>
              Secrets (SSH passwords, key <Term term="passphrase">passphrases</Term>{" "}
              and <Term term="sudo" /> passwords) are stored in the{" "}
              <Plat
                win={
                  <>
                    <Term term="credential-manager" /> first, which ties them to
                    your Windows login
                  </>
                }
                mac={
                  <>
                    <Term term="credential-manager">Keychain</Term> first (your
                    login keychain), which ties them to your Mac login
                  </>
                }
              />
              . If that is unavailable, the app falls back to a file named
              credentials.age that is encrypted at rest.
            </li>
            <li>
              Each secret is keyed to its host, so removing a host removes its
              secrets. Non-secret host details (label, address, port, username,
              color) live in a local database in plain text.
            </li>
            <li>
              Once saved, a secret is never shown again. You can replace it.
            </li>
          </Bullets>
          <H3>What is sent over the network</H3>
          <Bullets>
            <li>
              The app makes outbound <Term term="SSH" /> connections only to the
              hosts you configure. <Nav>Broadcast</Nav> uses an{" "}
              <Term term="exec-channel" />; <Nav>Terminals</Nav> use a full{" "}
              <Term term="PTY" />. Nothing else is sent anywhere.
            </li>
            <li>
              Host identity is verified with <Term term="TOFU" />: the app
              remembers each host's key on first connection and warns you if it
              changes.
            </li>
            <li>
              When the app fills a <Term term="sudo" /> prompt, the password is
              sent inside the encrypted SSH session in answer to the prompt. It is
              never placed on the command line or echoed back to the screen.
            </li>
          </Bullets>
          <H3>The sudo auto-fill switch and admin lock</H3>
          <Bullets>
            <li>
              Sudo auto-fill is a global switch in <Nav>Settings</Nav>. When on,
              the app answers a host's sudo password prompt using the password you
              stored for that host. Turn it off to always type sudo passwords
              yourself.
            </li>
            <li>
              It only answers <Nav>sudo</Nav>. Password prompts from other
              programs (<Nav>su</Nav>, <Nav>ssh</Nav>, a database client) are left
              for you, so a stored password is never sent somewhere you did not
              intend. A <code>[sudo]</code> prompt for a user other than the
              one the host logs in as is left for you too.
            </li>
            <li>
              <b>Auto-fill turns off in a tab once you log in somewhere else from
              it</b>, with <code>ssh</code>, <code>su</code>,{" "}
              <code>docker exec</code>, <code>kubectl exec</code> and the like,
              or attach to a <code>tmux</code> or <code>screen</code> session,
              and a message says so. It stays off after you return, until you
              reconnect the tab. A login started by an alias or a script is not
              noticed, so if you work that way, turn auto-fill off.
            </li>
            <li>
              <Nav>Keep the connect line out of the host's shell history</Nav>{" "}
              is <b>off</b> by default. When a terminal opens, Broadside sends
              the host a short setup line. Debian and Ubuntu keep that line out
              of the shell history by default, but many other systems do not, so
              the <Nav>Up</Nav> arrow finds it instead of your last command.
              Turn this on and Broadside deletes that one entry for you; it never
              touches your own commands. It has no effect on <code>zsh</code>,
              and applies to terminals opened after you turn it on. To see
              whether a host needs it, run <code>{'echo "$HISTCONTROL"'}</code>{" "}
              there: if the answer includes <code>ignorespace</code> or{" "}
              <code>ignoreboth</code>, it does not.
            </li>
            <li>
              The admin lock is an optional passcode that protects the credential
              and security controls. It is for authorization only: it uses{" "}
              <Term term="argon2" /> and encrypts nothing, so losing the passcode
              loses no data. Setting it gives you a one-time recovery code to
              regain access if you forget the passcode.
            </li>
            <li>
              The admin lock does not keep people who share one{" "}
              <Plat win="Windows account" mac="Mac user account" /> apart. To
              limit a less-trusted colleague, give them their own{" "}
              <Plat win="Windows login" mac="Mac login" /> and a <Term term="csv" /> of hosts (which never
              contains passwords), so they never receive your stored secrets.
            </li>
          </Bullets>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-system",
    title: "System requirements",
    keywords:
      "already running another instance second copy open twice multiple instances warning dont ask me again turn back on dismissed warnings system requirements specs spec minimum recommended hardware ram memory cpu processor cores disk space storage free windows 10 11 version 1809 64-bit x64 arm64 webview2 runtime edge resolution display screen monitor network latency conpty administrator admin rights install antivirus defender windows security false positive quarantine flagged virus trojan bearfoos ml detection code signing unsigned publisher unknown smartscreen sha256 checksum verify protection history restore exclusion gpu webgl graphics acceleration renderer drawing slow scrolling laggy scroll scrolling is slow long output virtual machine remote desktop text looks wrong" +
      onMac(
        "macos mac ventura sonoma sequoia apple silicon m1 m2 m3 m4 intel universal webkit gatekeeper cannot be opened unidentified developer open anyway control click notarized notarization damaged local network privacy no route to host keychain always allow asks again after update dmg applications shasum",
      ),
    body: (
      <>
        <Lead>
          <Plat
            win="Broadside is a Windows desktop app and runs comfortably on modest hardware."
            mac="Broadside is a Mac desktop app and runs comfortably on modest hardware."
            both="Broadside is a desktop app for Windows and macOS, and runs comfortably on modest hardware."
          />
        </Lead>
        <Detail>
          <H3>Minimum and recommended</H3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="py-2 pr-4 font-heading font-semibold">
                    Component
                  </th>
                  <th className="py-2 pr-4 font-heading font-semibold">
                    Minimum
                  </th>
                  <th className="py-2 font-heading font-semibold">
                    Recommended
                  </th>
                </tr>
              </thead>
              <tbody className="[&_td]:py-2 [&_td]:pr-4 [&_td]:align-top [&_tr]:border-b [&_tr]:border-border/50">
                <tr>
                  <td className="font-medium text-foreground">
                    Operating system
                  </td>
                  <td className="text-foreground/90">
                    <Plat
                      win="Windows 10 (64-bit), version 1809 or later"
                      mac="macOS 13.3 Ventura or later"
                    />
                  </td>
                  <td className="text-foreground/90">
                    <Plat
                      win="Windows 11 (64-bit), kept up to date"
                      mac="The current macOS, kept up to date"
                    />
                  </td>
                </tr>
                <tr>
                  <td className="font-medium text-foreground">
                    <Plat win="WebView2 runtime" mac="WebKit" />
                  </td>
                  <td className="text-foreground/90">
                    <Plat
                      win="Microsoft Edge WebView2 installed (the installer adds it if missing)"
                      mac="Built into macOS; there is nothing to install"
                    />
                  </td>
                  <td className="text-foreground/90">
                    <Plat
                      win="WebView2 kept current through Windows Update"
                      mac="Kept current with macOS updates"
                    />
                  </td>
                </tr>
                <tr>
                  <td className="font-medium text-foreground">Processor</td>
                  <td className="text-foreground/90">
                    <Plat
                      win="64-bit dual-core (x64 or ARM64)"
                      mac="Apple silicon or Intel (one app runs on both)"
                    />
                  </td>
                  <td className="text-foreground/90">
                    <Plat
                      win="Quad-core or better, 2.5 GHz and up"
                      mac="Any Apple silicon Mac"
                    />
                  </td>
                </tr>
                <tr>
                  <td className="font-medium text-foreground">Memory (RAM)</td>
                  <td className="text-foreground/90">4 GB</td>
                  <td className="text-foreground/90">8 GB or more</td>
                </tr>
                <tr>
                  <td className="font-medium text-foreground">
                    Free disk space
                  </td>
                  <td className="text-foreground/90">300 MB</td>
                  <td className="text-foreground/90">
                    1 GB or more, for logs, saved sessions and backups
                  </td>
                </tr>
                <tr>
                  <td className="font-medium text-foreground">Display</td>
                  <td className="text-foreground/90">1280 × 720</td>
                  <td className="text-foreground/90">
                    1920 × 1080 or higher
                  </td>
                </tr>
                <tr>
                  <td className="font-medium text-foreground">Network</td>
                  <td className="text-foreground/90">
                    Any connection that can reach your <Term term="SSH" /> hosts
                  </td>
                  <td className="text-foreground/90">
                    A low-latency link when broadcasting to many hosts at once
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <H3>Worth knowing</H3>
          <Bullets>
            <li>
              Broadside runs on Windows and macOS. On Windows it uses{" "}
              <Term term="ConPTY" /> for local shells and the Windows Credential
              Manager for your secrets; on a Mac, the system's own{" "}
              <Term term="PTY" /> and the Keychain (see the{" "}
              <Term term="credential-manager">glossary</Term>). There is no
              Linux version.
            </li>
            <li>
              <OnWindows>
                No administrator rights are needed to run it. WebView2 comes with
                Windows 11 and recent Windows 10; on an older system the
                installer adds it.
              </OnWindows>
              <OnMac>
                No administrator rights are needed to run it. Open the{" "}
                <code>.dmg</code> and drag Broadside to Applications.
              </OnMac>
            </li>
            <OnMac>
              <li>
                The first time Broadside reaches a host on your local network,
                macOS asks whether to allow it. Choose <Nav>Allow</Nav>: without
                it every connection to your own network fails with{" "}
                <code>No route to host</code>. You can change your answer in{" "}
                <Nav>System Settings</Nav> &rarr;{" "}
                <Nav>Privacy &amp; Security</Nav> &rarr;{" "}
                <Nav>Local Network</Nav>.
              </li>
              <li>
                The first time Broadside saves or reads a password, macOS may ask
                to let it use your keychain. Choose <Nav>Always Allow</Nav>. A
                build that is not signed by Apple asks again after each update,
                because macOS ties that permission (and the Local Network one)
                to the exact app it was given to.
              </li>
              <li>
                <Nav>Quit</Nav> from the Broadside menu (<Nav>⌘Q</Nav>) and
                closing the window both go through the exit guard. Quitting from
                the Dock, or logging out, does not: macOS ends the app without
                asking it first.
              </li>
            </OnMac>
            <li>
              Opening Broadside while it is already running asks first, saying
              how many instances are open. <Nav>Open another instance</Nav> goes
              ahead; <Nav>Quit</Nav> (or <Nav>Esc</Nav>) closes the new one. It
              asks on every launch, because all instances share the same hosts,
              credentials and settings. Tick <Nav>Don&apos;t ask me again</Nav>{" "}
              before opening another instance to stop it; <Nav>Turn back on</Nav>{" "}
              beside it in <Nav>Settings</Nav> &rarr; <Nav>Security</Nav> &rarr;{" "}
              <Nav>Dismissed warnings</Nav> brings it back.
              <OnMac>
                {" "}
                Opening the running copy again from the Dock or Finder only
                brings its window forward. A different copy of the app, such as
                the one in the disk image you installed from, starts a second
                instance and asks.
              </OnMac>
            </li>
            <li>
              Memory use grows with the number of open terminals and how much
              scrollback each keeps (<Nav>Settings</Nav> &rarr;{" "}
              <Nav>Appearance</Nav> &rarr; <Nav>Terminal scrollback</Nav>).
            </li>
            <li>
              Terminals are drawn with the GPU (WebGL), which keeps scrolling
              through long output quick, even with many tiles in a grid. Up to 14
              terminals use it at a time; any more are drawn the standard way
              until one of those closes. If terminal text looks wrong, or the
              computer has no graphics acceleration (some virtual machines and
              Remote Desktop sessions), untick{" "}
              <Nav>Draw terminals with the GPU (WebGL)</Nav> in{" "}
              <Nav>Settings</Nav> &rarr; <Nav>Performance</Nav>. A computer
              that can&apos;t do WebGL draws them the standard way by itself.
            </li>
            <li>
              Disk use grows with saved sessions, the audit log and backups, all
              of which you control from the{" "}
              <SectionLink id="help-sec-logs">Logs</SectionLink> and{" "}
              <SectionLink id="help-sec-settings">Settings</SectionLink> tabs.
            </li>
          </Bullets>
          <OnWindows>
            <H3>If Windows Security flags Broadside</H3>
            <Bullets>
              <li>
                It can happen, and it is a false alarm: a new, unsigned app that
                starts shell processes is exactly what Windows Defender's
                automatic checks are wary of.
              </li>
              <li>
                A detection name ending in <code>!ml</code> (Broadside has been
                flagged once as <code>Trojan:Win32/Bearfoos.A!ml</code>) means
                no known malware was found; the file just looked unusual.
              </li>
              <li>
                If the app disappears, restore it from{" "}
                <Nav>Windows Security</Nav> under{" "}
                <Nav>Virus &amp; threat protection</Nav> and{" "}
                <Nav>Protection history</Nav>. Before you do, check the
                installer's SHA-256 against the one published with the release,
                so you know you are restoring the file that was actually built.
              </li>
              <li>
                Please report it, with the detection name and version, so it can
                be sent to Microsoft as a false positive. A Defender exclusion
                stops the warnings but also stops Defender checking that folder,
                so use one only as a stopgap.
              </li>
            </Bullets>
          </OnWindows>
          <OnMac>
            <H3>If macOS will not open Broadside</H3>
            <Bullets>
              <li>
                A build that Apple has not notarized is stopped the first time
                you open it, with a message that Apple could not verify
                Broadside is free of malware. That is not a detection: it only
                means the app is not signed with an Apple developer certificate.
              </li>
              <li>
                Press <Nav>Done</Nav>, then open <Nav>System Settings</Nav>{" "}
                &rarr; <Nav>Privacy &amp; Security</Nav>, scroll down to the
                line about Broadside and click <Nav>Open Anyway</Nav>. Confirm
                with your password or Touch ID. macOS remembers the answer for
                that version. (Control-click &rarr; <Nav>Open</Nav> no longer
                does this since macOS 15.)
              </li>
              <li>
                Before you do, check the disk image's SHA-256 against the one
                published with the release: in Terminal,{" "}
                <code>shasum -a 256</code> followed by the file.
              </li>
            </Bullets>
          </OnMac>
        </Detail>
      </>
    ),
  },
  {
    id: "help-sec-shortcuts",
    title: "Keyboard shortcuts",
    keywords:
      "keyboard shortcuts keys shortcut matrix table list all hotkeys key bindings chord ctrl shift alt f11 f10 esc escape tab enter arrow alt left right ctrl shift g fullscreen ctrl shift t controls strip ctrl shift c copy ctrl shift v paste ctrl f find search right click copy paste select then right click highlight mouse copy on select gone composer history up down shift enter newline sftp commander ctrl click shift click multi select rename commit cancel what does key do reference" +
      onMac("cmd command option opt return enter word jump"),
    body: (
      <>
        <Lead>
          Every key Broadside takes for itself, and what it does. Any other key
          goes to whatever has the focus; in a terminal, that is the shell.
        </Lead>
        <ShortcutMatrix />
      </>
    ),
  },
  {
    id: "help-sec-warnings",
    title: "Warnings and messages",
    keywords:
      "warning warnings message messages error errors matrix table what does mean red test button red plug icon unreachable host down still red after restart os error 10054 forcibly closed connection reset maxstartups not allowed at this time refused the connection penalty persourcepenalties turned away blocked throttled timed out timeout authentication failed no credentials stored host key changed refused unknown key tofu shell chip fish csh unsupported login shell amber chip disconnected banner reconnect every terminal hidden from the grid latency explain meaning troubleshooting no shell chip shell unread no integration console menu printed twice menu reprints pfsense rc.initial checked hosts report no blocks multiterminal silent no output got it dismiss amber line bottom of the pane strip keeps coming back said again could not read this host's login shell so it sent nothing slow rc file bashrc zshenv nvm conda pyenv rvm startup script above the interactive guard nfs home directory slow mount probe timeout eight seconds connect takes ages then no blocks host was fine yesterday",
    body: (
      <>
        <Lead>
          What each message Broadside can show you means, and what to do about
          it.
        </Lead>
        <WarningMatrix />
        <p>
          Anything that reaches the{" "}
          <SectionLink id="help-sec-logs">Logs</SectionLink> tab is recorded
          with the host and what was running, so look there for a message that
          went by too quickly.
        </p>
      </>
    ),
  },
  {
    id: "help-sec-glossary",
    title: "Glossary",
    keywords:
      "glossary definitions terms ssh sftp file transfer pty conptr conpty sudo tofu host key passphrase credential manager argon2 csv exec ansi xterm shell meaning" +
      onMac("keychain keychain access unix pty"),
    body: (
      <>
        <Lead>
          Plain-language definitions for the technical terms used above. Links
          throughout the documentation jump here.
        </Lead>
        <dl className="space-y-4">
          {GLOSSARY.map((g) => (
            <div key={g.term} id={glossaryId(g.term)}>
              <dt className="font-heading text-sm font-semibold text-foreground">
                {g.label}
              </dt>
              <dd className="mt-1 text-sm leading-relaxed text-foreground/90">
                {g.def}
              </dd>
            </div>
          ))}
        </dl>
      </>
    ),
  },
];
