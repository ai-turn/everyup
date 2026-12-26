#!/bin/sh
# Connects a Linux server without Docker to EveryUp: installs the official OpenTelemetry Collector
# package (otelcol-contrib), adds one configuration file of its own and starts the systemd service.
#
#   { echo "EVERYUP_API_KEY='<key>'"; curl -fsSL <url>/api/v1/collector/install.sh; } | sudo sh -s -- <url>
#
# With "logs <app-id> <file or systemd service>..." after the address, it sends those logs to one app
# instead of the server's infrastructure metrics. Both can run on one server, for any number of apps.
#
# The key arrives on standard input in front of this script, never as an argument, so it does not end
# up in sudo logs or the process list. Running the command again gives the same result.
set -eu
umask 077

# The pinned release. Update the version, the checksums (GitHub release asset digests) and
# COLLECTOR_VERSION in the web frontend together.
version=0.167.0
checksum() {
  case "$1" in
    amd64.deb) echo 2e4ef4cf8de3249834de36409ea2b58b0acc77910630a1bbc6a60f89ef92f943 ;;
    amd64.rpm) echo 44c166e5bca53bbee80066d3b58d7b6896b431e44ed81cc60ae0a770a35bc9e7 ;;
    arm64.deb) echo ad0588e2234122f28447cf8c7c536e618f88b06140fbe7b815cefad452a7b598 ;;
    arm64.rpm) echo 764ca7ccde6c1e6fae5aa8ece953bdaaa17f6b7b8b78b8bafe432e2293c5e827 ;;
  esac
}

service=otelcol-contrib
conf_dir=/etc/otelcol-contrib
options_file=$conf_dir/otelcol-contrib.conf
example_config=$conf_dir/config.yaml
# How far each log was read, and lines EveryUp has not accepted yet.
state_dir=/var/lib/otelcol-contrib/everyup
# Access rules on log folders, put back at every boot.
tmpfiles_dir=/etc/tmpfiles.d
merge_lists=--feature-gates=confmap.enableMergeAppendOption
app=
target=$conf_dir/everyup.yaml
folder_rules=
groups_added=
work=
changed=false
had_options=false
was_active=false

say() { printf '%s\n' "$*"; }
die() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

check_input() {
  case "$base_url" in
    http://?* | https://?*) ;;
    *) die "The EveryUp address must start with http:// or https://" ;;
  esac
  # Both values are written into YAML, where the Collector also expands $.
  case "$base_url" in *[!][A-Za-z0-9._~:/%-]*) die "The EveryUp address has characters that are not allowed: $base_url" ;; esac
  case "${EVERYUP_API_KEY:-}" in
    '' | *[!A-Za-z0-9._-]*) die "The API key is missing. Copy the whole command from EveryUp and paste it again." ;;
  esac
  case "$app" in *[!A-Za-z0-9-]*) die "The app ID has characters that are not allowed: $app" ;; esac
}

