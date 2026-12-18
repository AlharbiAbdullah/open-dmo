#Requires -Version 5.1
<#
.SYNOPSIS
open-dmo hub setup (Windows Server, no elevation beyond what the account has).

.DESCRIPTION
Run this once, as any user, on the Windows machine that will host the office's
knowledge hub. It creates a bare git repo in this user's profile, generates the
shared office ssh key, authorizes it with Windows OpenSSH, and writes
office-join.yaml - the one file the manager sends every employee. Mirrors
scripts/setup-hub.sh step for step.

  & ([scriptblock]::Create((irm <base-url>/setup-hub.ps1))) `
      -Entity "Ministry of X" -Endpoint http://llm.internal:11434/v1 -Model deepseek-v4-pro:cloud

Machine prerequisites (a Windows Server that hosts anything over ssh already
has them; setup stops with instructions when one is missing):
  - git on the machine PATH, including git-upload-pack/git-receive-pack
    (Git for Windows or MinGit with its mingw64\bin directory on PATH -
    employees invoke those two binaries over the ssh exec channel).
  - OpenSSH Server running (Add-WindowsCapability -Online -Name
    OpenSSH.Server~~~~0.0.1.0; Set-Service sshd -StartupType Automatic).
  - sshd's DefaultShell set to PowerShell. Git clients send
    "git-upload-pack 'office.git'"; cmd.exe (the default) keeps the single
    quotes and the path never resolves, PowerShell strips them:
      New-ItemProperty -Path HKLM:\SOFTWARE\OpenSSH -Name DefaultShell `
        -Value C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -Force

Everything is idempotent - rerun to regenerate office-join.yaml.

.PARAMETER Entity
Entity/office name.

.PARAMETER Endpoint
OpenAI-compatible LLM endpoint the office uses.

.PARAMETER Model
Model id at that endpoint.

.PARAMETER ApiKey
API key for the endpoint (optional - omit for keyless local endpoints).

.PARAMETER HubHost
Address employees reach this machine at (default: first non-loopback IPv4).
#>
[CmdletBinding()]
param(
    [string]$Entity,
    [string]$Endpoint,
    [string]$Model,
    [string]$ApiKey,
    [string]$HubHost
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$HubRepo = Join-Path $HOME "office.git"
$KeyFile = Join-Path $HOME "office-key"
$JoinFile = Join-Path $HOME "office-join.yaml"

function Say([string]$Message) { Write-Host $Message }
function Die([string]$Message) { Write-Error "setup-hub.ps1: $Message"; exit 1 }

# Restrict a file to the calling user (chmod 600 equivalent). SIDs, not
# names - icacls group names are locale-dependent and prod servers are not
# all English.
function Protect-File([string]$Path) {
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    icacls $Path /inheritance:r /grant:r "*${sid}:F" | Out-Null
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Die "git is required on the machine PATH. Install Git for Windows (or MinGit) first."
}
if (-not (Get-Command ssh-keygen -ErrorAction SilentlyContinue)) {
    Die "ssh-keygen is required (OpenSSH client capability): Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0"
}
$sshd = Get-Service sshd -ErrorAction SilentlyContinue
if (-not $sshd -or $sshd.Status -ne "Running") {
    Die "no sshd running - employees reach the hub over ssh. Install/start it first: Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0; Start-Service sshd"
}
$shell = (Get-ItemProperty -Path "HKLM:\SOFTWARE\OpenSSH" -Name DefaultShell -ErrorAction SilentlyContinue).DefaultShell
if (-not $shell -or $shell -notmatch "powershell|pwsh") {
    Die "sshd's DefaultShell must be PowerShell for git-over-ssh to work (see the prerequisites in this script's header)"
}

# Prompt for anything missing, like the bash sibling - but only on a real
# console. Over ssh exec or a pipe, missing parameters are an error.
function Require([string]$Value, [string]$Name, [string]$Prompt) {
    if ($Value) { return $Value }
    if ([Console]::IsInputRedirected) { Die "missing -$Name (required when not running interactively)" }
    $v = Read-Host $Prompt
    if (-not $v) { Die "-$Name is required" }
    return $v
}
$Entity = Require $Entity "Entity" "Entity/office name"
$Endpoint = Require $Endpoint "Endpoint" "LLM endpoint (e.g. http://llm.internal:11434/v1)"
$Model = Require $Model "Model" "Model id (e.g. deepseek-v4-pro:cloud)"

if (-not $HubHost) {
    $HubHost = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
        Select-Object -First 1).IPAddress
    if (-not $HubHost) { Die "could not detect this machine's address - pass -HubHost <ip-or-name>" }
}

