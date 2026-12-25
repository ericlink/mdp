#!/usr/bin/env bash
# Clean, package, and install mdp on macOS or Linux.
# Markdown files then open with mdp.

set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$root"

die() {
  printf '%s\n' "$*" >&2
  exit 1
}

host_platform() {
  case "$(uname -s)" in
    Darwin) printf 'darwin' ;;
    Linux) printf 'linux' ;;
    *) die "install.sh supports macOS and Linux. This machine is $(uname -s)." ;;
  esac
}

host_arch() {
  case "$(uname -m)" in
    x86_64|amd64) printf 'x64' ;;
    arm64|aarch64) printf 'arm64' ;;
    *) die "Unsupported architecture: $(uname -m)" ;;
  esac
}

load_node() {
  local nvm_dir="${NVM_DIR:-$HOME/.nvm}"

  if [[ -s "$nvm_dir/nvm.sh" ]]; then
    local shell_opts
    shell_opts=$(set +o)
    # shellcheck disable=SC1090
    . "$nvm_dir/nvm.sh"
    if nvm ls 22 >/dev/null 2>&1; then
      nvm use 22 || die "nvm could not select Node 22."
    fi
    unset npm_config_prefix || true
    eval "$shell_opts"
  fi

  command -v node >/dev/null 2>&1 || die "node is not installed."
  command -v npm >/dev/null 2>&1 || die "npm is not installed."
}

set_macos_markdown_default() {
  local app_path="$1"
  local swift_bin=""

  if command -v swift >/dev/null 2>&1; then
    swift_bin=$(command -v swift)
  elif command -v xcrun >/dev/null 2>&1 && xcrun --find swift >/dev/null 2>&1; then
    swift_bin=$(xcrun --find swift)
  fi

  if [[ -n "$swift_bin" ]]; then
    "$swift_bin" "$root/scripts/macos-set-default.swift" "$app_path" \
      md markdown mdown mkd mkdn mdtxt
    return
  fi

  if command -v duti >/dev/null 2>&1; then
    local ext
    for ext in md markdown mdown mkd mkdn mdtxt; do
      duti -s com.electron.mdp "$ext" all
    done
    duti -s com.electron.mdp net.daringfireball.markdown all || true
    printf 'Markdown files open with mdp.\n'
    return
  fi

  die "mdp is installed, but the Markdown default was not changed. Install the Xcode command line tools or duti, then run ./install.sh again."
}

install_macos() {
  local arch="$1"
  local src="$root/out/mdp-darwin-${arch}/mdp.app"
  local dest="/Applications/mdp.app"
  local lsregister="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"

  [[ -d "$src" ]] || die "Build did not produce $src"

  printf 'Installing %s\n' "$dest"
  if [[ -w /Applications ]]; then
    rm -rf "$dest"
    ditto "$src" "$dest"
  else
    sudo rm -rf "$dest"
    sudo ditto "$src" "$dest"
  fi

  if [[ -x "$lsregister" ]]; then
    "$lsregister" -f "$dest"
  fi

  set_macos_markdown_default "$dest"
  mkdir -p "$HOME/.local/bin"
  cp "$root/scripts/mdp-command.sh" "$HOME/.local/bin/mdp"
  chmod 755 "$HOME/.local/bin/mdp"
  refresh_shell_command "$HOME/.local/bin/mdp"
  printf 'Installed to %s\n' "$dest"
  printf 'Quit mdp if it is open, then launch it again.\n'
}

install_linux() {
  node "$root/scripts/install-linux.js"
  refresh_shell_command "$HOME/.local/bin/mdp"
  printf 'Quit mdp if it is open, then launch it again.\n'
}

# Drop older mdp commands that sit ahead of the installed one on PATH.
refresh_shell_command() {
  local preferred="$1"
  local dir command resolved preferred_resolved
  local IFS=:

  if [[ ! -e "$preferred" && ! -L "$preferred" ]]; then
    printf 'Installed command is missing: %s\n' "$preferred" >&2
    return 0
  fi

  preferred_resolved=$(readlink -f "$preferred")

  for dir in $PATH; do
    [[ -n "$dir" ]] || continue
    command="$dir/mdp"
    if [[ ! -e "$command" && ! -L "$command" ]]; then
      continue
    fi

    resolved=$(readlink -f "$command" 2>/dev/null || true)
    if [[ "$resolved" == "$preferred_resolved" ]]; then
      printf 'Shell command: %s\n' "$command"
      return 0
    fi

    case "$command" in
      "$HOME"/*) ;;
      *)
        printf 'Leaving %s in place. It is ahead of %s on PATH.\n' "$command" "$preferred" >&2
        return 0
        ;;
    esac

    if [[ ! -w "$command" ]]; then
      printf 'Cannot remove %s. It is ahead of %s on PATH.\n' "$command" "$preferred" >&2
      return 0
    fi

    if [[ -L "$command" ]] || grep -q -E 'mdp\.app|share/mdp/mdp|mdp-install-launcher' "$command"; then
      rm -f "$command"
      printf 'Removed %s\n' "$command"
      continue
    fi

    printf 'Leaving %s in place. It is ahead of %s on PATH.\n' "$command" "$preferred" >&2
    return 0
  done

  printf 'Installed command is not on PATH: %s\n' "$preferred" >&2
}

main() {
  local platform arch

  platform=$(host_platform)
  arch=$(host_arch)
  load_node

  printf 'Installing mdp for %s %s\n' "$platform" "$arch"
  npm install
  npm run clean

  export MDP_INTERNAL=1
  [[ -x "$root/node_modules/.bin/electron-forge" ]] || die "electron-forge is not installed."
  "$root/node_modules/.bin/electron-forge" package --platform="$platform" --arch="$arch"

  if [[ "$platform" == "darwin" ]]; then
    install_macos "$arch"
  else
    install_linux
  fi
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
