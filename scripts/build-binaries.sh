#!/usr/bin/env bash
#
# Build the opendmo release payload.
# Mirrors .github/workflows/build-binaries.yml — this script owns the asset
# list; the workflow uploads the output dir wholesale and the VM harness
# serves it as-is.
#
# Usage:
#   ./scripts/build-binaries.sh [--skip-install] [--skip-deps] [--skip-build] [--platform <platform>] [--out <dir>]
#
# Options:
#   --skip-install      Skip npm ci
#   --skip-deps         Skip installing cross-platform dependencies
#   --skip-build        Skip npm run build
#   --platform <name>   Build only for specified platform (darwin-arm64, darwin-x64, linux-x64, linux-arm64, windows-x64, windows-arm64)
#   --out <dir>         Output directory (default: packages/coding-agent/binaries)
#
# Output (the complete release payload):
#   packages/coding-agent/binaries/
#     opendmo-linux-x64.tar.gz
#     install.sh          (when scripts/install.sh exists)
#     install.ps1         (when scripts/install.ps1 exists — Windows employees)
#     setup-hub.ps1       (when scripts/setup-hub.ps1 exists — Windows hub;
#                          the Linux hub is `opendmo hub create` in the binary)
#     SHA256SUMS
#
# This phase releases linux-x64 only. The other five targets stay buildable
# via --platform for later phases.

set -euo pipefail

cd "$(dirname "$0")/.."

SKIP_INSTALL=false
SKIP_DEPS=false
SKIP_BUILD=false
PLATFORM=""
OUTPUT_DIR=""

while [[ $# -gt 0 ]]; do
    case $1 in
        --skip-install)
            SKIP_INSTALL=true
            shift
            ;;
        --skip-deps)
            SKIP_DEPS=true
            shift
            ;;
        --skip-build)
            SKIP_BUILD=true
            shift
            ;;
        --platform)
            PLATFORM="$2"
            shift 2
            ;;
        --out)
            OUTPUT_DIR="$2"
            shift 2
            ;;
        *)
            echo "Unknown option: $1"
            exit 1
            ;;
    esac
done

# Validate platform if specified
if [[ -n "$PLATFORM" ]]; then
    case "$PLATFORM" in
        darwin-arm64|darwin-x64|linux-x64|linux-arm64|windows-x64|windows-arm64)
            ;;
        *)
            echo "Invalid platform: $PLATFORM"
            echo "Valid platforms: darwin-arm64, darwin-x64, linux-x64, linux-arm64, windows-x64, windows-arm64"
            exit 1
            ;;
    esac
fi

if [[ -z "$OUTPUT_DIR" ]]; then
    OUTPUT_DIR="packages/coding-agent/binaries"
