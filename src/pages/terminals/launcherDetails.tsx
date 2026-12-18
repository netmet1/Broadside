import type { ReactNode } from "react";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  LayersIcon,
  MousePointerClickIcon,
  ServerIcon,
  UserIcon,
} from "lucide-react";

import { isSshProfile, type ShellProfile } from "@/lib/localShellProfiles";
import type { Host } from "@/lib/tauri/hosts";
import type { CustomTerminal, LocalShell } from "@/lib/tauri/local";
import type { Template, TemplateItem } from "@/lib/tauri/templates";
import { SHELL_KIND_LABELS, isTintable } from "@/lib/terminalColors";
import { FALLBACK_SHELL_KIND } from "@/lib/platform";
import { layoutHasSizes } from "@/pages/terminals/gridTemplate";
import { LocalShellIcon } from "@/pages/terminals/LocalShellIcon";

/**
 * What the launcher's details card says about each kind of row (see
 * LauncherDetailCard for when it shows). Read-only: everything here is also on
 * the row's Edit form or its own tab, gathered so you can read it without
 * opening anything.
 */

/** The card's frame: a band and a badge in the row's color, the kind of thing
 * it is, its whole name, then whatever the kind has to say. */
function Card({
  color,
  icon,
  kind,
  title,
  warning,
  children,
  footer,
}: {
  color: string | null;
  icon: ReactNode;
  kind: ReactNode;
  title: string;
  warning?: string | null;
  children: ReactNode;
  footer: ReactNode;
}) {
  const accent = isTintable(color) ? color : "var(--primary)";
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl ring-1 ring-black/5 dark:ring-white/5">
      <div
        className="h-1"
        style={{
          background: `linear-gradient(90deg, ${accent}, color-mix(in oklab, ${accent} 35%, transparent))`,
        }}
      />
      <div className="flex items-start gap-3 px-4 pb-2.5 pt-3">
        <div
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg [&>svg]:h-[18px] [&>svg]:w-[18px]"
          style={{
            backgroundColor: `color-mix(in oklab, ${accent} 16%, transparent)`,
            color: accent,
          }}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {kind}
          </div>
          <div className="mt-0.5 break-words text-[15px] font-semibold leading-snug">
            {title}
          </div>
        </div>
      </div>
      {warning && (
        <div className="mx-4 mb-2.5 flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs leading-snug text-amber-700 dark:text-amber-300">
          <AlertTriangleIcon className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>{warning}</span>
        </div>
      )}
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 pb-3 text-xs">
        {children}
      </dl>
      <div className="flex items-center gap-1.5 border-t border-border/70 bg-muted/40 px-4 py-1.5 text-[11px] text-muted-foreground">
        <MousePointerClickIcon className="h-3 w-3 shrink-0" />
        <span>{footer}</span>
      </div>
    </div>
  );
}

/** One line of the card: a small label and its value. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-px text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/** A value that is typed somewhere: a path, an address, a command. */
function Mono({ children }: { children: ReactNode }) {
  return <span className="break-all font-mono text-[11px]">{children}</span>;
}

/** What a value says when there is none. */
function None({ children }: { children: ReactNode }) {
  return <span className="italic text-muted-foreground">{children}</span>;
}

/** A command, in a block of its own: it is the part people most want to see. */
function Command({ text }: { text: string }) {
  return (
    <pre className="line-clamp-6 whitespace-pre-wrap break-all rounded-md border border-border/70 bg-muted/60 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-foreground">
      {text}
    </pre>
  );
}

/** The color a row wears, as a swatch and its value. */
function Swatch({ color, fallback }: { color: string; fallback: string }) {
  if (!color) return <None>{fallback}</None>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block h-3 w-3 rounded-full border border-border"
        style={{ backgroundColor: color }}
      />
      <Mono>{color}</Mono>
    </span>
  );
}

/** "Click to open", or "to open 3 copies", when the count above the menu says so. */
function openText(count: number): string {
  return count > 1 ? `Click to open ${count} copies` : "Click to open";
}

