#!/bin/sh
# Sends EveryUp the programs of a Linux server without Docker, with their versions: the system, the kernel,
# every installed package, and Java, Tomcat, Node.js, nginx and Apache that run without being a package.
#
#   echo <key> | sh versions.sh install <url>    run by install.sh: installs this file and a systemd timer
#   sh versions.sh                               run by that timer: sends the whole list once
#
# It runs as root, so it never starts a program it finds. It reads their files, with the rights of the user who
# runs the program, because that user may have put anything there. Command lines are only searched for Tomcat's
# folder; neither they nor environment variables are sent.
set -eu
umask 077
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin

root=
program=$root/opt/everyup/versions.sh
settings=$root/etc/everyup/versions.conf
units_dir=$root/etc/systemd/system
name=everyup-versions
work=
changed=false

die() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

item() { printf '%s\t%s\t%s\n' "$1" "$2" "$3"; }

list_system() (
  set +u
  for file in "$root/etc/os-release" "$root/usr/lib/os-release"; do
    # shellcheck disable=SC1090,SC2153 # it sets NAME, ID and VERSION
    if [ -r "$file" ]; then . "$file"; break; fi
  done
  # VERSION has the point release that VERSION_ID leaves out, except on Debian.
  release=${VERSION%% *}
  case "$release" in [0-9]*) ;; *) release=$VERSION_ID ;; esac
  if [ "$ID" = debian ]; then
    case "$(cat "$root/etc/debian_version")" in [0-9]*) release=$(cat "$root/etc/debian_version") ;; esac
  fi
  item os "$NAME" "$release"
  item kernel 'Linux kernel' "$(uname -r)"
)

# The same names and versions as the Docker Collector sends (agent/internal/inventory).
list_packages() {
  : >"$work/packages"
  if command -v dpkg-query >/dev/null 2>&1; then
    # shellcheck disable=SC2016 # dpkg-query fields, not shell variables
    dpkg-query -W -f='${db:Status-Status}\tpackage\t${Package}\t${Version}\t${source:Package}\n' >"$work/dpkg" || true
    sed -n 's/^installed\t//p' "$work/dpkg" >>"$work/packages"
  fi
  if command -v rpm >/dev/null 2>&1; then
    rpm -qa --qf 'package\t%{NAME}\t%{VERSION}-%{RELEASE}\t%{SOURCERPM}\n' >>"$work/packages" || true
  fi
  if [ -s "$work/packages" ]; then cat "$work/packages"; else item unread packages ''; fi
}

# Runs a command with the rights of the process's own user and none of this script's environment.
as_user_of() {
  user=$(stat -c %u "$1") group=$(stat -c %g "$1")
  shift
  setpriv --reuid="$user" --regid="$group" --clear-groups env -i "PATH=$PATH" LC_ALL=C timeout 60 "$@" 2>/dev/null || true
}

# The packages of the system name these themselves.
packaged() {
  file=$(readlink -f "$1") || return 1
  dpkg-query -S "$file" >/dev/null 2>&1 || rpm -qf "$file" >/dev/null 2>&1
}

# program <name> <what was read>: a program without a version is listed too, so that nobody takes it for absent.
program() {
  version=$(printf '%s\n' "$2" | head -n 1 | sed 's/[^0-9A-Za-z.+_-].*//')
  case "$version" in [0-9]*) ;; *) version= ;; esac
  item program "$1" "$version"
}

list_running() {
  here=$(stat -L -c %d:%i /)
  seen='|'
  find /proc -maxdepth 2 -path '/proc/[0-9]*/exe' -printf '%h\t%l\n' 2>/dev/null | while IFS="$(printf '\t')" read -r process exe; do
    exe=${exe% (deleted)}
    case "${exe##*/}" in java | node | nodejs | nginx | httpd | apache2) ;; *) continue ;; esac
    # A container's files are not the server's.
    [ "$(stat -L -c %d:%i "$process/root" 2>/dev/null)" = "$here" ] || continue

    if [ "${exe##*/}" = java ]; then
      tomcat=$(tr '\0' '\n' <"$process/cmdline" 2>/dev/null | sed -n 's/^-Dcatalina\.home=//p' | head -n 1)
      if [ -n "$tomcat" ] && ! packaged "$tomcat/lib/catalina.jar"; then
        found=$(as_user_of "$process" sed -n 's/^ *Apache Tomcat Version  *\([0-9]\)/\1/p' "$tomcat/RELEASE-NOTES")
        if [ -z "$found" ] && command -v unzip >/dev/null 2>&1; then
          found=$(as_user_of "$process" unzip -p "$tomcat/lib/catalina.jar" org/apache/catalina/util/ServerInfo.properties |
            sed -n 's/^server\.info=Apache Tomcat\///p')
        fi
        program tomcat "$found"
      fi
    fi

    # Once per file. The first process is nginx's or Apache's own, started before its workers.
    case "$seen" in *"|$exe|"*) continue ;; esac
    seen="$seen$exe|"
    if packaged "$exe"; then continue; fi
    case "${exe##*/}" in
      java)
        home=${exe%/bin/java}
        # Java 8 runs from the jre folder of a JDK.
        release=$(as_user_of "$process" cat "$home/release" "${home%/jre}/release" | head -c 100000 |
          sed -n 's/^JAVA_\(RUNTIME_\)\{0,1\}VERSION="\([^"]*\)".*/\1 \2/p' | sort -r | head -n 1)
        program java "${release##* }"
        ;;
      node | nodejs) program node "$(as_user_of "$process" grep -aom1 'node-v[0-9][0-9.]*[0-9]' "$exe" | head -n 1 | sed 's/^node-v//')" ;;
      nginx) program nginx "$(as_user_of "$process" grep -aom1 'nginx/[0-9][0-9.]*' "$exe" | head -n 1 | sed 's/^nginx.//')" ;;
      httpd | apache2) program httpd "$(as_user_of "$process" grep -aom1 'Apache/[0-9][0-9.]*' "$exe" | head -n 1 | sed 's/^Apache.//')" ;;
    esac
  done | sort -u
}

