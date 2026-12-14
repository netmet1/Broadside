#requires -Version 5
<#
.SYNOPSIS
  Local CI - runs the same checks as .github/workflows/ci.yml on this machine.

.DESCRIPTION
  While the repo is PRIVATE, PR validation runs here instead of GitHub Actions
  (decision D-060) to save Windows-runner minutes and tighten the loop. The
  cloud workflow stays as a clean-room backstop on push to main.

  Run this (default/full mode) as the pre-merge gate. Steps:
    Frontend : typecheck, lint, build, test:grid, test:terminals, test:wheel,
               npm audit (strict - fails on ANY advisory)
    Supply   : .npmrc strict-allow-scripts present, npm ci --dry-run
    Rust     : cargo build/test --locked --all-targets, cargo audit, cargo deny

  The supply-chain steps exist because `npm audit` only knows about PUBLISHED
  advisories. A package compromised an hour ago has no advisory yet, and its
  payload runs from a preinstall hook at install time. Blocking unreviewed
  install scripts is what covers that window.

  For a broader, on-demand sweep (secrets, other ecosystems, IOC cross-check
  against a live compromised-package list), run the /security-sweep skill.

  NOTE on `npm ci`: the default run does NOT wipe node_modules - it checks the
  existing install, which is fast and avoids Windows file-lock (EPERM) flakiness
  on native modules. The true clean-room install (npm ci on a fresh checkout) is
  what the cloud backstop on `main` verifies. Use -CleanInstall to force it
  locally (e.g. after the lockfile changed).

  cargo-audit / cargo-deny are installed automatically if missing.

  ASCII-only on purpose: Windows PowerShell 5.1 reads unmarked .ps1 files as
  ANSI, so non-ASCII characters (em-dashes, smart quotes) break parsing.

.PARAMETER Quick
  Skip the security-audit steps (npm audit, cargo audit, cargo deny) for a fast
  inner-loop check. Use the full run (default) as the pre-merge gate.

.PARAMETER CleanInstall
  Also run `npm ci` first (full parity with the cloud). Retries once on a
  transient EPERM lock.

.EXAMPLE
  # Windows PowerShell 5.1 (this box) - full CI parity (pre-merge gate):
  powershell -ExecutionPolicy Bypass -File scripts\ci.ps1
  # fast inner-loop check:
  powershell -ExecutionPolicy Bypass -File scripts\ci.ps1 -Quick
  # force a clean npm install too:
  powershell -ExecutionPolicy Bypass -File scripts\ci.ps1 -CleanInstall
  # On a Mac, PowerShell 7 (brew install powershell) runs the same script:
  pwsh scripts/ci.ps1