export function ProfileDetails({
  profile: p,
  shell,
  host,
  warning,
  color,
  count,
}: {
  profile: ShellProfile;
  shell: LocalShell | undefined;
  host: Host | undefined;
  /** Why it cannot open, when it cannot: the launcher works that out. */
  warning: string | null;
  color: string | null;
  count: number;
}) {
  const ssh = isSshProfile(p);
  return (
    <Card
      color={color}
      icon={
        ssh ? (
          <ServerIcon />
        ) : (
          <LocalShellIcon kind={shell?.kind ?? FALLBACK_SHELL_KIND} />
        )
      }
      kind={<>Profile · {ssh ? "SSH" : "Local shell"}</>}
      title={p.label}
      warning={warning}
      footer={
        <>
          {openText(count)} · pencil to edit, copy to duplicate
        </>
      }
    >
      <Row label="Opens">
        {ssh ? (
          host ? (
            <>
              {host.label}
              <div>
                <Mono>
                  {host.username}@{host.hostname}:{host.port}
                </Mono>
              </div>
            </>
          ) : (
            <None>A saved host that isn't here</None>
          )
        ) : shell ? (
          <>
            {shell.label}
            {SHELL_KIND_LABELS[shell.kind as keyof typeof SHELL_KIND_LABELS] &&
              shell.label !==
                SHELL_KIND_LABELS[shell.kind as keyof typeof SHELL_KIND_LABELS] && (
                <span className="text-muted-foreground">
                  {" "}
                  ({SHELL_KIND_LABELS[shell.kind as keyof typeof SHELL_KIND_LABELS]})
                </span>
              )}
          </>
        ) : (
          <None>{p.wantedShell || "A shell that isn't on this machine"}</None>
        )}
      </Row>
      <Row label="Folder">
        {p.cwd ? (
          <Mono>{p.cwd}</Mono>
        ) : (
          <None>{ssh ? "The host's home folder" : "The shell's default"}</None>
        )}
      </Row>
      <Row label="On start">
        {p.startupCommand ? (
          <Command text={p.startupCommand} />
        ) : (
          <None>No startup command</None>
        )}
      </Row>
      <Row label="Color">
        <Swatch
          color={p.color}
          fallback={ssh ? "The host's own" : "The shell's own"}
        />
      </Row>
    </Card>
  );
}

const AUTH_LABELS: Record<string, string> = {
  password: "Password, saved",
  key: "Key file",
};

export function HostDetails({
  host: h,
  already,
  count,
}: {
  host: Host;
  already: boolean;
  count: number;
}) {
  const failed = h.connect_failed_at ? new Date(h.connect_failed_at) : null;
  return (
    <Card
      color={h.color}
      icon={<ServerIcon />}
      kind={
        <>
          Host
          {h.tag && (
            <span className="rounded-full border border-border bg-muted px-1.5 py-px normal-case tracking-normal text-foreground">
              {h.tag}
            </span>
          )}
        </>
      }
      title={h.label}
      warning={
        failed && !Number.isNaN(failed.getTime())
          ? `The last attempt to connect failed, ${failed.toLocaleString()}.`
          : null
      }
      footer={
        count > 1 ? `Click to open ${count} terminals` : "Click to open a terminal"
      }
    >
      <Row label="Address">
        <Mono>
          {h.username}@{h.hostname}:{h.port}
        </Mono>
      </Row>
      <Row label="Sign-in">
        {h.auth_method ? (
          <>
            {AUTH_LABELS[h.auth_method] ?? h.auth_method}
            {h.auth_method === "key" && h.key_path && (
              <div>
                <Mono>{h.key_path}</Mono>
              </div>
            )}
          </>
        ) : (
          <None>No credentials saved</None>
        )}
      </Row>
      <Row label="Sudo">
        {h.has_sudo_password ? "Password saved" : <None>Not saved</None>}
      </Row>
      {(h.linux_flavor || h.login_shell) && (
        <Row label="System">
          {[h.linux_flavor, h.login_shell].filter(Boolean).join(" · ")}
        </Row>
      )}
      {h.notes && (
        <Row label="Notes">
          <span className="line-clamp-4 whitespace-pre-wrap">{h.notes}</span>
        </Row>
      )}
      {already && (
        <Row label="Now">
          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2Icon className="h-3 w-3" /> Already open in a tab
          </span>
        </Row>
      )}
    </Card>
  );
}

