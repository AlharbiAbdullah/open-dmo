#Requires -Version 5.1
<#
.SYNOPSIS
open-dmo employee installer (Windows x64/arm64, no admin rights).

.DESCRIPTION
Installs the opendmo binary payload into %LOCALAPPDATA%\Programs\opendmo and
puts that directory on the user PATH. Office state (~\.open-dmo) is never
touched, by install or by -Uninstall. Mirrors scripts/install.sh.

Run it straight from a served payload or GitHub:

  irm <base-url>/install.ps1 | iex

Parameters need the scriptblock form (or the OPENDMO_INSTALL_URL /
OPENDMO_INSTALL_VERSION environment variables):

  & ([scriptblock]::Create((irm <base-url>/install.ps1))) -Version v0.2.0

.PARAMETER Url
Download base URL (default: GitHub Releases latest, or OPENDMO_INSTALL_URL).

.PARAMETER Version
Pin a release tag such as v0.2.0 (reshapes the default GitHub URL; ignored
when -Url/OPENDMO_INSTALL_URL is set).

.PARAMETER Uninstall
Remove the installed payload and the PATH entry.
#>
[CmdletBinding()]
param(
    [string]$Url = $env:OPENDMO_INSTALL_URL,
    [string]$Version = $env:OPENDMO_INSTALL_VERSION,
    [switch]$Uninstall
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$GithubRepo = "AlharbiAbdullah/open-dmo"
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\opendmo"

function Say([string]$Message) { Write-Host $Message }
function Fail([string]$Message) { Write-Error "install.ps1: $Message"; exit 1 }

# Keep the user PATH in the registry authoritative; also patch the session so
# `opendmo` works in the shell that ran the installer.
function Add-UserPath([string]$Dir) {
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if (($userPath -split ";") -notcontains $Dir) {
        [Environment]::SetEnvironmentVariable("Path", "$userPath;$Dir".Trim(";"), "User")
        Say "Added $Dir to your user PATH - new terminals pick it up automatically."
    }
    if (($env:Path -split ";") -notcontains $Dir) { $env:Path = "$($env:Path);$Dir" }
}

function Remove-UserPath([string]$Dir) {
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $kept = ($userPath -split ";") | Where-Object { $_ -and $_ -ne $Dir }
    [Environment]::SetEnvironmentVariable("Path", ($kept -join ";"), "User")
}

if ($Uninstall) {
    if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
    Remove-UserPath $InstallDir
    Say "opendmo removed ($InstallDir and its PATH entry)."
    Say "Your office data in ~\.open-dmo was left alone."
    exit 0
}

$arch = switch ($env:PROCESSOR_ARCHITECTURE) {
    "AMD64" { "x64" }
    "ARM64" { "arm64" }
    default { Fail "unsupported architecture: $($env:PROCESSOR_ARCHITECTURE) (x64 and arm64 only)" }
}
$ZipName = "opendmo-windows-$arch.zip"

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Fail "git is required (opendmo office sync is built on it). Install it first: winget install --id Git.Git"
}

if (-not $Url) {
    if ($Version) {
        $Url = "https://github.com/$GithubRepo/releases/download/$Version"
    } else {
        $Url = "https://github.com/$GithubRepo/releases/latest/download"
    }
}
$Url = $Url.TrimEnd("/")

# Windows Server images still default to TLS 1.0 in .NET Framework.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$TmpDir = Join-Path ([IO.Path]::GetTempPath()) "opendmo-install-$([Guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $TmpDir | Out-Null
try {
    Say "Downloading $ZipName from $Url ..."
    try {
        Invoke-WebRequest -UseBasicParsing -Uri "$Url/$ZipName" -OutFile (Join-Path $TmpDir $ZipName)
        Invoke-WebRequest -UseBasicParsing -Uri "$Url/SHA256SUMS" -OutFile (Join-Path $TmpDir "SHA256SUMS")
    } catch {
        Fail "download failed ($($_.Exception.Message)). If this office serves opendmo from its own URL, set it: `$env:OPENDMO_INSTALL_URL = '<base-url>'"
    }

    Say "Verifying checksum ..."
    $sumLine = Get-Content (Join-Path $TmpDir "SHA256SUMS") | Where-Object { $_ -match "\s\*?$([regex]::Escape($ZipName))$" }
    if (-not $sumLine) { Fail "SHA256SUMS carries no entry for $ZipName" }
    $expected = (-split @($sumLine)[0])[0]
    $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $TmpDir $ZipName)).Hash
    if ($actual -ne $expected) {
        Fail "checksum mismatch for $ZipName - corrupted or tampered download, not installed"
    }

    Say "Installing to $InstallDir ..."
    # The zip is flat: opendmo.exe next to packs/, theme/, assets/ - the binary
    # resolves them relative to its own directory, so the whole payload is the
    # install dir and PATH points straight at it (no wrapper needed).
    $stage = Join-Path $TmpDir "payload"
    Expand-Archive -Path (Join-Path $TmpDir $ZipName) -DestinationPath $stage
    if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
    New-Item -ItemType Directory -Path (Split-Path $InstallDir) -Force | Out-Null
    Move-Item -Path $stage -Destination $InstallDir
} finally {
    if (Test-Path $TmpDir) { Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue }
}

Add-UserPath $InstallDir

$versionLine = & (Join-Path $InstallDir "opendmo.exe") --version 2>$null
Say "Installed opendmo$(if ($versionLine) { " $versionLine" }) - verify with: opendmo --help"
Say "Join your office with: opendmo employee create   (auto-finds office-join.yaml -- ask your manager for it)"
