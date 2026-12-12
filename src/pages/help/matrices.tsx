/**
 * The two reference tables in Help: every keyboard shortcut, and every warning
 * the app can put in front of you.
 *
 * Kept out of `HelpPage.tsx` because they are data, not prose: a table row is
 * added here when a key or a message is added to the app, and the page that
 * renders them does not need to grow to hold them.
 *
 * Both tables are a promise: a shortcut listed here works, and a message listed
 * here is one the app can actually produce. When you change a key or the words
 * of a warning, change it here in the same commit.
 */

import { Fragment, type ReactNode } from "react";

import { SHORTCUTS as KEYS } from "@/lib/platform";
import { Keys, Plat } from "@/pages/help/platform";

import { textOf } from "./searchText";

/** A key or chord, set apart from the prose around it. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="whitespace-nowrap rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[0.7rem] font-medium text-foreground">
      {children}
    </kbd>
  );
}

/** Wide tables scroll inside themselves rather than pushing the page sideways. */
function TableFrame({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  );
}

function Th({ children }: { children: ReactNode }) {
  return (
    <th className="border-b border-border bg-muted/50 px-3 py-2 font-semibold">
      {children}
    </th>
  );
}

function Td({ children }: { children: ReactNode }) {
  return (
    <td className="border-b border-border/50 px-3 py-2 align-top">{children}</td>
  );
}

/** A heading row that names the part of the app the rows under it belong to. */
function GroupRow({ label, span }: { label: string; span: number }) {
  return (
    <tr>
      <td
        colSpan={span}
        className="border-b border-border bg-muted/30 px-3 py-1.5 font-heading text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {label}
      </td>
    </tr>
  );
}

type ShortcutRow = { keys: ReactNode; where: string; what: ReactNode };
type ShortcutGroup = { group: string; rows: ShortcutRow[] };