Say "==> Hub repo"
if (-not (Test-Path $HubRepo)) {
    git init --bare --initial-branch=main $HubRepo | Out-Null
    Say "    created $HubRepo"
} else {
    Say "    exists $HubRepo"
}

Say "==> Office key"
if (-not (Test-Path $KeyFile)) {
    # --% (stop parsing) is the one empty-passphrase spelling that survives
    # both Windows PowerShell 5.1 and pwsh; the path travels via env var
    # because nothing interpolates after --%.
    $env:OPENDMO_HUB_KEY = $KeyFile
    ssh-keygen --% -q -t ed25519 -N "" -C opendmo-office -f "%OPENDMO_HUB_KEY%"
    if ($LASTEXITCODE -ne 0) { Die "ssh-keygen failed (rc=$LASTEXITCODE)" }
    Say "    generated $KeyFile"
} else {
    Say "    exists $KeyFile"
}
Protect-File $KeyFile

Say "==> Authorize the office key"
$pubkey = (Get-Content "$KeyFile.pub" -Raw).Trim()
# Windows OpenSSH reads keys for members of the Administrators group from
# ProgramData\ssh\administrators_authorized_keys (a Match block in the stock
# sshd_config), and from ~\.ssh\authorized_keys for everyone else. Write
# whichever applies - both when the account is an administrator, so the key
# keeps working if that Match block is removed from sshd_config.
$targets = @(Join-Path $HOME ".ssh\authorized_keys")
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) { $targets += Join-Path $env:ProgramData "ssh\administrators_authorized_keys" }
foreach ($authFile in $targets) {
    New-Item -ItemType Directory -Force -Path (Split-Path $authFile) | Out-Null
    $lines = @(); if (Test-Path $authFile) { $lines = @(Get-Content $authFile) }
    if ($lines -notcontains $pubkey) {
        Add-Content -Path $authFile -Value $pubkey -Encoding ascii
        Say "    added to $authFile"
    } else {
        Say "    already authorized in $authFile"
    }
    if ($authFile -like "*administrators_authorized_keys") {
        # sshd rejects this file unless only SYSTEM and Administrators hold it.
        icacls $authFile /inheritance:r /grant "*S-1-5-18:F" /grant "*S-1-5-32-544:F" | Out-Null
    }
}

$HubUrl = "$($env:USERNAME)@${HubHost}:office.git"

Say "==> Join file"
$yaml = @(
    "# open-dmo office join file - send this to every employee."
    "# It embeds the shared office key: anyone holding this file can"
    "# reach the hub. Share it the way you share internal credentials."
    "hub_url: $HubUrl"
    "entity: $Entity"
    "llm:"
    "  endpoint: $Endpoint"
    "  model: $Model"
)
if ($ApiKey) { $yaml += "  api_key: $ApiKey" }
$yaml += "ssh_key: |"
$yaml += (Get-Content $KeyFile | ForEach-Object { "  $_" })
Set-Content -Path $JoinFile -Value $yaml -Encoding ascii
Protect-File $JoinFile
Say "    wrote $JoinFile"

Say ""
Say "Hub ready at $HubUrl"
Say ""
Say "Next steps:"
Say "  1. Send $JoinFile to each employee (and keep it safe - it holds the office key)."
Say "  2. Each employee installs opendmo:  irm <base-url>/install.ps1 | iex"
Say "  3. Each employee joins:             opendmo employee create   (auto-finds office-join.yaml)"
Say "     (the first joiner seeds the hub automatically)"