send() {
  { list_system; list_packages; list_running; } >"$work/list"
  # The address and the key come from the file, so the key is not in the process list.
  curl -sS --fail --retry 3 --max-time 120 -K "$settings" -H 'Content-Type: text/plain' --data-binary "@$work/list" -o /dev/null
}

# put <file> <mode>: writes standard input. A file made here gets the folder's SELinux label; one that is copied from
# the temporary folder can keep its own, and then systemd may not read it.
put() {
  cat >"$1"
  chmod "$2" "$1"
}

files() { printf '%s\n' "$program" "$settings" "$units_dir/$name.service" "$units_dir/$name.timer"; }

install_timer() {
  base_url=$1
  IFS= read -r key || true
  case "$base_url" in http://?* | https://?*) ;; *) die "The EveryUp address must start with http:// or https://" ;; esac
  case "$base_url$key" in *[!][A-Za-z0-9._~:/%-]*) die "The address or the API key has characters that are not allowed." ;; esac
  [ -n "$key" ] || die "The API key is missing."
  command -v curl >/dev/null 2>&1 || die "curl is required."

  files | while read -r file; do if [ -f "$file" ]; then cp -p "$file" "$work/${file##*/}.previous"; fi; done
  changed=true
  # Everyone may look into these folders, and only root can change them.
  install -d -m 755 "${program%/*}" "${settings%/*}"
  put "$program" 755 <"$0"
  printf '# Written by the EveryUp install command. It holds the API key.\nurl = "%s/api/v1/inventory"\nheader = "Authorization: Bearer %s"\n' "$base_url" "$key" | put "$settings" 600
  put "$units_dir/$name.service" 644 <<UNIT
# Written by the EveryUp install command.
[Unit]
Description=Send the versions of installed programs to EveryUp
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/sh $program
# A proxy set there for the Collector applies here too.
EnvironmentFile=-/etc/otelcol-contrib/otelcol-contrib.conf
Nice=19
IOSchedulingClass=idle
TimeoutStartSec=10min
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=read-only
UNIT
  # Less than an hour, so that an update shows within one.
  put "$units_dir/$name.timer" 644 <<UNIT
# Written by the EveryUp install command.
[Unit]
Description=Send the versions of installed programs to EveryUp

[Timer]
OnBootSec=2min
OnUnitActiveSec=50min

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  since=$(date +%s)
  if ! systemctl start "$name.service"; then
    journalctl -u "$name.service" --since "@$since" -n 20 --no-pager -o cat >&2 || true
    die "The first list could not be sent."
  fi
  systemctl enable --quiet "$name.timer"
  systemctl restart "$name.timer"
  changed=false
}

# shellcheck disable=SC2329 # called by the traps
finish() {
  status=$?
  trap - EXIT INT TERM
  if [ "$changed" = true ]; then
    [ -f "$work/$name.timer.previous" ] || systemctl disable --now --quiet "$name.timer" 2>/dev/null || true
    files | while read -r file; do
      if [ -f "$work/${file##*/}.previous" ]; then cp -p "$work/${file##*/}.previous" "$file"; else rm -f "$file"; fi
    done
    systemctl daemon-reload || true
    systemctl reset-failed "$name.service" 2>/dev/null || true
    rmdir "${program%/*}" "${settings%/*}" 2>/dev/null || true
  fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
  exit "$status"
}

trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
work=$(mktemp -d)
case "$#${1:-}" in
  2install) install_timer "$2" ;;
  0) send ;;
  *) die "Usage: versions.sh [install <everyup-url>]" ;;
esac