is_file() { case "$1" in /*) ;; *) return 1 ;; esac; }

# A mistyped path or service would otherwise look connected and send nothing.
check_source() {
  case "$1" in *[[:cntrl:]]*) die "A log file path cannot have control characters." ;; esac
  if is_file "$1"; then
    [ -n "$(matching_files "$1")" ] || die "No file matches $1. Check the path. If the app has not written its log yet, start it first."
  else
    case "$1" in '' | -* | *[!A-Za-z0-9:_.@\\-]*) die "Not a full file path or a systemd service: $1" ;; esac
    systemctl cat "$1" >/dev/null 2>&1 || die "This server has no systemd service named $1. For a log file, use the full path that starts with /."
  fi
}

# The files a path stands for, one per line. Spaces in it are part of the name; * and ? are wildcards.
matching_files() (
  IFS=
  # shellcheck disable=SC2086 # wildcards expand here
  for file in $1; do if [ -f "$file" ]; then printf '%s\n' "$file"; fi; done
)

check_host() {
  [ "$(uname -s)" = Linux ] || die "This command is for Linux servers."
  [ "$(id -u)" -eq 0 ] || die "Run this command with sudo."
  [ -d /run/systemd/system ] || die "systemd is not running on this server. Choose Docker in EveryUp instead."
  case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) die "There is no package for this CPU: $(uname -m)" ;;
  esac
  if [ -f /etc/debian_version ] && command -v dpkg >/dev/null 2>&1; then
    format=deb
  elif command -v rpm >/dev/null 2>&1; then
    format=rpm
  else
    die "This server uses neither deb nor rpm packages. Choose Docker in EveryUp instead."
  fi
}

# Version of the installed package, or nothing.
package_version() {
  if [ "$format" = deb ]; then
    # shellcheck disable=SC2016 # dpkg-query fields, not shell variables
    dpkg-query -W -f='${db:Status-Status} ${Version}' "$service" 2>/dev/null | sed -n 's/^installed //p'
  elif rpm -q "$service" >/dev/null 2>&1; then
    rpm -q --qf '%{VERSION}' "$service"
  fi
}

is_older() {
  [ "$1" != "$version" ] && [ "$(printf '%s\n%s\n' "$1" "$version" | sort -V | head -n 1)" = "$1" ]
}

install_package() {
  command -v curl >/dev/null 2>&1 || die "curl is required."
  file=${service}_${version}_linux_$arch.$format
  url=https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v$version/$file
  say "Downloading $file (about 115 MB)..."
  curl -fL# --retry 2 -o "$work/$file" "$url" ||
    die "Could not download $url. If this server cannot reach the internet, copy that file here, install it, and run this command again."
  printf '%s  %s\n' "$(checksum "$arch.$format")" "$work/$file" | sha256sum -c - >/dev/null 2>&1 ||
    die "The downloaded package does not match its checksum. Nothing was installed."
  if [ "$format" = deb ]; then
    (umask 022 && dpkg --force-confold -i "$work/$file") || die "dpkg could not install the package. See its message above."
  else
    (umask 022 && rpm -U "$work/$file") || die "rpm could not install the package. See its message above."
  fi
}

# True while the package's example config.yaml is untouched. It opens ports on every interface and
# exports nowhere, so EveryUp does not run it. A file someone edited is theirs and stays in use.
example_untouched() {
  [ -f "$example_config" ] || return 0
  if [ "$format" = deb ]; then
    # shellcheck disable=SC2016 # dpkg-query field, not a shell variable
    packaged=$(dpkg-query -W -f='${Conffiles}\n' "$service" 2>/dev/null | awk -v f="$example_config" '$1 == f { print $2 }')
    [ "$packaged" = "$(md5sum <"$example_config" | cut -d' ' -f1)" ]
  else
    if rpm -V "$service" 2>/dev/null | grep -q "^..5.* $example_config\$"; then return 1; fi
  fi
}

# The service's current options without the files EveryUp adds: what this server ran before.
other_options() {
  [ -f "$options_file" ] || return 0
  set -f
  value_of=
  others=
  for option in $(sed -n 's/^[[:space:]]*OTELCOL_OPTIONS=//p' "$options_file" | tail -n 1 | sed "s/^[\"']//; s/[\"'][[:space:]]*\$//"); do
    if [ -n "$value_of" ]; then
      option=--config=$option
      value_of=
    elif [ "$option" = --config ]; then
      value_of=1
      continue
    fi
    case "$option" in
      --config="$conf_dir"/everyup*.yaml) continue ;;
      --config="$example_config" | --config=file:"$example_config") if example_untouched; then continue; fi ;;
    esac
    others="$others $option"
  done
  set +f
  printf '%s' "${others# }"
}

write_options() {
  new_file=true
  : >"$work/options"
  if [ -f "$options_file" ]; then
    new_file=false
    grep -v '^[[:space:]]*OTELCOL_OPTIONS=' "$options_file" >"$work/options" || true
  fi
  printf 'OTELCOL_OPTIONS="%s"\n' "$1" >>"$work/options"
  cat "$work/options" >"$options_file"
  if [ "$new_file" = true ]; then chmod 644 "$options_file"; fi
}

# Only this file holds the key: root writes it and the service's group reads it.
protect() {
  chown "root:$service" "$1"
  chmod 640 "$1"
}

own_metrics_off() {
  if [ -n "$others" ]; then return; fi
  cat <<'YAML'
  # The Collector's own metrics page (port 8888) stays off. Remove this block if you need it.
  telemetry:
    metrics:
      level: none
YAML
}

write_infrastructure() {
  {
    cat <<YAML
# Written by the EveryUp install command. Running the command again replaces this file.
receivers:
  host_metrics/everyup:
    collection_interval: 30s
    scrapers:
      cpu:
        metrics:
          system.cpu.utilization:
            enabled: true
      load:
      memory:
      paging:
      filesystem:
        # Read-only images are always 100% full.
        exclude_fs_types:
          match_type: strict
          fs_types: [squashfs, iso9660, erofs, udf]
      network:
  # Which network interfaces are hardware and which stand on another one, so that EveryUp counts the
  # traffic of a bond, bridge or VLAN once.
  file_stats/everyup:
    include: '/sys/class/net/*/{device,master,master/device,bridge,tun_flags,lower_*}'
    collection_interval: 30s
    resource_attributes:
      file.path:
        enabled: true
    metrics:
      file.size:
        enabled: false
exporters:
  otlp_http/everyup:
    endpoint: "$base_url/api/v1/otlp"
    headers:
      Authorization: "Bearer $EVERYUP_API_KEY"
service:
  pipelines:
    metrics/everyup:
      receivers: [host_metrics/everyup, file_stats/everyup]
      exporters: [otlp_http/everyup]
YAML
    own_metrics_off
  } >"$target"
  protect "$target"
}