fi
if [[ "$OUTPUT_DIR" != /* ]]; then
    OUTPUT_DIR="$(pwd)/$OUTPUT_DIR"
fi

REPO_ROOT="$(pwd)"

# Bundle fd + ripgrep into the payload's bin/ so first run works offline. Without
# this the compiled binary downloads them from GitHub on first TUI launch, which
# an air-gapped office cannot do. Non-fatal: any failure just warns and leaves
# the payload without them, and the runtime download stays as the fallback.
# Mirrors the target mapping in src/utils/tools-manager.ts.
bundle_search_tools() {
    local platform="$1" dest="$2" fd_target rg_target
    case "$platform" in
        linux-x64)    fd_target="x86_64-unknown-linux-gnu";  rg_target="x86_64-unknown-linux-musl" ;;
        linux-arm64)  fd_target="aarch64-unknown-linux-gnu"; rg_target="aarch64-unknown-linux-gnu" ;;
        darwin-x64)   fd_target="x86_64-apple-darwin";       rg_target="x86_64-apple-darwin" ;;
        darwin-arm64) fd_target="aarch64-apple-darwin";      rg_target="aarch64-apple-darwin" ;;
        *) echo "note: no bundled fd/rg mapping for $platform — runtime download handles it"; return 0 ;;
    esac
    mkdir -p "$dest"
    local tmp fd_ver rg_ver
    tmp="$(mktemp -d)"
    fd_ver="$(curl -fsSL https://api.github.com/repos/sharkdp/fd/releases/latest 2>/dev/null | grep -o '"tag_name": *"[^"]*"' | head -1 | sed 's/.*"v\{0,1\}\([0-9][^"]*\)".*/\1/' || true)"
    rg_ver="$(curl -fsSL https://api.github.com/repos/BurntSushi/ripgrep/releases/latest 2>/dev/null | grep -o '"tag_name": *"[^"]*"' | head -1 | sed 's/.*"v\{0,1\}\([0-9][^"]*\)".*/\1/' || true)"
    if [[ -n "$fd_ver" ]] && curl -fsSL "https://github.com/sharkdp/fd/releases/download/v${fd_ver}/fd-v${fd_ver}-${fd_target}.tar.gz" -o "$tmp/fd.tar.gz" 2>/dev/null; then
        tar -xzf "$tmp/fd.tar.gz" -C "$tmp" && cp "$tmp/fd-v${fd_ver}-${fd_target}/fd" "$dest/fd" && chmod +x "$dest/fd" && echo "bundled fd v${fd_ver} ($platform)"
    else
        echo "note: could not bundle fd for $platform — runtime download handles it"
    fi
    if [[ -n "$rg_ver" ]] && curl -fsSL "https://github.com/BurntSushi/ripgrep/releases/download/${rg_ver}/ripgrep-${rg_ver}-${rg_target}.tar.gz" -o "$tmp/rg.tar.gz" 2>/dev/null; then
        tar -xzf "$tmp/rg.tar.gz" -C "$tmp" && cp "$tmp/ripgrep-${rg_ver}-${rg_target}/rg" "$dest/rg" && chmod +x "$dest/rg" && echo "bundled ripgrep ${rg_ver} ($platform)"
    else
        echo "note: could not bundle ripgrep for $platform — runtime download handles it"
    fi
    rm -rf "$tmp"
}

if [[ "$SKIP_INSTALL" == "false" ]]; then
    echo "==> Installing dependencies..."
    npm ci --ignore-scripts
else
    echo "==> Skipping npm ci (--skip-install)"
fi

if [[ "$SKIP_DEPS" == "false" ]]; then
    echo "==> Installing cross-platform native bindings..."
    CLIPBOARD_VERSION=$(node -p "require('./packages/coding-agent/package.json').optionalDependencies['@mariozechner/clipboard']")
    # npm ci only installs optional deps for the current platform
    # We need the base clipboard package and all platform bindings for bun cross-compilation
    # Use --force to bypass platform checks (os/cpu restrictions in package.json)
    # Install all in one command to avoid npm removing packages from previous installs
    npm install --include=optional --no-save --package-lock=false --force --ignore-scripts \
        @mariozechner/clipboard@"$CLIPBOARD_VERSION" \
        @mariozechner/clipboard-darwin-arm64@"$CLIPBOARD_VERSION" \
        @mariozechner/clipboard-darwin-x64@"$CLIPBOARD_VERSION" \
        @mariozechner/clipboard-linux-x64-gnu@"$CLIPBOARD_VERSION" \
        @mariozechner/clipboard-linux-arm64-gnu@"$CLIPBOARD_VERSION" \
        @mariozechner/clipboard-win32-x64-msvc@"$CLIPBOARD_VERSION" \
        @mariozechner/clipboard-win32-arm64-msvc@"$CLIPBOARD_VERSION"
else
    echo "==> Skipping cross-platform native bindings (--skip-deps)"
fi

if [[ "$SKIP_BUILD" == "false" ]]; then
    echo "==> Building all packages..."
    npm run build
else
    echo "==> Skipping package build (--skip-build)"
fi

echo "==> Building binaries..."
cd packages/coding-agent

# Clean previous builds
rm -rf "$OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR"

# Determine which platforms to build. This phase releases linux-x64 only;
# the rest stay reachable via --platform for later phases.
if [[ -n "$PLATFORM" ]]; then
    PLATFORMS=("$PLATFORM")
else
    PLATFORMS=(linux-x64)
fi