const SHORTCUTS: ShortcutGroup[] = [
  {
    group: "Anywhere in Broadside",
    rows: [
      {
        keys: (
          <Kbd>
            <Keys k={KEYS.maximize} />
          </Kbd>
        ),
        where: "Terminals",
        what: "Maximize the selected terminal to fill the window. Press it again to restore. Esc does not restore: it goes to the program in the terminal, since editors such as vi depend on it.",
      },
      {
        keys: (
          <Kbd>
            <Keys k={KEYS.find} />
          </Kbd>
        ),
        where: "Terminals, Broadcast, Logs",
        what: (
          <Plat
            win="Open the find bar for whatever output you are looking at, instead of sending Ctrl+F to the shell."
            mac="Open the find bar for whatever output you are looking at. Ctrl+F itself still goes to the shell."
          />
        ),
      },
      {
        keys: <Kbd>Enter</Kbd>,
        where: "Find bar",
        what: "Go to the next match.",
      },
      {
        keys: <Kbd>Esc</Kbd>,
        where: "Find bar, dialogs, menus",
        what: "Close it without doing anything.",
      },
    ],
  },
  {
    group: "The Terminals grid",
    rows: [
      {
        keys: (
          <Kbd>
            <Keys k={KEYS.gridFullscreen} />
          </Kbd>
        ),
        where: "Grid",
        what: "Fill the screen with the grid: the sidebar, status bar, toolbar and tab strip slide away. Press it again to bring them back, or use the tab at the top of the screen. Esc does not leave fullscreen, so it still reaches vi.",
      },
      {
        keys: <Kbd>Esc</Kbd>,
        where: "Terminal controls",
        what: (
          <>
            Hand the keyboard back to the terminal after{" "}
            <Keys k={KEYS.focusControls} /> put it in the toolbar. It does not
            leave fullscreen.
          </>
        ),
      },
      {
        keys: (
          <Kbd>
            <Keys k={KEYS.focusControls} />
          </Kbd>
        ),
        where: "Terminals",
        what: "Put the keyboard into the toolbar, with a ring around the button that has focus. In fullscreen the hidden controls slide down too.",
      },
      {
        keys: (
          <>
            <Kbd>Tab</Kbd> / <Kbd>Shift+Tab</Kbd>
          </>
        ),
        where: "Terminal controls",
        what: (
          <>
            Move along the toolbar and tab strip once{" "}
            <Keys k={KEYS.focusControls} /> has put you there. Tab wraps round
            at the last control. Esc goes back to the terminal.
          </>
        ),
      },
      {
        keys: (
          <>
            <Kbd>
              <Keys k={KEYS.prevTab} />
            </Kbd>{" "}
            /{" "}
            <Kbd>
              <Keys k={KEYS.nextTab} />
            </Kbd>
          </>
        ),
        where: "Terminals",
        what: "Previous / next terminal tab, wrapping at the ends. Works even while you are typing in a terminal.",
      },
      {
        keys: (
          <>
            <Kbd>Left</Kbd> / <Kbd>Right</Kbd> then <Kbd>Enter</Kbd>
          </>
        ),
        where: "Tab strip",
        what: "Move along the tabs once Tab has put the keyboard on the tab strip (Home and End jump to the ends), then Enter or Space chooses one.",
      },
    ],
  },
  {
    group: "Inside a terminal",
    rows: [
      {
        keys: (
          <Kbd>
            <Keys k={KEYS.copy} />
          </Kbd>
        ),
        where: "Terminals",
        what: "Copy the selection and clear it, the same as right-clicking it. Plain Ctrl+C still interrupts what is running.",
      },
      {
        keys: (
          <Kbd>
            <Keys k={KEYS.paste} />
          </Kbd>
        ),
        where: "Terminals",
        what: (
          <Plat
            win="Paste the clipboard into the shell as if typed. Plain Ctrl+V is left to the shell."
            mac="Paste the clipboard into the shell as if typed. Ctrl+V is left to the shell."
          />
        ),
      },
      {
        keys: <Kbd>Right-click</Kbd>,
        where: "Terminals, Skills",
        what: "With text selected, copy it (a short toast confirms) and clear the highlight. With nothing selected, paste. A skill pane only copies: it never pastes into a run.",
      },
      {
        keys: <Kbd>Select with the mouse</Kbd>,
        where: "Terminals, Skills",
        what: (
          <>
            Selects text without copying it; right-click or press{" "}
            <Keys k={KEYS.copy} /> to copy. Hold{" "}
            <Plat win="Shift" mac="Option (⌥)" /> to select in tmux or vim when
            they have the mouse on.
          </>
        ),
      },
      {
        keys: (
          <Kbd>
            <Plat win="Ctrl" mac="⌘" />
            +mouse wheel
          </Kbd>
        ),
        where: "Terminals, Skills",
        what: (
          <>
            Make the text in every terminal bigger or smaller, between 8 and 32
            px. The size is saved in Settings, Appearance. Tick Strict beside
            that setting if a program in your terminal needs{" "}
            <Plat win="Ctrl" mac="⌘" /> and the wheel for itself.
          </>
        ),
      },
      {
        keys: <Kbd>Tab</Kbd>,
        where: "Terminals",
        what: "Always goes to the shell (for completion).",
      },
    ],
  },
  {
    group: "Renaming a tab",
    rows: [
      {
        keys: <Kbd>Enter</Kbd>,
        where: "Tab rename",
        what: "Save the new name. An empty name puts the shell's own name back.",
      },
      {
        keys: <Kbd>Esc</Kbd>,
        where: "Tab rename",
        what: "Cancel and keep the old name.",
      },
    ],
  },
  {
    group: "The command composer (Broadcast, PTY Broadcast, MultiTerminal)",
    rows: [
      {
        keys: <Kbd>Enter</Kbd>,
        where: "Composer",
        what: "Send the command.",
      },
      {
        keys: <Kbd>Shift+Enter</Kbd>,
        where: "Composer",
        what: "Start a new line instead of sending, for a multi-line command.",
      },
      {
        keys: (
          <>
            <Kbd>Up</Kbd> / <Kbd>Down</Kbd>
          </>
        ),
        where: "Composer",
        what: "Step back and forth through the commands you have sent. Works from the first or last line, so editing a multi-line command still moves the cursor normally. What you had typed is kept, so you can always get back to it.",
      },
    ],
  },
  {
    group: "SFTP Commander",
    rows: [
      {
        keys: (
          <Kbd>
            <Plat win="Ctrl+click" mac="⌘-click" />
          </Kbd>
        ),
        where: "File list",
        what: "Add or remove one file from the selection.",
      },
      {
        keys: <Kbd>Shift+click</Kbd>,
        where: "File list",
        what: "Select everything between the last click and this one.",
      },
      {
        keys: <Kbd>Double-click</Kbd>,
        where: "File list",
        what: "Open a folder or drive. A single click only selects it.",
      },
      {
        keys: <Kbd>Enter</Kbd>,
        where: "File list",
        what: "Open the selected folder.",
      },
      {
        keys: <Kbd>Backspace</Kbd>,
        where: "File list",
        what: "Go up one folder.",
      },
      {
        keys: (
          <>
            <Kbd>Up</Kbd> / <Kbd>Down</Kbd>
          </>
        ),
        where: "File list",
        what: "Move the selection one row.",
      },
      {
        keys: <Kbd>F2</Kbd>,
        where: "File list",
        what: "Rename the selected file or folder.",
      },
    ],
  },
  {
    group: "This help page",
    rows: [
      {
        keys: <Kbd>Type in the filter</Kbd>,
        where: "Help",
        what: (
          <>
            Narrows the help to the sections that mention what you type,
            including these tables. Matches are marked in amber, with arrows
            beside the count to move between them. Punctuation is optional:{" "}
            <Plat
              win="ctrl shift g finds Ctrl+Shift+G"
              mac="shift tab finds Shift+Tab"
            />
            . The list on the left shows how many matches each section has.
          </>
        ),
      },
    ],
  },
];