# A YAML string that stands for exactly this text. The Collector expands $ in it.
yaml_string() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/''/g; s/\\$/\$\$/g")"; }

# One app's logs. Every such file repeats the same storage, which the Collector merges into one.
#
# After a power cut a log file can be shorter than what was already read. on_truncate: read_new goes on
# from its end, without the lines of the first seconds after the boot; read_whole_file would send the
# whole file again. The place in a file is synced to disk on
# every write, or up to 30 seconds of lines would be sent twice. The journal's place is saved for every
# line, which is too often to sync. A state file that is damaged anyway is replaced, not fatal.
write_logs() {
  files="" units="" receivers="" storage=file_storage/everyup-journal
  for source; do
    if is_file "$source"; then files="$files
      - $(yaml_string "$source")
      - $(yaml_string "$source{.,-}[0-9]*")"; else units="$units
      - $(yaml_string "$source")"; fi
  done
  {
    cat <<YAML
# Written by the EveryUp install command. Running the command again replaces this file.
extensions:
  file_storage/everyup:
    directory: $state_dir
    fsync: true
    recreate: true
  file_storage/everyup-journal:
    directory: $state_dir
    recreate: true
receivers:
YAML
    if [ -n "$files" ]; then
      storage=file_storage/everyup
      receivers=file_log/everyup-$app
      cat <<YAML
  file_log/everyup-$app:
    # The second path is the rotated file, app.log.1 or app.log-20270101. An app writes its last
    # lines there after the rename. Lines read under the first name are not sent again.
    include:$files
    exclude: ['**/*.gz', '**/*.xz', '**/*.bz2', '**/*.zst', '**/*.zip']
    on_truncate: read_new
    # Every read that finds new lines saves the place, so this is also how often it is synced to disk.
    poll_interval: 1s
    storage: file_storage/everyup
    retry_on_failure:
      enabled: true
      max_elapsed_time: 0
YAML
    fi
    if [ -n "$units" ]; then
      receivers="${receivers:+$receivers, }journald/everyup-$app"
      cat <<YAML
  journald/everyup-$app:
    units:$units
    priority: debug
    all: true
    convert_message_bytes: true
    convert_to_semantic_conventions: true
    operators:
      # The journal repeats about 20 fields on every line, the full command line among them.
      - type: retain
        fields:
          - body
          - attributes["syslog.identifier"]
          - attributes["journald._SYSTEMD_UNIT"]
          - attributes["journald._TRANSPORT"]
          - resource["host.name"]
          - resource["process.pid"]
    storage: file_storage/everyup-journal
    retry_on_failure:
      enabled: true
      max_elapsed_time: 0
YAML
    fi
    cat <<YAML
exporters:
  otlp_http/everyup-$app:
    endpoint: "$base_url/api/v1/otlp"
    headers:
      Authorization: "Bearer $EVERYUP_API_KEY"
    # While EveryUp is unreachable, lines wait on disk and reading pauses.
    retry_on_failure:
      max_elapsed_time: 0
    sending_queue:
      storage: $storage
      batch:
        flush_timeout: 1s
        sizer: bytes
        min_size: 1000000
        max_size: 3000000
service:
  extensions: [file_storage/everyup, file_storage/everyup-journal]
  pipelines:
    logs/everyup-$app:
      receivers: [$receivers]
      exporters: [otlp_http/everyup-$app]
YAML
    own_metrics_off
  } >"$target"
  protect "$target"
}

