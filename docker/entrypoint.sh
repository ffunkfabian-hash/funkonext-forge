#!/bin/sh
# Starts the server as the unprivileged user "node".
# Volumes from earlier versions belong to root. They are handed over once, otherwise the server could not open its own database.
set -e

if [ "$(id -u)" = "0" ]; then
  for dir in "$(dirname "$FORGE_DB_PATH")" "$FORGE_STORAGE_DIR" "${FORGE_THUMBNAIL_DIR:-}"; do
    [ -n "$dir" ] || continue
    dir=$(realpath -m "$dir")
    case "$dir" in
      # Never hand over the system or the program itself because of a misplaced setting
      /|/app|/bin|/bin/*|/boot|/boot/*|/dev|/dev/*|/etc|/etc/*|/lib*|/proc|/proc/*|/root|/root/*|/run|/run/*|/sbin|/sbin/*|/sys|/sys/*|/usr|/usr/*|/var|/var/lib|/var/log|/var/run|/var/run/*|/var/cache|/var/tmp|/home|/home/node|/opt|/srv|/media|/mnt|/tmp|/app/node_modules*|/app/apps*|/app/packages*|/app/docker*|/app/scripts*)
        echo "[start] $dir ist kein eigener Datenordner, die Rechte dort bleiben unverändert." >&2
        continue
        ;;
    esac
    mkdir -p "$dir"
    find "$dir" -xdev ! -user node -exec chown -h node:node {} + \
      || echo "[start] Die Rechte in $dir ließen sich nicht vollständig anpassen." >&2
  done
  export HOME=/home/node
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs "$@"
fi

exec "$@"