export function ShortcutMatrix() {
  return (
    <TableFrame>
      <thead>
        <tr>
          <Th>Key</Th>
          <Th>Where</Th>
          <Th>What it does</Th>
        </tr>
      </thead>
      <tbody>
        {SHORTCUTS.map((g) => (
          <Fragment key={g.group}>
            <GroupRow label={g.group} span={3} />
            {g.rows.map((r, i) => (
              <tr key={`${g.group}-${i}`}>
                <Td>{r.keys}</Td>
                <Td>
                  <span className="whitespace-nowrap text-muted-foreground">
                    {r.where}
                  </span>
                </Td>
                <Td>{r.what}</Td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </TableFrame>
  );
}

// The help filter searches what a section says, and a table built from data is
// invisible to a walk of the element tree. Publishing the words here, off the
// same array the table renders from, means a row that is added is searchable
// the moment it is added.
ShortcutMatrix.searchText = SHORTCUTS.map((g) =>
  [g.group, ...g.rows.map((r) => `${textOf(r.keys)} ${r.where} ${textOf(r.what)}`)].join(
    " ",
  ),
).join(" ");

type WarningRow = { message: ReactNode; where: string; means: ReactNode };
type WarningGroup = { group: string; rows: WarningRow[] };

/** Quoted app text, so a row reads as "the words you saw". */
function Msg({ children }: { children: ReactNode }) {
  return (
    <span className="font-medium text-amber-700 dark:text-amber-300">
      {children}
    </span>
  );
}

const WARNINGS: WarningGroup[] = [
  {
    group: "On a host row",
    rows: [
      {
        message: <Msg>An amber chip naming a shell (fish, csh, tcsh, …)</Msg>,
        where: "Library in full; a triangle alone in the picker rails",
        means:
          "This host's login shell is not one Broadside can fully work with. Terminals, broadcasts, file transfer and sudo auto-fill all work as normal, but MultiTerminal cannot separate its output into command blocks and skills cannot run here. A command written for bash may not behave the same in its shell.",
      },
      {
        message: <Msg>An amber “no shell” chip</Msg>,
        where: "Library in full; a triangle alone in the picker rails",
        means:
          "What this host runs at login is not a shell but, usually, an appliance's console menu (a pfSense admin account, for example). Broadside sends it nothing on connect, so the menu appears exactly as the device draws it. MultiTerminal command blocks and skills are unavailable; terminals, broadcasts and file transfer are not affected.",
      },
      {
        message: <Msg>An amber “shell unread” chip</Msg>,
        where: "Library in full; a triangle alone in the picker rails",
        means:
          "The connection worked, but the host would not say what its login shell is (a restricted account, for example), so Broadside sends nothing rather than guess. MultiTerminal command blocks and skills are unavailable. If you know the host runs bash or zsh, open it on the Library tab and set Shell integration to Always. It can also mean the host was too slow to answer: a slow network home directory, or a .bashrc that loads tools such as nvm or conda before its interactive check. The same fix applies.",
      },
      {
        message: <Msg>An amber “no integration” chip</Msg>,
        where: "Library in full; a triangle alone in the picker rails",
        means:
          "Shell integration is set to Never on this host, so Broadside sends it nothing on connect. MultiTerminal command blocks and skills are unavailable while it is set. Change it in the host's form.",
      },
      {
        message: <Msg>“N checked hosts report no blocks”</Msg>,
        where: "MultiTerminal",
        means:
          "Those hosts will run every command you send but show nothing here, because this page needs bash or zsh with shell integration. Nothing is lost: the output is in each host's own terminal tab. Hover the message to see which hosts, and why.",
      },
      {
        message: <Msg>A red Test connection icon</Msg>,
        where: "Library",
        means:
          "The last attempt to reach this host failed (a test, a terminal, a broadcast, an SFTP session or a skill run). It is kept after a restart and clears itself the next time anything connects to the host successfully. Hover the button for the details, and see Logs for what went wrong.",
      },
      {
        message: <Msg>No credentials set</Msg>,
        where: "Library",
        means:
          "The host is saved but has no password or key stored, so nothing can connect to it. Edit the host and add one.",
      },
      {
        message: <Msg>A latency in milliseconds after a test</Msg>,
        where: "Library",
        means:
          "Not a warning: the test connection worked, and this is how long it took to connect and log in.",
      },
    ],
  },
  {
    group: "Opening a terminal",
    rows: [
      {
        message: <Msg>Unreachable: …</Msg>,
        where: "Terminal pane",
        means: (
          <>
            Broadside could not reach the host; the rest of the line is{" "}
            <Plat win="Windows'" mac="macOS's" /> explanation. Most of these
            are worth a Try again.
          </>
        ),
      },
      {
        message: (
          <Msg>
            <Plat
              win="Unreachable: An existing connection was forcibly closed by the remote host. (os error 10054)"
              mac="Unreachable: Connection reset by peer (os error 54)"
            />
          </Msg>
        ),
        where: "Terminal pane",
        means:
          "The server accepted the connection and then hung up during login. Most often the host is refusing too many logins at once (OpenSSH's MaxStartups, 10 by default). Broadside limits and retries these, so it should be rare; if it keeps happening, raise MaxStartups on the host or open fewer terminals at a time.",
      },
      {
        message: <Msg>Unreachable: connection timed out after 10s</Msg>,
        where: "Terminal pane",
        means:
          "Nothing answered on that address and port. The host is off, the port is wrong, or a firewall is dropping it. Not retried automatically.",
      },
      {
        message: (
          <Msg>
            Unreachable: The server refused the connection: “Not allowed at
            this time”…
          </Msg>
        ),
        where: "Terminal pane, Test connection",
        means:
          "The host is turning this computer away for a while, because too many connections from it closed without logging in or failed to log in (OpenSSH 9.8 and later do this by default). Wait a minute, then Reconnect. If it keeps happening, look for a wrong saved password, or something else on this computer connecting to the host.",
      },
      {
        message: <Msg>Authentication failed: …</Msg>,
        where: "Terminal pane",
        means:
          "The host refused the credentials: wrong password, wrong username, or a key the host does not accept. A key passphrase problem looks different (see below).",
      },
      {
        message: (
          <Msg>
            The private key … is encrypted and no passphrase is stored for it
          </Msg>
        ),
        where: "Terminal pane, Files, Test connection",
        means:
          "The key file needs a passphrase and none is saved with it. Nothing was sent to the host. Edit the host, choose Replace credentials, and enter the passphrase. If you see this on a host that used to work, the key file has changed since you saved the host.",
      },
      {
        message: <Msg>This key is encrypted. Enter its passphrase to save it</Msg>,
        where: "Host form, under Key passphrase",
        means:
          "The key file you chose is encrypted, so a passphrase is required for it.",
      },
      {
        message: <Msg>That passphrase does not open this key</Msg>,
        where: "Host form, under Key passphrase",
        means:
          "The passphrase you entered does not unlock this key file.",
      },
      {
        message: <Msg>No credentials stored. Edit the host on the Library tab.</Msg>,
        where: "Terminal pane, Broadcast",
        means: "Nothing was tried: there is no password or key saved for this host.",
      },
      {
        message: <Msg>Waiting on host-key verification…</Msg>,
        where: "Terminal pane",
        means:
          "The connection is held open while you answer the host-key dialog. Nothing is sent to the host until you do.",
      },
    ],
  },
  {
    group: "Host keys",
    rows: [
      {
        message: <Msg>This host's key is not known yet</Msg>,
        where: "Host-key dialog",
        means:
          "First connection to this host. Check the fingerprint shown against the host itself before trusting it.",
      },
      {
        message: <Msg>The host key has changed: the connection was refused</Msg>,
        where: "Host-key dialog",
        means:
          "The server's key is different from the one on record: either the server was rebuilt or re-keyed, or the connection is being intercepted. Nothing was sent. Do not accept it until you know which.",
      },
      {
        message: <Msg>host key changed: refused</Msg>,
        where: "SFTP Broadcast",
        means: "The same thing, on one host of a batch. The others carried on.",
      },
    ],
  },
  {
    group: "While a terminal is open",
    rows: [
      {
        message: <Msg>A slim banner across the bottom of a tile</Msg>,
        where: "Terminal pane",
        means:
          "The shell has exited or the connection dropped. The output stays readable; Reconnect starts a fresh shell, Close tab closes it.",
      },
      {
        message: <Msg>A pill on that banner reading “SSH 12/14 86%”</Msg>,
        where: "Terminal pane, remote sessions only",
        means:
          "While the pane sits closed, Broadside keeps checking whether the host's SSH port is answering, so you can see when a rebooted machine is back. Green: answering now, so Reconnect should work. Red: not answering. Amber: missed the last check but has been answering. The figures cover the last two minutes. How often it checks is set on the host's form. It never logs in, and it stops when you reconnect or close the tab.",
      },
      {
        message: (
          <Msg>An amber line across the bottom of the pane, with “Got it”</Msg>
        ),
        where: "Terminal pane",
        means:
          "The same warning as the amber chip on the host row, shown once where you are working. Nothing is broken and the tab is usable. Got it hides it for that host until something about the host's shell changes.",
      },
      {
        message: <Msg>Every terminal is hidden from the grid.</Msg>,
        where: "Grid",
        means:
          "Every open terminal has been taken out of the grid. Use the grid button on a tab, or Unhide all in the Sessions menu, to bring them back.",
      },
    ],
  },
];

export function WarningMatrix() {
  return (
    <TableFrame>
      <thead>
        <tr>
          <Th>What you see</Th>
          <Th>Where</Th>
          <Th>What it means</Th>
        </tr>
      </thead>
      <tbody>
        {WARNINGS.map((g) => (
          <Fragment key={g.group}>
            <GroupRow label={g.group} span={3} />
            {g.rows.map((r, i) => (
              <tr key={`${g.group}-${i}`}>
                <Td>{r.message}</Td>
                <Td>
                  <span className="whitespace-nowrap text-muted-foreground">
                    {r.where}
                  </span>
                </Td>
                <Td>{r.means}</Td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </TableFrame>
  );
}

// As above: the words of every warning, so searching the message you are
// actually looking at finds the row that explains it.
WarningMatrix.searchText = WARNINGS.map((g) =>
  [
    g.group,
    ...g.rows.map((r) => `${textOf(r.message)} ${r.where} ${textOf(r.means)}`),
  ].join(" "),
).join(" ");