join_group() {
  case " $(id -nG "$service") " in *" $1 "*) return 0 ;; esac
  usermod -aG "$1" "$service"
  groups_added="$groups_added $1"
  say "Added the $service user to the $1 group so it can read these logs."
}

# Those of the given files that the service's user cannot open, or cannot find through a wildcard.
unreadable() {
  # shellcheck disable=SC2016 # expanded by the inner shell
  runuser -u "$service" -- /bin/sh -c 'for f; do if ! [ -r "$f" ] || ! [ -r "${f%/*}/" ]; then printf "%s\n" "$f"; fi; done' sh "$@"
}

# Lets the service's user read the logs and nothing else: the group Debian has for logs where that is
# enough, otherwise an access rule on that log folder, which files made after a rotation inherit.
allow_reading() {
  if ! is_file "$1"; then
    join_group systemd-journal
    return
  fi
  matched=$(matching_files "$1")
  IFS='
'
  set -f
  # shellcheck disable=SC2086 # one file per line
  set -- $matched
  set +f
  blocked=$(unreadable "$@")
  if [ -n "$blocked" ] && [ "$(stat -c %G "$1")" = adm ]; then
    unset IFS
    join_group adm
    blocked=$(unreadable "$@")
  fi
  if [ -n "$blocked" ] && command -v setfacl >/dev/null 2>&1; then
    folder=${1%/*}
    getfacl -p "$folder" "$@" >>"$work/acl" 2>/dev/null
    if setfacl -m "u:$service:rX" "$folder" "$@" 2>/dev/null && setfacl -d -m "u:$service:rX" "$folder" 2>/dev/null; then
      say "Let the $service user read the log files in $folder."
    fi
    blocked=$(unreadable "$@")
  fi
  unset IFS
  [ -z "$blocked" ] || die "The Collector cannot read these files. Let the $service user read them and open their folder, then run this command again:
$blocked"
}

# Many packages (nginx, httpd and mariadb on RHEL among them) have systemd-tmpfiles reset the mode of their
# log folder at every boot, which switches the access rule off. This has it put the rule back, mask included.
keep_reading() {
  : >"$work/tmpfiles"
  if command -v getfacl >/dev/null 2>&1; then
    for source; do
      if is_file "$source" && getfacl -cp "${source%/*}" 2>/dev/null | grep -q "^user:$service:"; then
        printf 'a+ "%s" - - - - u:%s:r-x,m::r-x\n' "$(printf '%s' "${source%/*}" | sed 's/[\\"]/\\&/g; s/%/%%/g')" "$service"
      fi
    done | sort -u >"$work/tmpfiles"
  fi
  if [ -s "$work/tmpfiles" ]; then
    install -D -m 644 "$work/tmpfiles" "$folder_rules"
  else
    rm -f "$folder_rules"
  fi
}

# Validates as the service runs: same user, same environment file. The output comes through a pipe:
# SELinux does not let systemd-run hand a file in /tmp to the service.
validate() {
  # shellcheck disable=SC2016 # expanded by the inner shell from the environment file
  rejection=$(systemd-run --quiet --collect --wait --pipe -p "User=$service" -p "EnvironmentFile=$options_file" \
    /bin/sh -c 'exec /usr/bin/otelcol-contrib validate $OTELCOL_OPTIONS' 2>&1)
}

# The unit restarts itself after a crash, so "active" once proves little: the same process must stay up.
start_service() {
  systemctl reset-failed "$service" 2>/dev/null || true
  systemctl enable --quiet "$service" || return 1
  systemctl restart "$service" || return 1
  sleep 2
  pid=$(systemctl show -p MainPID "$service")
  sleep 4
  systemctl is-active --quiet "$service" && [ "$(systemctl show -p MainPID "$service")" = "$pid" ]
}

save_previous() {
  mkdir "$work/previous"
  if [ -d "$conf_dir" ]; then
    find "$conf_dir" -maxdepth 1 -name 'everyup*.yaml' -exec cp -p {} "$work/previous/" \;
  fi
  if [ -f "$options_file" ]; then
    had_options=true
    cp -p "$options_file" "$work/options.previous"
  fi
  if [ -f "$folder_rules" ]; then cp -p "$folder_rules" "$work/tmpfiles.previous"; fi
  if systemctl is-active --quiet "$service"; then was_active=true; fi
}

# shellcheck disable=SC2329 # called by finish
restore_previous() {
  rm -f "$conf_dir"/everyup*.yaml
  find "$work/previous" -name '*.yaml' -exec cp -p {} "$conf_dir/" \;
  if [ "$had_options" = true ]; then cat "$work/options.previous" >"$options_file"; fi
  if [ -f "$work/acl" ]; then setfacl --restore="$work/acl" || true; fi
  if [ -n "$folder_rules" ]; then rm -f "$folder_rules"; fi
  if [ -f "$work/tmpfiles.previous" ]; then cp -p "$work/tmpfiles.previous" "$folder_rules"; fi
  for group in $groups_added; do gpasswd -d "$service" "$group" >/dev/null || true; done
  systemctl reset-failed "$service" 2>/dev/null || true
  if [ "$was_active" = true ]; then
    systemctl restart "$service" || true
    printf '%s\n' "The configuration this server used before is back in place and running." >&2
  else
    systemctl disable --now --quiet "$service" 2>/dev/null || true
    printf '%s\n' "The change was undone and the service is off, as before." >&2
  fi
}

# Runs on every exit, including Ctrl+C: a half-made change never stays.
# shellcheck disable=SC2329 # called by the traps in main
finish() {
  status=$?
  trap - EXIT INT TERM
  if [ "$changed" = true ]; then restore_previous; fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
  exit "$status"
}

main() {
  usage="Usage: install.sh <everyup-url> [logs <app-id> <file or systemd service>...]"
  [ "$#" -ge 1 ] || die "$usage"
  base_url=${1%/}
  if [ "$#" -gt 1 ]; then
    [ "$2" = logs ] && [ "$#" -ge 4 ] && [ -n "$3" ] || die "$usage"
    app=$3
    target=$conf_dir/everyup-logs-$app.yaml
    folder_rules=$tmpfiles_dir/everyup-logs-$app.conf
    shift 3
  fi
  check_input
  check_host
  if [ -n "$app" ]; then for source; do check_source "$source"; done; fi

  trap finish EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  work=$(mktemp -d)
  save_previous

  installed=$(package_version)
  if [ -z "$installed" ]; then
    if systemctl cat "$service" >/dev/null 2>&1; then
      die "This server already has an $service service that did not come from the package. Add EveryUp's settings to it by hand: choose Docker in EveryUp to see them."
    fi
    changed=true
    # The package starts the service while it installs. This keeps it off the example config.
    install -d -m 755 "$conf_dir"
    if [ ! -f "$options_file" ]; then write_options "--config=$target"; fi
    install_package
  elif is_older "$installed"; then
    if [ -z "$(other_options)" ]; then
      changed=true
      install_package
    else
      say "Keeping $service $installed, which this server already uses."
    fi
  fi
  case "$(systemctl show -p ExecStart "$service")" in
    *OTELCOL_OPTIONS*) ;;
    *) die "The $service service on this server does not read $options_file. Add --config=$target to its ExecStart by hand." ;;
  esac

  others=$(other_options)
  changed=true
  options=$others
  if [ -n "$app" ]; then
    for source; do allow_reading "$source"; done
    keep_reading "$@"
    install -d -m 700 -o "$service" -g "$service" "${state_dir%/*}" "$state_dir"
    write_logs "$@"
    # The list of extensions is the one thing the Collector replaces instead of merging.
    case " $others " in "  " | *" $merge_lists "*) ;; *) options="$others $merge_lists" ;; esac
  else
    write_infrastructure
  fi
  for file in "$conf_dir"/everyup*.yaml; do options="$options --config=$file"; done
  write_options "${options# }"

  if ! validate; then
    # Once, and without the lists of every known component.
    printf '%s\n' "$rejection" | sed '/^[0-9]\{4\}\/.* run finished with error/,$d; s/ (valid values: \[[^]]*\])//' >&2
    die "The Collector ($(package_version)) rejected the configuration, so it was not applied. EveryUp uses version $version."
  fi
  if ! start_service; then
    journalctl -u "$service" -n 20 --no-pager -o cat >&2 || true
    die "The Collector did not stay running, so the change was not applied."
  fi
  changed=false

  say ""
  if [ -n "$app" ]; then
    say "Done. New log lines go to $base_url and keep doing so after a reboot."
  else
    say "Done. This server now reports to $base_url and keeps doing so after a reboot."
  fi
  if [ -n "$others" ]; then say "Your own Collector configuration is unchanged and still running."; fi
  say "Settings: $target"
  say "Status:   systemctl status $service"
}

# One command at the very end: a cut-off download runs nothing. Children must not read the script from stdin.
main "$@" </dev/null
exit