for platform in "${PLATFORMS[@]}"; do
    mkdir -p "$OUTPUT_DIR/$platform"
    echo "Building for $platform..."
    # Bun compiled executables only embed worker scripts when they are passed as
    # explicit build entrypoints. The runtime can still use new URL(...), but the
    # worker must be present in the compiled executable.
    if [[ "$platform" == windows-* ]]; then
        bun build --compile --target=bun-$platform ./dist/bun/cli.js ./src/utils/image-resize-worker.ts --outfile "$OUTPUT_DIR/$platform/opendmo.exe"
    else
        bun build --compile --target=bun-$platform ./dist/bun/cli.js ./src/utils/image-resize-worker.ts --outfile "$OUTPUT_DIR/$platform/opendmo"
    fi
done

echo "==> Assembling payload directories..."

# Everything the compiled binary resolves relative to its own directory
# (getPackageDir = dirname(process.execPath)): version + assets + hub packs.
for platform in "${PLATFORMS[@]}"; do
    cp package.json "$OUTPUT_DIR/$platform/"
    # The repo-root README is the open-dmo one; the package-level README.md is
    # still upstream pi's (kept for the vendored engine) and must never ship.
    cp "$REPO_ROOT/README.md" "$OUTPUT_DIR/$platform/"
    # The images the README shows, at the same relative paths, so it renders in
    # an installed copy. Add a new README image to this list by hand.
    (cd "$REPO_ROOT" && cp --parents \
        assets/brand/open-dmo-logo-dark.svg \
        assets/brand/open-dmo-logo-light.svg \
        docs/diagrams/architecture.excalidraw.svg \
        docs/diagrams/tech-stack.excalidraw.svg \
        "$OUTPUT_DIR/$platform/")
    cp CHANGELOG.md "$OUTPUT_DIR/$platform/"
    cp "$REPO_ROOT/LICENSE" "$OUTPUT_DIR/$platform/"
    cp "$REPO_ROOT/THIRD-PARTY-NOTICES.md" "$OUTPUT_DIR/$platform/"
    cp "$REPO_ROOT/node_modules/@silvia-odwyer/photon-node/photon_rs_bg.wasm" "$OUTPUT_DIR/$platform/"
    mkdir -p "$OUTPUT_DIR/$platform/theme"
    cp dist/modes/interactive/theme/*.json "$OUTPUT_DIR/$platform/theme/"
    mkdir -p "$OUTPUT_DIR/$platform/assets"
    cp dist/modes/interactive/assets/* "$OUTPUT_DIR/$platform/assets/"
    cp -r dist/core/export-html "$OUTPUT_DIR/$platform/"
    cp -r "$REPO_ROOT/packs" "$OUTPUT_DIR/$platform/"

    # fd + ripgrep next to the binary so first run needs no network.
    bundle_search_tools "$platform" "$OUTPUT_DIR/$platform/bin"

    # The desktop app rides the SAME payload (one install = CLI + app).
    # Build it first with `npm run -w packages/desktop dist`; a payload built
    # without it still works — install.sh and `opendmo app` degrade cleanly.
    if [ "$platform" = "linux-x64" ]; then
        desktop_appimage="$(ls "$REPO_ROOT"/packages/desktop/dist-app/open-dmo-*.AppImage 2>/dev/null | head -1 || true)"
        if [ -n "$desktop_appimage" ]; then
            cp "$desktop_appimage" "$OUTPUT_DIR/$platform/open-dmo.AppImage"
            chmod +x "$OUTPUT_DIR/$platform/open-dmo.AppImage"
            cp "$REPO_ROOT/packages/desktop/build/icon.png" "$OUTPUT_DIR/$platform/open-dmo-app-icon.png"
            echo "staged desktop app: $(basename "$desktop_appimage") -> open-dmo.AppImage"
        else
            echo "note: packages/desktop/dist-app has no AppImage — payload ships without the desktop app"
        fi
    fi

    case "$platform" in
        darwin-arm64)
            clipboard_native_package="clipboard-darwin-arm64"
            ;;
        darwin-x64)
            clipboard_native_package="clipboard-darwin-x64"
            ;;
        linux-x64)
            clipboard_native_package="clipboard-linux-x64-gnu"
            ;;
        linux-arm64)
            clipboard_native_package="clipboard-linux-arm64-gnu"
            ;;
        windows-x64)
            clipboard_native_package="clipboard-win32-x64-msvc"
            ;;
        windows-arm64)
            clipboard_native_package="clipboard-win32-arm64-msvc"
            ;;
    esac
    mkdir -p "$OUTPUT_DIR/$platform/node_modules/@mariozechner"
    cp -r "$REPO_ROOT/node_modules/@mariozechner/clipboard" "$OUTPUT_DIR/$platform/node_modules/@mariozechner/"
    cp -r "$REPO_ROOT/node_modules/@mariozechner/$clipboard_native_package" "$OUTPUT_DIR/$platform/node_modules/@mariozechner/"

    # Copy terminal input native helpers next to compiled binaries.
    if [[ "$platform" == darwin-* ]]; then
        mkdir -p "$OUTPUT_DIR/$platform/native/darwin/prebuilds/$platform"
        cp ../tui/native/darwin/prebuilds/$platform/darwin-modifiers.node "$OUTPUT_DIR/$platform/native/darwin/prebuilds/$platform/"
    fi
    if [[ "$platform" == windows-* ]]; then
        if [[ "$platform" == "windows-arm64" ]]; then
            win32_arch_dir="win32-arm64"
        else
            win32_arch_dir="win32-x64"
        fi
        mkdir -p "$OUTPUT_DIR/$platform/native/win32/prebuilds/$win32_arch_dir"
        cp ../tui/native/win32/prebuilds/$win32_arch_dir/win32-console-mode.node "$OUTPUT_DIR/$platform/native/win32/prebuilds/$win32_arch_dir/"
    fi
done

echo "==> Creating release archives..."

cd "$OUTPUT_DIR"

for platform in "${PLATFORMS[@]}"; do
    if [[ "$platform" == windows-* ]]; then
        # Windows (zip)
        echo "Creating opendmo-$platform.zip..."
        (cd "$platform" && zip -qr ../opendmo-$platform.zip .)
    else
        # Unix platforms (tar.gz) with a top-level opendmo/ dir
        echo "Creating opendmo-$platform.tar.gz..."
        mv "$platform" opendmo && tar -czf opendmo-$platform.tar.gz opendmo && mv opendmo "$platform"
    fi
done

# Installer + hub-setup scripts ship next to the archive so a GitHub release,
# a LAN http server, and a USB stick all carry the same file set.
# install.ps1 is the Windows flavor of install.sh; setup-hub.ps1 is the
# Windows hub setup (Linux hubs use `opendmo hub create` inside the binary).
for script in install.sh install.ps1 setup-hub.ps1; do
    if [[ -f "$REPO_ROOT/scripts/$script" ]]; then
        cp "$REPO_ROOT/scripts/$script" .
    else
        echo "note: scripts/$script not present yet — payload built without it"
    fi
done

# License terms travel with every distribution artifact (the AGPL text + the
# third-party notices the bundled components require).
cp "$REPO_ROOT/LICENSE" .
cp "$REPO_ROOT/THIRD-PARTY-NOTICES.md" .

echo "==> Writing SHA256SUMS..."
rm -f SHA256SUMS
find . -maxdepth 1 -type f ! -name SHA256SUMS -printf '%f\n' | sort | xargs sha256sum > SHA256SUMS

# Extract archives for easy local testing
echo "==> Extracting archives for testing..."
for platform in "${PLATFORMS[@]}"; do
    rm -rf "$platform"
    if [[ "$platform" == windows-* ]]; then
        mkdir -p "$platform" && (cd "$platform" && unzip -q ../opendmo-$platform.zip)
    else
        tar -xzf opendmo-$platform.tar.gz && mv opendmo "$platform"
    fi
done

echo ""
echo "==> Build complete!"
echo "Release payload in $OUTPUT_DIR/:"
ls -lh *.tar.gz *.zip *.sh SHA256SUMS 2>/dev/null || true
echo ""
echo "Extracted directories for testing:"
for platform in "${PLATFORMS[@]}"; do
    if [[ "$platform" == windows-* ]]; then
        echo "  $OUTPUT_DIR/$platform/opendmo.exe"
    else
        echo "  $OUTPUT_DIR/$platform/opendmo"
    fi
done