const STARTUP_LABELS: Record<Template["startup"], string> = {
  off: "Nothing",
  launch: "Opens the tabs, not connected",
  connect: "Opens the tabs and connects",
};

/** How many of a template's sessions the card lists before "and N more". */
const TEMPLATE_ITEMS_SHOWN = 8;

function itemLabel(item: TemplateItem): string {
  return item.kind === "host" ? item.ref.label : item.label;
}

export function TemplateDetails({
  template: t,
  profiles,
}: {
  template: Template;
  profiles: ShellProfile[];
}) {
  const missing = t.items.filter(
    (i) =>
      (i.kind === "host" && !i.hostId) ||
      (i.kind === "profile" && !profiles.some((p) => p.id === i.profileId)),
  ).length;
  const extra = t.items.length - TEMPLATE_ITEMS_SHOWN;
  return (
    <Card
      color={t.color || null}
      icon={<LayersIcon />}
      kind="Template"
      title={t.name}
      warning={
        missing > 0
          ? `${missing} of its sessions point at something that isn't on this machine. Fix it on the Templates tab.`
          : null
      }
      footer="Click to open all of them · pencil to edit on the Templates tab"
    >
      <Row label="Opens">
        {t.items.length === 0 ? (
          <None>Nothing yet</None>
        ) : (
          <>
            <span className="font-medium">
              {t.items.length} session{t.items.length === 1 ? "" : "s"}
            </span>
            <ul className="mt-1 space-y-0.5">
              {t.items.slice(0, TEMPLATE_ITEMS_SHOWN).map((item, i) => (
                <li key={i} className="flex min-w-0 items-center gap-1.5">
                  {item.kind === "host" ? (
                    <ServerIcon className="h-3 w-3 shrink-0 text-muted-foreground" />
                  ) : item.kind === "profile" ? (
                    <UserIcon className="h-3 w-3 shrink-0 text-muted-foreground" />
                  ) : (
                    <LocalShellIcon
                      kind={FALLBACK_SHELL_KIND}
                      className="h-3 w-3 shrink-0 text-muted-foreground"
                    />
                  )}
                  <span className="truncate">{itemLabel(item)}</span>
                  {item.kind === "host" && (
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      {item.ref.hostname}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {extra > 0 && (
              <div className="mt-0.5 text-muted-foreground">and {extra} more</div>
            )}
          </>
        )}
      </Row>
      <Row label="At startup">{STARTUP_LABELS[t.startup] ?? t.startup}</Row>
      <Row label="Grid sizes">
        {layoutHasSizes(t.layout) ? (
          "Saved with the template"
        ) : (
          <None>Sized by the grid</None>
        )}
      </Row>
      {t.items.length === 2 && t.layout?.split && (
        <Row label="Two sessions">
          {t.layout.split === "rows" ? "Top and bottom" : "Side by side"}
        </Row>
      )}
    </Card>
  );
}

export function ShellDetails({
  shell: s,
  custom,
  color,
  count,
}: {
  shell: LocalShell;
  /** The custom terminal behind a `custom:` shell, once read. */
  custom: CustomTerminal | undefined;
  color: string | null;
  count: number;
}) {
  const kind =
    SHELL_KIND_LABELS[s.kind as keyof typeof SHELL_KIND_LABELS] ?? s.kind;
  const isCustom = s.id.startsWith("custom:");
  return (
    <Card
      color={color}
      icon={<LocalShellIcon kind={s.kind} />}
      kind={<>Local shell{isCustom ? " · your own" : ""}</>}
      title={s.label}
      footer={openText(count)}
    >
      <Row label="Kind">{kind}</Row>
      {isCustom && custom ? (
        <>
          <Row label="Program">
            <Mono>{custom.exe_path}</Mono>
          </Row>
          {custom.args.length > 0 && (
            <Row label="Arguments">
              <Mono>{custom.args.join(" ")}</Mono>
            </Row>
          )}
        </>
      ) : (
        <Row label="Id">
          <Mono>{s.id}</Mono>
        </Row>
      )}
      <Row label="Folder">
        <None>The shell's default</None>
      </Row>
      <Row label="Color">
        <Swatch color={isTintable(color) ? (color as string) : ""} fallback="None" />
      </Row>
    </Card>
  );
}