#>
param(
  [switch]$Quick,
  [switch]$CleanInstall
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$srcTauri = Join-Path $repoRoot "src-tauri"
$started = Get-Date

# Native commands don't throw on failure, so each step checks $LASTEXITCODE and
# aborts the whole run on the first non-zero exit (a real gate, like CI).
function Step {
  param([string]$Name, [scriptblock]$Cmd)
  Write-Host "`n=== $Name ===" -ForegroundColor Cyan
  & $Cmd
  if ($LASTEXITCODE -ne 0) {
    Write-Host "`nFAILED: $Name (exit $LASTEXITCODE)" -ForegroundColor Red
    exit 1
  }
}

if ($Quick) {
  Write-Host "Local CI (quick mode - skipping audits)" -ForegroundColor Yellow
} else {
  Write-Host "Local CI (full - mirrors GitHub Actions checks)" -ForegroundColor Green
}

# ---- Frontend (repo root) ----
Push-Location $repoRoot
try {
  if ($CleanInstall) {
    Write-Host "`n=== npm ci ===" -ForegroundColor Cyan
    npm ci
    if ($LASTEXITCODE -ne 0) {
      Write-Host "npm ci failed (likely a locked native module); retrying in 3s..." -ForegroundColor Yellow
      Start-Sleep -Seconds 3
      npm ci
      if ($LASTEXITCODE -ne 0) {
        Write-Host "`nFAILED: npm ci - a node/vite process or antivirus may be holding node_modules. Close it and retry, or run without -CleanInstall." -ForegroundColor Red
        exit 1
      }
    }
  }
  Step "typecheck" { npm run typecheck }
  Step "lint" { npm run lint }
  Step "build" { npm run build }
  # The script suites: grid sizing in plain node, the wheel handler in a
  # headless Edge or Chrome (whichever this machine has).
  Step "test:grid" { npm run test:grid }
  Step "test:terminals" { npm run test:terminals }
  Step "test:wheel" { npm run test:wheel }
  # Strictest gate: no -AuditLevel, so ANY advisory (low/moderate up) fails.
  if (-not $Quick) { Step "npm audit" { npm audit } }

  # ---- Supply chain (npm install scripts) ----
  # npm audit catches KNOWN-BAD published advisories. It does not stop a freshly
  # compromised package whose payload is a preinstall hook, because there is no
  # advisory yet: that is exactly how Shai-Hulud shipped a credential stealer
  # through 440+ packages on 2026-08-04. These two steps close that window by
  # refusing to run any install script nobody has reviewed.
  if (-not $Quick) {
    Step "npmrc strict-allow-scripts" {
      $npmrc = Join-Path $repoRoot ".npmrc"
      if (-not (Test-Path -LiteralPath $npmrc)) {
        Write-Host "MISSING .npmrc - the CI runner would fall back to npm's warn-and-run default." -ForegroundColor Red
        Write-Host "Restore it with a line reading: strict-allow-scripts=true" -ForegroundColor Yellow
        $global:LASTEXITCODE = 1; return
      }
      if (-not (Select-String -LiteralPath $npmrc -Pattern '^\s*strict-allow-scripts\s*=\s*true' -Quiet)) {
        Write-Host ".npmrc exists but does not set strict-allow-scripts=true." -ForegroundColor Red
        $global:LASTEXITCODE = 1; return
      }
      Write-Host "ok: install scripts are default-deny, for this checkout and on CI."
      $global:LASTEXITCODE = 0
    }

    # `npm install-scripts ls` is NOT usable as a gate: it exits 0 whether or not
    # it finds anything (verified). A dry-run install is the real check - it
    # resolves the whole tree, enforces strict-allow-scripts, and writes nothing.
    # Non-zero here means a dependency wants to run an install script that is not
    # in package.json's allowScripts. Do NOT approve it to get unstuck: read the
    # script text first with `npm install-scripts ls`, then approve if it is
    # legitimate. As a bonus this also fails if the lockfile drifts from
    # package.json, which npm ci would hit on the runner anyway.
    # allowScripts holds entries for packages only one platform installs
    # (fsevents is macOS only). Never run `npm install-scripts prune` on
    # Windows: it drops them as "package not installed" and npm ci then fails
    # on the Mac.
    Step "supply chain (npm ci --dry-run)" { npm ci --dry-run --no-audit --no-fund }
  }
} finally {
  Pop-Location
}

# ---- Rust (src-tauri) ----
# A running dev build locks the exe and blocks cargo build; stop it first.
# Only the copy inside this repo's target directory: the handover build people
# smoke-test with is the same program under a different path, and a CI run has
# no business closing the window someone is testing in.
$targetDir = Join-Path $srcTauri "target"
try {
  $ours = Get-Process -Name broadside -ErrorAction Stop |
    Where-Object { $_.Path -and $_.Path.StartsWith($targetDir, [StringComparison]::OrdinalIgnoreCase) }
  if ($ours) { $ours | Stop-Process -Force; Write-Host "stopped running broadside (target build)" }
} catch {}

Push-Location $srcTauri
try {
  Step "cargo build" { cargo build --locked --all-targets }
  Step "cargo test" { cargo test --locked --all-targets }
  if (-not $Quick) {
    if (-not (Get-Command cargo-audit -ErrorAction SilentlyContinue)) {
      Step "install cargo-audit" { cargo install cargo-audit --locked }
    }
    if (-not (Get-Command cargo-deny -ErrorAction SilentlyContinue)) {
      Step "install cargo-deny" { cargo install cargo-deny --locked }
    }
    Step "cargo audit" { cargo audit }
    Step "cargo deny check" { cargo deny check }
  }
} finally {
  Pop-Location
}

$elapsed = [int]((Get-Date) - $started).TotalSeconds
Write-Host "`nLocal CI passed in ${elapsed}s." -ForegroundColor Green
