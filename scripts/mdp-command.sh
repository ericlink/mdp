#!/bin/bash
# mdp-install-launcher
# Launches the mdp app installed by install.sh.

if [[ "$(uname -s)" == Darwin ]]; then
  app="/Applications/mdp.app/Contents/MacOS/mdp"
else
  app="${XDG_DATA_HOME:-$HOME/.local/share}/mdp/mdp"
fi

if [[ ! -x "$app" ]]; then
  printf 'mdp is not installed at %s\n' "$app" >&2
  exit 1
fi

# A terminal should get its prompt back. Desktop launches have no tty and
# should stay attached to the app process.
if [[ -t 1 ]]; then
  "$app" "$@" &
  exit 0
fi

exec "$app" "$@"
