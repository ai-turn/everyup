#!/bin/sh
# Connects a Linux server without Docker to EveryUp: installs the official OpenTelemetry Collector
# package (otelcol-contrib), adds one configuration file of its own and starts the systemd service.
#
#   { echo "EVERYUP_API_KEY='<key>'"; curl -fsSL <url>/api/v1/collector/install.sh; } | sudo sh -s -- <url>
#
# With "logs <app-id> <file or systemd service>..." after the address, it sends those logs to one app
# instead of the server's infrastructure metrics. Both can run on one server, for any number of apps.
#
# With "app <app-id> <node|python|java|dotnet|go> <systemd service> <app name> <data types>" it installs no
# Collector: it makes a running service send its own data (traces,logs,metrics) and restarts it once. With
# "signals <app-id> <data types>" it changes what that service sends.
#
# With "auto <app-id> <systemd service> <app name> <data types>" it collects a service's requests (traces) from
# outside with eBPF, and its journal (logs). The service is not changed or restarted. "remove <systemd service>"
# ends that.
#
# With "db <db-id> <mysql|mariadb|postgresql|sqlserver|redis|oracle|mongodb|elasticsearch> [<host>[:<port>]]" it adds a database to the Collector that is
# already here: the one on this server, or one that this server reaches. It makes an account that reads statistics
# and never changes the database's settings or restarts it. "remove-db <db-id>" ends that.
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
# Apps: the environment of each connected service, and OpenTelemetry for its language.
apps_dir=/etc/everyup/apps
agents_dir=/opt/everyup
units_dir=/etc/systemd/system
java_version=2.34.0
java_checksum=da44154cea128257779c8a782b9651fd7c0c6aa177cd3810f9a867ac8509555d
undo=restore_previous
target=$conf_dir/everyup.yaml
folder_rules=
groups_added=
work=
stage=
mode=infrastructure
# Apps whose requests are collected from outside: config.yml, and in apps/ one file per app with the lines
# service, app name and ports.
observer=everyup-ebpf
observer_dir=/etc/everyup/ebpf
observer_program=/usr/local/bin/everyup-obi
btf_file=/sys/kernel/btf/vmlinux
proc_dir=/proc
cgroup_dir=/sys/fs/cgroup
changed=false
had_options=false
was_active=false
db_created=false
db_written=false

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
  case "$mode" in signals | remove | db | remove-db) ;; *) case "${EVERYUP_API_KEY:-}" in
    '' | *[!A-Za-z0-9._-]*) die "The API key is missing. Copy the whole command from EveryUp and paste it again." ;;
  esac ;; esac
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
    # Its lines can hold a query with its values, see leave_out_own_log.
    case "$1" in "$service" | "$service.service") die "The log of the Collector itself is not sent to EveryUp. Read it with: journalctl -u $service" ;; esac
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

# While a SQL Server is read, the Collector also gets GOGC=50. Every minute it reads the execution plans of the queries,
# and with Go's default the room they need for a moment stays taken: 15 to 19 MB. A GOGC of the server's own stays.
# ponytail: exactly GOGC=50 counts as ours and goes with the last SQL Server.
write_options() {
  new_file=true
  : >"$work/options"
  if [ -f "$options_file" ]; then
    new_file=false
    grep -v -e '^[[:space:]]*OTELCOL_OPTIONS=' -e '^GOGC=50$' "$options_file" >"$work/options" || true
  fi
  if grep -qs '^  sql_server/' "$conf_dir"/everyup-db-*.yaml && ! grep -q '^[[:space:]]*GOGC=' "$work/options"; then
    echo GOGC=50 >>"$work/options"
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
storage_yaml() {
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
YAML
}

write_logs() {
  files="" units="" receivers="" storage=file_storage/everyup-journal
  for source; do
    if is_file "$source"; then files="$files
      - $(yaml_string "$source")
      - $(yaml_string "$source{.,-}[0-9]*")"; else units="$units
      - $(yaml_string "$source")"; fi
  done
  {
    storage_yaml
    echo receivers:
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
$(own_log_filter)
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
      # The line keep_journal_place writes.
      - type: filter
        expr: 'attributes["syslog.identifier"] == "everyup-install"'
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

# Until a first line is read, the Collector has no place in the journal and starts at its end each time. It also
# starts one journal per second, so after a restart the first lines of a quiet app would be lost. This writes a
# line in the name of the service, which EveryUp does not store, until the Collector has saved a place.
keep_journal_place() {
  for source; do if ! is_file "$source"; then break; fi; done
  if is_file "$source"; then return; fi
  case "$source" in *.service | *.socket | *.timer | *.mount | *.path | *.scope | *.slice | *.target) ;; *) source=$source.service ;; esac
  waited=0
  until grep -qs lastReadCursor "$state_dir/receiver_journald_everyup-$app"; do
    if [ "$waited" -ge 120 ]; then
      say "The Collector has not read the journal of $source yet. Lines written right after a restart can be missing until it has."
      return
    fi
    printf 'MESSAGE=EveryUp now reads this log.\nPRIORITY=6\nSYSLOG_IDENTIFIER=everyup-install\nOBJECT_SYSTEMD_UNIT=%s\n' "$source" | logger --journald || true
    waited=$((waited + 1))
    sleep 1
  done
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

# ---- Apps that run as a systemd service ----

show() { systemctl show -p "$1" "$unit" | cut -d= -f2-; }

language_name() {
  case "$1" in
    node) echo Node.js ;;
    python) echo Python ;;
    java) echo Java ;;
    dotnet) echo .NET ;;
    go) echo Go ;;
  esac
}

# Every process of the service, the main one first.
service_processes() {
  group=$(show ControlGroup)
  {
    show MainPID
    if [ -n "$group" ]; then
      for root in "$cgroup_dir" "$cgroup_dir/systemd"; do
        if [ -d "$root$group" ]; then find "$root$group" -name cgroup.procs -exec cat {} +; fi
      done
    fi
  } | awk '$0 > 0 && !seen[$0]++'
}

process_language() {
  exe=$(readlink "$proc_dir/$1/exe") || return 0
  exe=${exe% (deleted)}
  case "$exe" in
    */node | */nodejs) echo node ;;
    */python | */python[23]*) echo python ;;
    *)
      if grep -q '/libjvm\.so' "$proc_dir/$1/maps" 2>/dev/null; then
        echo java
      elif grep -q '/libcoreclr\.so' "$proc_dir/$1/maps" 2>/dev/null; then
        echo dotnet
      elif grep -aq ' Go buildinf:' "$proc_dir/$1/exe" 2>/dev/null; then
        echo go
      fi
      ;;
  esac
}

# Sets app_pid to the process that runs the chosen language: a service may start it through a shell or npm.
# Otherwise sets other_language to one that does run here.
find_app() {
  app_pid=
  other_language=
  for pid in $(service_processes); do
    runs=$(process_language "$pid")
    if [ "$runs" = "$language" ]; then
      app_pid=$pid
      return 0
    fi
    other_language=${other_language:-$runs}
  done
  return 1
}

environment_of() { tr '\0' '\n' <"$proc_dir/$1/environ" 2>/dev/null; }

uses_tracing() {
  die "$name already uses OpenTelemetry or another tracing agent ($1). Nothing was changed. If it is OpenTelemetry, connect this app in EveryUp with '이미 OpenTelemetry 사용 중' (already using OpenTelemetry). If it is another agent, remove that one first: two of them in one app break each other."
}

# Agents that follow requests, by what their files are called. Others, such as jmx_exporter, are no problem.
tracing_agents='opentelemetry|scouter|pinpoint|whatap|jennifer|elastic-?apm|dd-java-agent|dd-trace|ddtrace|newrelic|skywalking|appdynamics|oneagent|applicationinsights|instana|glowroot'

# Sentry's packages 8 to 10 for Node.js are built on OpenTelemetry. When another one starts first, requests at the
# same time share one user and one history in Sentry's reports. 7 and 11 do not.
check_sentry() {
  directory=$1
  while :; do
    for package in node node-core nextjs nestjs remix react-router sveltekit nuxt astro solidstart tanstackstart-react aws-serverless google-cloud-serverless; do
      release=$(sed -n 's/^ *"version": *"\([0-9]*\)\..*/\1/p' "$directory/node_modules/@sentry/$package/package.json" 2>/dev/null | head -n 1)
      case "$release" in
        8 | 9 | 10) die "$name uses @sentry/$package $release. With OpenTelemetry added, its error reports would name the wrong user when requests overlap. Update Sentry to version 11 and run this command again. Nothing was changed." ;;
      esac
    done
    [ "$directory" != / ] || return 0
    directory=$(dirname "$directory")
  done
}

# Two agents in one process break each other, and a second destination would replace the first.
check_not_instrumented() {
  for pid in $(service_processes); do
    variables=$(environment_of "$pid")
    if ! printf '%s\n' "$variables" | grep -q '^EVERYUP_APP_ID='; then
      set_already=$(printf '%s\n' "$variables" | grep -iE '^OTEL_|^CORECLR_ENABLE_PROFILING=1|^(NODE_OPTIONS|PYTHONPATH|DOTNET_STARTUP_HOOKS)=.*('"$tracing_agents)|^(JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)=.*-javaagent:[^= ]*($tracing_agents)" | head -n 1 | cut -d= -f1)
      if [ -n "$set_already" ]; then uses_tracing "$set_already is set"; fi
    fi
    if tr '\0' '\n' <"$proc_dir/$pid/cmdline" 2>/dev/null | grep -qiE "^-javaagent:[^=]*($tracing_agents)|^(--(require|import)=)?(@opentelemetry|dd-trace|newrelic|elastic-apm-node)(/|\$)"; then
      uses_tracing "it is in the start command"
    fi
  done

  # An app that starts OpenTelemetry in its own code.
  folder=$(readlink "$proc_dir/$app_pid/cwd") || folder=/
  case "$language" in
    node)
      script=$(tr '\0' '\n' <"$proc_dir/$app_pid/cmdline" | sed 1d | grep -v '^-' | head -n 1)
      case "$script" in /*) ;; *) script=$folder/$script ;; esac
      # A package that starts the app, such as next or nest, has the app's code where it runs.
      case "$script" in */node_modules/*) ;; *) if [ -f "$script" ]; then folder=$(dirname "$script"); fi ;; esac
      # Nothing is added to the app when its requests are collected from outside.
      if [ "$mode" != auto ]; then check_sentry "$folder"; fi
      pattern="@opentelemetry/(sdk-|auto-instrumentations-node)|@vercel/otel|['\"](dd-trace|newrelic|elastic-apm-node|skywalking-backend-js|pinpoint-node-agent|whatap)['\"/]"
      ;;
    python) pattern="opentelemetry\.sdk|(import|from) +(ddtrace|newrelic|elasticapm|scout_apm|whatap)|['\"]elasticapm\." ;;
    java)
      if find "$proc_dir/$app_pid/fd" -type l -exec readlink {} \; 2>/dev/null | grep '\.jar$' | grep -v "^$agents_dir/" | sort -u |
        while IFS= read -r jar; do case "$jar" in *opentelemetry-sdk*) echo found ;; *) if grep -aq 'opentelemetry-sdk-trace' "$jar" 2>/dev/null; then echo found; fi ;; esac; done | grep -q found; then
        uses_tracing "opentelemetry-sdk is among its libraries"
      fi
      return
      ;;
    dotnet)
      if grep '/OpenTelemetry\.dll' "$proc_dir/$app_pid/maps" | grep -vq " $agents_dir/"; then uses_tracing "OpenTelemetry.dll is among its libraries"; fi
      return
      ;;
    *) return ;;
  esac
  # Not EveryUp's own folder, nor hidden ones, except where Next.js and Nuxt (.next, .output) keep built apps.
  ours=
  case "$agents_dir" in "$folder"/*) ours=.${agents_dir#"$folder"}/ ;; esac
  if [ "$folder" != / ] && (cd "$folder" && grep -rlsE --include='*.js' --include='*.cjs' --include='*.mjs' --include='*.ts' --include='*.py' \
    --exclude-dir=node_modules --exclude-dir=site-packages --exclude-dir='.[!no]*' "$pattern" .) |
    awk -v ours="$ours" 'ours == "" || index($0, ours) != 1 { found = 1 } END { exit !found }'; then
    uses_tracing "its code in $folder starts it"
  fi
}

# Runs the app's own programs with the app's rights, not root's. Nothing of the service's environment applies.
as_app() {
  # shellcheck disable=SC2086 # two options
  setpriv $app_ids --clear-groups env -i "HOME=$stage" "PATH=${exe%/*}:/usr/local/bin:/usr/bin:/bin" "LANG=C.UTF-8" "$@"
}

# Folders everyone can read and only root can change, whatever the folder above them allows.
shared_folder() { install -d -m 755 "$agents_dir" "$agents_dir/$language" "$1"; }

# A folder of this service's own, filled as the app's user and then handed to root.
begin_agent() {
  agent=$agents_dir/$language/$folder_name
  stage=$agent.new
  rm -rf "$stage"
  # The app's user reads these files, now and when it runs.
  umask 022
  shared_folder "$stage"
  app_ids="--reuid=$(stat -c %u "$proc_dir/$app_pid") --regid=$(stat -c %g "$proc_dir/$app_pid")"
  chown "$(stat -c %u:%g "$proc_dir/$app_pid")" "$stage"
}

finish_agent() {
  rm -rf "$stage/.npm" "$stage/.cache"
  chown -R 0:0 "$stage"
  chmod -R u=rwX,go=rX "$stage"
  umask 077
}

install_node() {
  begin_agent
  # The newest release needs Node.js 22.15.
  agent_version=$(as_app "$exe" -p 'const [a, b] = process.versions.node.split(".").map(Number); a > 22 || (a === 22 && b >= 15) ? "0.85.0" : a > 20 || (a === 20 && b >= 6) || (a === 18 && b >= 19) ? "0.81.2" : ""') || die "Could not run $exe."
  [ -n "$agent_version" ] || die "OpenTelemetry needs Node.js 18.19, 20.6 or later. $name runs $(as_app "$exe" --version)."
  npm=${exe%/*}/npm
  [ -x "$npm" ] || npm=$(command -v npm) || die "npm was not found next to $exe. Install npm and run this command again. Nothing was changed."
  if [ "$(cat "$agent/version" 2>/dev/null)" = "$agent_version" ]; then
    rm -rf "$stage"
    stage=
    umask 077
  else
    say "Downloading OpenTelemetry for Node.js..."
    (cd "$stage" && as_app "$npm" install --prefix "$stage" --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error \
      "@opentelemetry/api@1" "@opentelemetry/auto-instrumentations-node@$agent_version" \
      "@opentelemetry/winston-transport@$([ "$agent_version" = 0.85.0 ] && echo 0.35.1 || echo 0.34.0)") >"$work/tool" 2>&1 || tool_failed npm
    cat >"$work/register.cjs" <<'JS'
// Written by the EveryUp install command. Skips worker threads, and npm when it starts the app.
if (require('node:worker_threads').isMainThread && !/[\\/](npm|npx|pnpm|yarn|corepack)(-cli)?(\.[cm]?js)?$/.test(process.argv[1] || '')) {
  // Apps written as ES modules need this hook as well.
  const { pathToFileURL } = require('node:url');
  require('node:module').register(pathToFileURL(require.resolve('@opentelemetry/instrumentation/hook.mjs')));
  const own = process.listeners('SIGTERM');
  require('@opentelemetry/auto-instrumentations-node/register');
  // OpenTelemetry's SIGTERM handler sends what is left, but an app without a handler of its own would no longer stop.
  const flush = process.listeners('SIGTERM').find((listener) => !own.includes(listener));
  process.removeListener('SIGTERM', flush);
  process.once('SIGTERM', async () => {
    const alone = process.listenerCount('SIGTERM') === 0;
    await Promise.race([flush(), new Promise((resolve) => setTimeout(resolve, 5000))]);
    if (alone) process.kill(process.pid, 'SIGTERM');
  });
}
JS
    cat "$work/register.cjs" >"$stage/register.cjs"
    echo "$agent_version" >"$stage/version"
    finish_agent
  fi
  # The default also asks cloud providers for the server's details, and writes a warning to the app's log elsewhere.
  put OTEL_NODE_RESOURCE_DETECTORS env,host,os,process
  add_option NODE_OPTIONS "--require $agent/register.cjs"
}

tool_failed() {
  tail -n 15 "$work/tool" >&2
  die "$1 could not install OpenTelemetry. See its message above. $name was not changed."
}

# The interpreter as the app starts it: /proc has the resolved path, which is outside the virtual environment.
app_python() {
  first=$(tr '\0' '\n' <"$proc_dir/$app_pid/cmdline" | head -n 1)
  case "$first" in /*/python*) if [ -x "$first" ]; then echo "$first"; return; fi ;; esac
  # A program that renames its process, as gunicorn can. Its first line names the interpreter.
  started=$(show ExecStart | sed -n 's/.*path=\([^ ;]*\).*/\1/p' | head -n 1)
  case "$(head -c 2 "$started" 2>/dev/null | tr -d '\0')" in
    '#!')
      first=$(head -n 1 "$started" | sed 's/^#! *//; s/ .*//')
      case "$first" in /*/python*) if [ -x "$first" ]; then echo "$first"; return; fi ;; esac
      ;;
  esac
  echo "$exe"
}

install_python() {
  begin_agent
  python=$(app_python)
  as_app "$python" -c 'import sys; sys.exit(sys.version_info < (3, 9))' || die "OpenTelemetry needs Python 3.9 or later. $name runs $(as_app "$python" --version 2>&1)."
  if as_app "$python" -m pip --version >/dev/null 2>&1; then
    pip="$python -m pip"
  elif as_app python3 -m pip --python "$python" --version >/dev/null 2>&1; then
    pip="python3 -m pip --python $python"
  else
    die "pip was not found for $python. Install pip in the app's Python environment and run this command again. Nothing was changed."
  fi
  say "Downloading OpenTelemetry for Python..."
  # The app's own packages keep their versions: they come first, and these must fit them.
  # shellcheck disable=SC2086 # a program and its options
  as_app $pip freeze 2>/dev/null | grep -E '^[A-Za-z0-9._-]+==[^= ]+$' >"$work/constraints" || true
  cat "$work/constraints" >"$stage/constraints.txt"
  options="--quiet --disable-pip-version-check --no-warn-conflicts --no-cache-dir -c $stage/constraints.txt"
  # shellcheck disable=SC2086
  as_app $pip install $options --target "$stage/list" opentelemetry-instrumentation >"$work/tool" 2>&1 || tool_failed pip
  as_app env "PYTHONPATH=$stage/list" "$python" -c 'from opentelemetry.instrumentation.bootstrap import run; run()' >"$work/requirements" 2>"$work/tool" || tool_failed pip
  cat "$work/requirements" >"$stage/requirements.txt"
  # shellcheck disable=SC2086
  as_app $pip install $options --target "$stage/packages" -r "$stage/requirements.txt" opentelemetry-distro opentelemetry-exporter-otlp-proto-http >"$work/tool" 2>&1 || tool_failed pip
  # Python 3.9 of Red Hat keeps compiled packages apart, and pip then leaves out the second folder of the same name.
  if [ ! -d "$stage/packages/google/protobuf" ]; then
    protobuf=$(ls "$stage/packages" | sed -n 's/^protobuf-\(.*\)\.dist-info$/\1/p')
    # shellcheck disable=SC2086
    as_app $pip install $options --no-deps --target "$stage/list/protobuf" "protobuf==$protobuf" >"$work/tool" 2>&1 || tool_failed pip
    as_app cp -R "$stage/list/protobuf/google/." "$stage/packages/google/"
  fi
  rm -rf "$stage/list"
  {
    echo '# Written by the EveryUp install command. Python runs this file when it starts.'
    as_app "$python" -c 'import sys; print("PREFIXES = %r" % ((sys.prefix, sys.base_prefix),))'
    cat <<'PY'
import os
import sys

# Not in another Python that the app starts.
if sys.prefix in PREFIXES:
    # Last, so that the app's own packages come first.
    sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "packages"))
    try:
        from opentelemetry.instrumentation.auto_instrumentation import initialize

        initialize()
    except Exception as error:
        print("EveryUp: OpenTelemetry did not start: %s" % error, file=sys.stderr)
PY
  } >"$stage/sitecustomize.py"
  finish_agent
  add_path PYTHONPATH "$agent"
}

# Downloads once per version, for every app of the language.
download() {
  command -v curl >/dev/null 2>&1 || die "curl is required."
  curl -fL# --retry 2 -o "$work/download" "$1" || die "Could not download $1. $name was not changed."
  printf '%s  %s\n' "$2" "$work/download" | sha256sum -c - >/dev/null 2>&1 || die "The downloaded file does not match its checksum. $name was not changed."
}

install_java() {
  jar=$agents_dir/java/$java_version/opentelemetry-javaagent.jar
  if [ ! -f "$jar" ]; then
    say "Downloading OpenTelemetry for Java (about 27 MB)..."
    download "https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/download/v$java_version/opentelemetry-javaagent.jar" "$java_checksum"
    shared_folder "${jar%/*}"
    install -m 644 "$work/download" "$jar.new"
    mv "$jar.new" "$jar"
  fi
  add_option JAVA_TOOL_OPTIONS "-javaagent:$jar"
}

install_dotnet() {
  runtime=$(sed -n 's|.*/shared/Microsoft\.NETCore\.App/\([0-9]*\)\..*/libcoreclr\.so$|\1|p' "$proc_dir/$app_pid/maps" | head -n 1)
  [ -n "$runtime" ] || die "$name is published with its own .NET runtime (self-contained), which OpenTelemetry cannot be added to from outside. Publish it as framework-dependent, or add OpenTelemetry in its code. Nothing was changed."
  [ "$runtime" -ge 8 ] || die "OpenTelemetry needs .NET 8 or later. $name runs .NET $runtime. Nothing was changed."
  # 1.19.1 is the last release with .NET 8 and 9.
  if [ "$runtime" -ge 10 ]; then dotnet_version=1.21.0; else dotnet_version=1.19.1; fi
  case "$arch-$dotnet_version" in
    amd64-1.21.0) cpu=x64 dotnet_checksum=2fa3489ef1decdf54932fd6a6f15915ba3682e1e4c65820794830694e153a0c7 ;;
    arm64-1.21.0) cpu=arm64 dotnet_checksum=f9cf3a9a8ef313ccb5e4a69eec9c6eafb0b63aa1dd8300d0bd780905811b49b9 ;;
    amd64-1.19.1) cpu=x64 dotnet_checksum=fe4ddaf4c54b960dbb150db7cc4531c06598f2c1a70e56b3a8c13c7118e4df58 ;;
    arm64-1.19.1) cpu=arm64 dotnet_checksum=0bb2e2ac37c68058addfb96d7955a85bc639db202b1e70991ca73f70ae39d70e ;;
  esac
  home=$agents_dir/dotnet/$dotnet_version
  if [ ! -d "$home" ]; then
    say "Downloading OpenTelemetry for .NET (about 21 MB)..."
    download "https://github.com/open-telemetry/opentelemetry-dotnet-instrumentation/releases/download/v$dotnet_version/opentelemetry-dotnet-instrumentation-linux-glibc-$cpu.zip" "$dotnet_checksum"
    rm -rf "$home.new"
    shared_folder "$home.new"
    if command -v unzip >/dev/null 2>&1; then
      unzip -q "$work/download" -d "$home.new"
    elif command -v python3 >/dev/null 2>&1; then
      python3 -m zipfile -e "$work/download" "$home.new"
    else
      die "unzip is required. Install it and run this command again. Nothing was changed."
    fi
    chmod -R u=rwX,go=rX "$home.new"
    mv "$home.new" "$home"
  fi
  put CORECLR_ENABLE_PROFILING 1
  put CORECLR_PROFILER "{918728DD-259F-4A6A-AC2B-B85E1B658318}"
  put CORECLR_PROFILER_PATH "$home/linux-$cpu/OpenTelemetry.AutoInstrumentation.Native.so"
  put OTEL_DOTNET_AUTO_HOME "$home"
  add_path DOTNET_STARTUP_HOOKS "$home/net/OpenTelemetry.AutoInstrumentation.StartupHook.dll"
}

# Go apps carry OpenTelemetry in their own code (the code step in EveryUp).
install_go() {
  grep -aq 'go\.opentelemetry\.io/otel/sdk' "$exe" ||
    die "$exe was built without OpenTelemetry. Add the code from EveryUp, deploy the new build, and run this command again. Nothing was changed."
}

# One line of the environment file. systemd reads \\ and \" inside the quotes and nothing else that can occur.
put() { printf '%s="%s"\n' "$1" "$(printf '%s' "$2" | sed 's/[\\"]/\\&/g')" >>"$work/env"; }

# What the service has in a variable now, without what an earlier run added.
value_now() { printf '%s\n' "$service_environment" | sed -n "s/^$1=//p" | head -n 1 | sed "$2"; }

# ponytail: this copies the value of today. If the service's own value changes later, run the command again.
add_option() {
  now=$(value_now "$1" "s# *\(--require \|-javaagent:\)$agents_dir/[^ ]*##")
  put "$1" "${now:+$now }$2"
}
add_path() {
  now=$(value_now "$1" "s#:*$agents_dir/[^:]*##")
  put "$1" "${now:+$now:}$2"
}

put_exporters() {
  for signal in traces logs metrics; do
    case ",$signals," in *",$signal,"*) ;; *) put "OTEL_$(printf '%s' "$signal" | tr '[:lower:]' '[:upper:]')_EXPORTER" none ;; esac
  done
}

# The fixed ports the service listens on. Ports the system hands out differ after every start.
listening_ports() {
  limit=$(cut -f1 "$proc_dir/sys/net/ipv4/ip_local_port_range" 2>/dev/null) || limit=
  service_processes | sed 's/.*/pid=&,/' >"$work/pids"
  ss -H -ltnp 2>/dev/null | grep -Ff "$work/pids" | awk -v limit="${limit:-32768}" '{ sub(/.*:/, "", $4); if ($4 + 0 < limit) print $4 }' | sort -u
}

# A restart that succeeds proves little: apps die seconds later, and systemd starts them again. The same process
# must open the ports it had and stay up for ten seconds after that. Large apps take minutes to open them.
start_app() {
  systemctl reset-failed "$unit" 2>/dev/null || true
  systemctl restart "$unit" || return 1
  main=$(show MainPID)
  steady=0
  waited=0
  while [ "$waited" -lt 300 ]; do
    sleep 1
    waited=$((waited + 1))
    systemctl is-active --quiet "$unit" && [ "$(show MainPID)" = "$main" ] || return 1
    listening_ports >"$work/ports.now"
    if find_app && [ -z "$(comm -23 "$work/ports" "$work/ports.now")" ]; then steady=$((steady + 1)); else steady=0; fi
    if [ "$steady" -ge 10 ]; then return 0; fi
    if [ "$waited" = 15 ] && [ "$steady" = 0 ]; then
      missing=$(comm -23 "$work/ports" "$work/ports.now" | paste -sd, -)
      say "Waiting for $name to ${missing:+open port }${missing:-start}, for up to 5 minutes..."
    fi
  done
  return 1
}

# The start script of an app can set the same variable again.
check_received() {
  received=$(environment_of "$app_pid")
  while IFS= read -r line; do
    variable=${line%%=*}
    case "$variable" in NODE_OPTIONS | JAVA_TOOL_OPTIONS | PYTHONPATH | DOTNET_STARTUP_HOOKS | OTEL_EXPORTER_OTLP_ENDPOINT) ;; *) continue ;; esac
    value=$(printf '%s' "${line#*=}" | sed 's/^"//; s/"$//; s/\\\(.\)/\1/g')
    printf '%s\n' "$received" | grep -qxF "$variable=$value" ||
      die "The app did not receive $variable: the way $name starts it sets or clears that variable. Add this value there and run the command again: $value"
  done <"$env_file"
}

# shellcheck disable=SC2329 # called by finish
restore_app() {
  for file in "$env_file" "$drop_in"; do
    saved=$work/previous/${file##*/}
    if [ -f "$saved" ]; then cp -p "$saved" "$file"; else rm -f "$file"; fi
  done
  rmdir "${drop_in%/*}" 2>/dev/null || true
  if [ -n "$stage" ] && [ ! -d "$stage" ]; then
    rm -rf "$agent"
    if [ -d "$agent.old" ]; then mv "$agent.old" "$agent"; fi
  fi
  systemctl daemon-reload
  systemctl reset-failed "$unit" 2>/dev/null || true
  systemctl restart "$unit" || true
  sleep 2
  if systemctl is-active --quiet "$unit"; then
    printf '%s\n' "The change was undone and $name is running as before." >&2
  else
    printf '%s\n' "The change was undone, but $name is not running. See: journalctl -u $name" >&2
  fi
}

# Applies $work/env to the service, restarts it once and checks it.
apply_app() {
  mkdir "$work/previous"
  for file in "$env_file" "$drop_in"; do if [ -f "$file" ]; then cp -p "$file" "$work/previous/"; fi; done
  listening_ports >"$work/ports"
  say "Restarting $name..."
  changed=true
  if [ -n "$stage" ]; then
    rm -rf "$agent.old"
    if [ -d "$agent" ]; then mv "$agent" "$agent.old"; fi
    mv "$stage" "$agent"
  fi
  # Only root reads the key. systemd reads the file before it starts the app as its own user, and shows only its path.
  install -d -m 700 "$apps_dir"
  cat "$work/env" >"$env_file"
  chmod 600 "$env_file"
  # Named to come last: a file named later would win over this one.
  (umask 022 && mkdir -p "${drop_in%/*}" && printf '# Written by the EveryUp install command.\n[Service]\nEnvironmentFile=-%s\n' "$(printf '%s' "$env_file" | sed 's/\\/\\\\/g; s/%/%%/g')" >"$drop_in")
  systemctl daemon-reload
  since=$(date '+%Y-%m-%d %H:%M:%S')
  if ! start_app; then
    journalctl -u "$unit" --since "$since" -n 20 --no-pager -o cat >&2 || true
    die "$name did not stay running with OpenTelemetry. Its last log lines are above."
  fi
  check_received
  changed=false
  if [ -n "$stage" ]; then rm -rf "$agent.old"; fi
}

runs_pm2() { die "$unit runs PM2, which can run many apps. Choose 'PM2' in EveryUp and enter the name that 'pm2 list' shows for this app. Nothing was changed."; }

find_unit() {
  unit=$1
  case "$1" in '' | -* | *[!A-Za-z0-9:_.@\\-]*) die "Not a systemd service: $1" ;; esac
  case "$1" in pm2 | pm2.service | pm2-*) runs_pm2 ;; esac
  [ "$(show LoadState)" = loaded ] || die "This server has no systemd service named $1. Run 'systemctl list-units --type=service' to see the names."
  # The real name behind an alias.
  unit=$(show Id)
  case "$unit" in *.service) ;; *) die "Not a systemd service: $1" ;; esac
  name=${unit%.service}
  folder_name=$(printf '%s' "$name" | tr -c 'A-Za-z0-9@._-' _)
  env_file=$apps_dir/$name.env
  drop_in=$units_dir/$unit.d/zz-everyup.conf
  systemctl is-active --quiet "$unit" || die "$name is not running. Start it, check that it works, and run this command again."
  for pid in $(service_processes); do if grep -aq '^PM2 v.*God Daemon' "$proc_dir/$pid/cmdline" 2>/dev/null; then runs_pm2; fi; done
  if [ "$mode" != auto ] && ! find_app; then
    if [ -n "$other_language" ]; then die "$name runs $(language_name "$other_language"), not $(language_name "$language"). Choose $(language_name "$other_language") in EveryUp. Nothing was changed."; fi
    die "$name does not run a $(language_name "$language") app. Check the service name and the language in EveryUp. Nothing was changed."
  fi
}

connect_app() {
  language=$1
  [ -n "$(language_name "$language")" ] || die "$usage"
  case "$3" in '' | *[[:cntrl:]]*) die "The app name is missing or has characters that are not allowed." ;; esac
  check_signals "$4"
  find_unit "$2"
  exe=$(readlink "$proc_dir/$app_pid/exe")
  exe=${exe% (deleted)}
  check_not_instrumented
  main=$(show MainPID)
  service_environment=$(environment_of "$([ "$main" -gt 0 ] && echo "$main" || echo "$app_pid")")

  echo '# Written by the EveryUp install command. Running the command again replaces this file.' >"$work/env"
  put EVERYUP_APP_ID "$app"
  put EVERYUP_LANGUAGE "$language"
  put OTEL_SERVICE_NAME "$3"
  put OTEL_EXPORTER_OTLP_PROTOCOL http/protobuf
  put OTEL_EXPORTER_OTLP_ENDPOINT "$base_url/api/v1/otlp"
  put OTEL_EXPORTER_OTLP_HEADERS "Authorization=Bearer%20$EVERYUP_API_KEY"
  "install_$language"
  put_exporters
  apply_app
  connected
}

check_signals() {
  signals=$1
  case ",$signals," in *,traces,* | *,logs,* | *,metrics,*) ;; *) die "$usage" ;; esac
}

connected() {
  say ""
  say "Done. $name now sends its data to $base_url and keeps doing so after a reboot."
  say "Settings: $env_file"
}

# Everything else, the key too, stays as the first command wrote it.
change_signals() {
  check_signals "$1"
  files=$(grep -lxF "EVERYUP_APP_ID=\"$app\"" "$apps_dir"/*.env 2>/dev/null) || die "No service on this server was connected to this app with an EveryUp command. Run this on the server where the app runs. If you set the environment variables yourself, choose '터미널' (terminal) in EveryUp."
  IFS='
'
  for env_file in $files; do
    unset IFS
    language=$(sed -n 's/^EVERYUP_LANGUAGE="\(.*\)"$/\1/p' "$env_file")
    find_unit "$(basename "$env_file" .env)"
    grep -v '^OTEL_[A-Z]*_EXPORTER=' "$env_file" >"$work/env"
    put_exporters
    apply_app
    rm -rf "$work/previous"
    connected
  done
}

# The 버전 screen's list has a script and a timer of its own (collector_versions.sh), which undoes itself when
# it fails. The metrics arrive either way.
send_versions() {
  if curl -fsSL --retry 2 -o "$work/versions.sh" "$base_url/api/v1/collector/versions.sh" &&
    printf '%s\n' "$EVERYUP_API_KEY" | sh "$work/versions.sh" install "$base_url"; then
    return
  fi
  say "The versions of installed programs could not be sent. Everything else works. Run this command again to retry."
}

# ---- Apps whose requests are collected from outside, with eBPF ----
#
# OBI (OpenTelemetry eBPF Instrumentation) attaches to the processes that listen on an app's ports and hands their
# requests to the Collector on this server, which sends every app's under its own key. OBI has no rule for systemd
# services, and two apps can have the same command line, but never the same port. The app's ID travels in
# service.namespace: an app with OTEL_SERVICE_NAME of its own keeps that name.

observer_version=1.0.1
observer_endpoint=127.0.0.1:14318
# OBI takes about 120 MB, and up to 410 MB went missing while it attached to eight apps. The rest is room to spare: its
# kernel memory comes back a second after the server ended OBI for lack of memory. A program that needs it sooner is
# ended as well.
observer_memory=600
observer_unit=$units_dir/$observer.service
observer_changed=false
observer_was_active=false

observer_active() { systemctl is-active --quiet "$observer"; }

# The kernels are those of the Docker install command (agent_installer.go).
check_observer_host() {
  kernel=$(uname -r)
  major=${kernel%%.*}
  minor=${kernel#*.}
  minor=${minor%%[!0-9]*}
  case "$kernel" in
    4.18.*.el8*) ;; # RHEL 8 has the eBPF features it needs backported.
    *) if [ "$major" -lt 5 ] || { [ "$major" -eq 5 ] && [ "${minor:-0}" -lt 8 ]; }; then
      die "Collecting requests without changing the app needs Linux kernel 5.8 or newer (RHEL 8 or newer on RHEL-family servers). This server runs $kernel. Choose the app's language in EveryUp instead. Nothing was changed."
    fi ;;
  esac
  [ -r "$btf_file" ] || die "Collecting requests without changing the app needs a kernel with BTF ($btf_file). This server runs $kernel without it. Choose the app's language in EveryUp instead. Nothing was changed."
  # One that runs already is part of what the server uses.
  if observer_active; then return; fi
  available=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' "$proc_dir/meminfo")
  [ "${available:-$observer_memory}" -ge "$observer_memory" ] ||
    die "Collecting requests without changing the app needs $observer_memory MB of available memory, and this server has $available MB. Choose the app's language in EveryUp instead, or run this command again once there is enough. Nothing was changed."
}

# OBI leaves out an app that sends OpenTelemetry itself, so nothing would arrive.
check_untraced() {
  checked=" "
  for candidate in $(service_processes); do
    if environment_of "$candidate" | grep -q '^EVERYUP_APP_ID='; then
      die "$name is already connected to EveryUp with OpenTelemetry (see $env_file). Disconnect it first, or its requests would arrive twice. Nothing was changed."
    fi
    language=$(process_language "$candidate")
    case "$checked" in *" ${language:-other} "*) continue ;; esac
    checked="$checked${language:-other} "
    app_pid=$candidate
    check_not_instrumented
    # Many Go programs contain the exporter and never use it.
    if [ "$language" = go ] && grep -aq 'go\.opentelemetry\.io/otel/exporters/otlp' "$proc_dir/$candidate/exe"; then
      say "Note: $name contains OpenTelemetry. If it already sends its own requests with it, EveryUp does not receive them this way."
    fi
  done
}

record_line() { sed -n "$1p" "$observer_dir/apps/$2"; }
connected_ids() { if [ -d "$observer_dir/apps" ]; then ls "$observer_dir/apps"; fi; }

# The ports of $ports that another app was connected with.
ports_shared_with() { printf '%s\n%s\n' "$ports" "$(record_line 3 "$1")" | tr , '\n' | sed '/^$/d' | sort | uniq -d; }

# Everything that can be wrong is found here, before anything on the server changes.
prepare_auto() {
  case "$2" in '' | *[[:cntrl:]]*) die "The app name is missing or has characters that are not allowed." ;; esac
  case ",$3," in *,metrics,*) die "$usage" ;; esac
  check_signals "$3"
  app_name=$2
  find_unit "$1"
  case "$name" in docker | containerd | podman) die "$name runs containers. To collect their requests, install the Docker Collector (Docker Collector 설치) in EveryUp. Nothing was changed." ;; esac
  ports=
  case ",$signals," in *,traces,*) ;; *) return 0 ;; esac
  check_observer_host
  check_untraced
  # OBI also looks at the local port of outgoing connections, so a port in that range would match other programs.
  ports=$(listening_ports | paste -sd, -)
  [ -n "$ports" ] || die "$name does not listen on a port below ${limit:-32768}, so there are no requests to collect. If it is still starting, wait until it answers requests and run this command again. Ports from there up are also given to outgoing connections, so an app cannot be told apart by one. Nothing was changed."
  for id in $(connected_ids); do
    if [ "$id" = "$app" ] || [ "$(record_line 1 "$id")" = "$name" ]; then continue; fi
    for port in $(ports_shared_with "$id"); do
      if (unit=$(record_line 1 "$id").service && listening_ports) | grep -qx "$port"; then
        die "$name and $(record_line 1 "$id") both listen on port $port, so their requests cannot be told apart. Nothing was changed."
      fi
    done
  done
  if ! [ -x "$observer_program" ] || ! grep -qx "# OBI $observer_version" "$observer_unit" 2>/dev/null; then
    case "$arch" in
      amd64) observer_checksum=4c2fdc99a876106b25820d710da4729b6143656f22590c3874cf38ecb16a6715 ;;
      arm64) observer_checksum=caa4553aaaa2308ece0d3bdecbf2ba85cdd1a940f68ecd757f7c29f09afd0d87 ;;
    esac
    say "Downloading OpenTelemetry eBPF Instrumentation (about 60 MB)..."
    download "https://github.com/open-telemetry/opentelemetry-ebpf-instrumentation/releases/download/v$observer_version/obi-v$observer_version-linux-$arch.tar.gz" "$observer_checksum"
    # Next to its place and not in /tmp, which can be in memory. SELinux takes the label from the folder too.
    stage=$observer_program.new
    tar xzOf "$work/download" obi >"$stage" || die "Could not unpack the downloaded file. Nothing was changed."
    chmod 755 "$stage"
  fi
}

# An app that was connected with "auto" already: everything but the data types is on this server.
prepare_auto_again() {
  EVERYUP_API_KEY=$(sed -n 's/^ *Authorization: "Bearer \(.*\)"$/\1/p' "$conf_dir/everyup-requests-$app.yaml" "$conf_dir/everyup-logs-$app.yaml" 2>/dev/null | head -n 1)
  prepare_auto "$(record_line 1 "$app")" "$(record_line 2 "$app")" "$1"
}

forget_app() { rm -f "$observer_dir/apps/$1" "$conf_dir/everyup-requests-$1.yaml" "$conf_dir/everyup-logs-$1.yaml"; }

# Or a later connection of the same app would send every log line since now.
forget_state() { rm -f "$state_dir"/*"everyup-$1"* "$state_dir"/*"everyup-requests-$1"*; }

# The app's requests, its ports among the others, and nothing left of an earlier connection of this service.
write_auto() {
  replaced=
  mkdir -p "$observer_dir/apps"
  for id in $(connected_ids); do
    [ "$id" != "$app" ] || continue
    if [ "$(record_line 1 "$id")" = "$name" ]; then
      forget_app "$id"
      replaced="$replaced $id"
      continue
    fi
    # Ports that the other app used to have.
    for port in $(ports_shared_with "$id"); do
      left=$(record_line 3 "$id" | tr , '\n' | grep -vx "$port" | paste -sd, -) || true
      sed -i "3s/.*/$left/" "$observer_dir/apps/$id"
    done
  done
  printf '%s\n' "$name" "$app_name" "$ports" >"$observer_dir/apps/$app"
  requests=$conf_dir/everyup-requests-$app.yaml
  if [ -z "$ports" ]; then
    rm -f "$requests"
    return
  fi
  {
    storage_yaml
    # OBI cannot remove the query string of an address the app called.
    cat <<YAML
receivers:
  otlp/everyup:
    protocols:
      http:
        endpoint: $observer_endpoint
processors:
  filter/everyup-$app:
    error_mode: ignore
    traces:
      span: ['resource.attributes["service.namespace"] != "$app"']
  transform/everyup-$app:
    error_mode: ignore
    trace_statements:
      - replace_pattern(span.attributes["url.full"], "\\\\?.*", "")
      - $(yaml_string "set(resource.attributes[\"service.name\"], \"$(printf '%s' "$app_name" | sed 's/[\\"]/\\&/g')\")")
      - delete_key(resource.attributes, "service.namespace")
exporters:
  otlp_http/everyup-requests-$app:
    endpoint: "$base_url/api/v1/otlp"
    headers:
      Authorization: "Bearer $EVERYUP_API_KEY"
    # While EveryUp is unreachable, up to 100 MB of requests wait on disk.
    retry_on_failure:
      max_elapsed_time: 0
    sending_queue:
      storage: file_storage/everyup-journal
      sizer: bytes
      queue_size: 100000000
      batch:
        flush_timeout: 1s
        sizer: bytes
        min_size: 1000000
        max_size: 3000000
service:
  extensions: [file_storage/everyup, file_storage/everyup-journal]
  pipelines:
    traces/everyup-$app:
      receivers: [otlp/everyup]
      processors: [filter/everyup-$app, transform/everyup-$app]
      exporters: [otlp_http/everyup-requests-$app]
YAML
    own_metrics_off
  } >"$requests"
  protect "$requests"
}

# Containers are left out: one that listens on the same port number inside would count as the app, and the Docker
# Collector sends them already. The reasons for the other exclusions, and for what is not stored, are at obiConfig
# in agent_installer.go. From otel_traces_export on, both are the same.
write_observer_config() {
  cat <<'YAML'
# Written by the EveryUp install command.
discovery:
  instrument:
YAML
  for id in $(connected_ids); do
    if [ -n "$(record_line 3 "$id")" ]; then
      printf "    - {name: '%s', namespace: \"%s\", open_ports: \"%s\"}\n" "$(record_line 1 "$id")" "$id" "$(record_line 3 "$id")"
    fi
  done
  cat <<'YAML'
  exclude_instrument:
    - exe_path: "*/systemd"
    - exe_path: "*containerd*"
    - exe_path: "*/dockerd"
    - exe_path: "*/docker-proxy"
    - exe_path: "*/runc"
    - exe_path: "*"
      containers_only: true
  exclude_otel_instrumented_services: true
otel_traces_export:
  instrumentations: [http, grpc, sql, redis, kafka, mqtt, mongo, couchbase, memcached]
  # By default OBI holds requests for 15 seconds before it sends them.
  batch_timeout: 1s
ebpf:
  # Most of OBI's memory is maps whose size is set at its start. Each step below 0 halves them.
  maps_config:
    global_scale_factor: -2
  # The event buffer shrinks as well. At the default of 500, OBI would wait for more than fits in it.
  wakeup_len: 100
attributes:
  select:
    resource:
      exclude: ["cloud.*", "azure.*", "aws.*", "gcp.*", "host.id", "host.type", "host.image.*"]
    traces:
      exclude:
        - url.query
        - user_agent.original
        - network.peer.address
        - network.peer.port
        - network.protocol.version
        - http.request.method_original
        - db.query.summary
        - dns.question.name
YAML
}

# When the server runs out of memory, the kernel ends OBI before any app. If that keeps happening, OBI stays off
# until the next boot or install command.
#
# OBI writes to the memory of Go apps unless the kernel is locked down. It takes an empty file as locked down.
# A server without memory to spare for OBI hardly responds for minutes while it starts, so it waits: OBI
# itself holds up to 190 MB while it starts.
write_observer_unit() {
  cat <<UNIT
# Written by the EveryUp install command.
# OBI $observer_version
[Unit]
Description=EveryUp eBPF Observer (OpenTelemetry eBPF Instrumentation)
After=network.target $service.service
StartLimitIntervalSec=1800
StartLimitBurst=4

[Service]
ExecStart=/bin/sh -c 'until grep -Eq "^MemAvailable: +([3-9][0-9]{5}|[0-9]{7,}) kB" /proc/meminfo; do [ -n "\$\$said" ] || echo "Waiting for 300 MB of available memory"; said=1; sleep 10; done; exec $observer_program'
Environment=OTEL_EBPF_CONFIG_PATH=$observer_dir/config.yml
Environment=OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://$observer_endpoint/v1/traces
Environment=OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/protobuf
Environment=OTEL_RESOURCE_ATTRIBUTES=everyup.source=ebpf
TemporaryFileSystem=/sys/kernel/security
BindReadOnlyPaths=/dev/null:/sys/kernel/security/lockdown
OOMScoreAdjust=1000
Restart=always
RestartSec=30

[Install]
WantedBy=multi-user.target
UNIT
}

save_observer() {
  if [ -d "$observer_dir" ]; then cp -a "$observer_dir" "$work/observer"; fi
  if [ -f "$observer_unit" ]; then cp -p "$observer_unit" "$work/observer.service"; fi
  if observer_active; then observer_was_active=true; fi
}

remove_observer() {
  systemctl disable --now --quiet "$observer" 2>/dev/null || true
  rm -f "$observer_unit" "$observer_program"
  systemctl daemon-reload
  systemctl reset-failed "$observer" 2>/dev/null || true
}

observer_failed() {
  journalctl -u "$observer" --since "$since" -n 20 --no-pager -o cat >&2 || true
  die "$1"
}

# OBI logs a program once, with the first process that runs it. Later ones share the program's inode.
observer_log() { journalctl -u "$observer" --since "$since" --no-pager -o cat 2>/dev/null; }

observer_sees_app() {
  for candidate in $(service_processes); do
    printf ' pid=%s \n ino=%s \n' "$candidate" "$(stat -Lc %i "$proc_dir/$candidate/exe" 2>/dev/null)"
  done >"$work/pids"
  observer_log | grep 'instrumenting process' | grep -qFf "$work/pids"
}

# Restarts OBI only when something changed for it: for some seconds it misses the requests of every app.
apply_observer() {
  write_observer_config >"$work/config.yml"
  if ! grep -q open_ports "$work/config.yml"; then
    if [ -f "$observer_unit" ]; then
      observer_changed=true
      remove_observer
      rm -f "$observer_dir/config.yml"
    fi
    return 0
  fi
  write_observer_unit >"$work/observer.new"
  if [ -z "$stage" ] && observer_active && cmp -s "$work/config.yml" "$observer_dir/config.yml" && cmp -s "$work/observer.new" "$observer_unit"; then return 0; fi
  observer_changed=true
  if [ -n "$stage" ]; then
    if [ -f "$observer_program" ]; then mv "$observer_program" "$observer_program.old"; fi
    mv "$stage" "$observer_program"
  fi
  cat "$work/config.yml" >"$observer_dir/config.yml"
  (umask 022 && cat "$work/observer.new" >"$observer_unit")
  systemctl daemon-reload
  systemctl reset-failed "$observer" 2>/dev/null || true
  since=$(date '+%Y-%m-%d %H:%M:%S')
  say "Starting the eBPF Observer..."
  if ! { systemctl enable --quiet "$observer" && systemctl restart "$observer"; }; then observer_failed "The eBPF Observer did not start. See its message above."; fi
}

# Until OBI has attached to the app, "connected" would be a guess. It names a program before it is done with it, and does
# not say when it is: that is when its log has been quiet for a while.
wait_for_observer() {
  if [ "$observer_changed" = false ] || [ -z "$ports" ]; then return 0; fi
  waited=0
  until observer_sees_app; do
    waited=$((waited + 1))
    if [ "$waited" -gt 90 ] || ! observer_active; then observer_failed "The eBPF Observer could not attach to $name. Its last log lines are above."; fi
    sleep 1
  done
  lines=
  while [ "$waited" -le 90 ] && [ "$lines" != "$(observer_log | wc -l)" ]; do
    lines=$(observer_log | wc -l)
    waited=$((waited + 8))
    sleep 8
  done
}

disconnect() {
  name=${1%.service}
  app=
  for id in $(connected_ids); do if [ "$(record_line 1 "$id")" = "$name" ]; then app=$id; fi; done
  [ -n "$app" ] || die "$name is not connected this way on this server. Connected services: $(for id in $(connected_ids); do record_line 1 "$id"; done | paste -sd' ' - | sed 's/^$/none/')"
  save_previous
  save_observer
  ports=
  changed=true
  forget_app "$app"
  options=$(other_options)
  for file in "$conf_dir"/everyup*.yaml; do if [ -f "$file" ]; then options="$options --config=$file"; fi; done
  write_options "${options# }"
  if [ -z "$options" ]; then
    systemctl disable --now --quiet "$service"
  elif ! { validate && start_service; }; then
    die "The Collector did not start without $name, so it is still connected. See: journalctl -u $service"
  fi
  apply_observer
  changed=false
  forget_state "$app"
  rm -f "$observer_program.old"
  say ""
  say "Done. $name is no longer collected. The app was not restarted."
  if [ ! -f "$observer_unit" ]; then
    say "No other app needs the eBPF Observer, so it was removed."
    rm -rf "$observer_dir"
    # The versions list keeps its settings in the same folder.
    rmdir "${observer_dir%/*}" 2>/dev/null || true
  fi
  if [ -z "$options" ]; then say "The Collector ($service) has nothing left to send and is off. You can remove its package."; fi
}

# shellcheck disable=SC2329 # called by finish
restore_auto() {
  rm -rf "$observer_dir"
  if [ -d "$work/observer" ]; then cp -a "$work/observer" "$observer_dir"; fi
  if [ "$observer_changed" = true ]; then
    if [ -f "$observer_program.old" ]; then mv "$observer_program.old" "$observer_program"; fi
    if [ -f "$work/observer.service" ]; then
      cp -p "$work/observer.service" "$observer_unit"
      systemctl daemon-reload
      systemctl reset-failed "$observer" 2>/dev/null || true
      if [ "$observer_was_active" = true ]; then systemctl restart "$observer" || true; else systemctl stop "$observer" || true; fi
    else
      remove_observer
    fi
  fi
  restore_previous
}

# ---- Databases ----
#
# One file per database, everyup-db-<id>.yaml, for the Collector that is already here. Its account can read
# statistics and nothing of the apps' tables. The receivers send what the screens show and no more; what they lack
# comes from SQL of our own, under the names that internal/dbstatus knows.

db_label() {
  case "$db_kind" in
    mysql) echo MySQL ;;
    mariadb) echo MariaDB ;;
    postgresql) echo PostgreSQL ;;
    sqlserver) echo "SQL Server" ;;
    redis) echo Redis ;;
    oracle) echo Oracle ;;
    mongodb) echo MongoDB ;;
    elasticsearch) echo Elasticsearch ;;
  esac
}

# Fills in db_host and db_port. Without an address it is the database on this server.
read_db_address() {
  case "$db_kind" in
    mysql | mariadb) db_port=3306 ;;
    postgresql) db_port=5432 ;;
    sqlserver) db_port=1433 ;;
    redis) db_port=6379 ;;
    oracle) db_port=1521 ;;
    mongodb) db_port=27017 ;;
    elasticsearch) db_port=9200 ;;
    *) die "EveryUp cannot connect this kind of database here: $db_kind. Use mysql, mariadb, postgresql, sqlserver, redis, oracle, mongodb or elasticsearch." ;;
  esac
  case "$1" in *[!]A-Za-z0-9._:[-]*) die "The database address must be a host, or a host and a port: $1" ;; esac
  case "$1" in
    \[*\]:*) db_host=${1%]:*} db_host=${db_host#[} db_port=${1##*]:} ;;
    \[*\]) db_host=${1%]} db_host=${db_host#[} ;;
    *:*:*) db_host=$1 ;;
    *:*) db_host=${1%:*} db_port=${1##*:} ;;
    *) db_host=$1 ;;
  esac
  case "$db_port" in '' | *[!0-9]*) die "The port of the database address is not a number: $1" ;; esac
  db_local=false
  case "$db_host" in '' | localhost | 127.* | ::1) db_host=127.0.0.1 db_local=true ;; esac
  db_endpoint=$db_host:$db_port
  case "$db_host" in *:*) db_endpoint="[$db_host]:$db_port" ;; esac
  db_transport=tcp
  # A connection to Azure SQL Database sees one database only.
  case "$db_kind $(printf '%s' "$db_host" | tr '[:upper:]' '[:lower:]')" in sqlserver\ *.database.windows.net | sqlserver\ *.database.*.azure.* | sqlserver\ *.database.*cloudapi.*) db_azure=true ;; *) db_azure=false ;; esac
}

# Whether EveryUp takes this database's data with this server's key. Otherwise the Collector would send for nothing.
check_db_id() {
  answer=$(printf 'header = "Authorization: Bearer %s"\n' "$EVERYUP_API_KEY" |
    curl -sS -K - -o /dev/null -w '%{http_code}' --max-time 20 -X POST -H 'Content-Type: application/x-protobuf' \
      "$base_url/api/v1/otlp/databases/$db/v1/metrics" 2>"$work/curl") || die "Could not reach $base_url: $(cat "$work/curl")"
  case "$answer" in
    200) ;;
    401) die "EveryUp does not accept this server's API key any more. Run the server's install command again, then this one." ;;
    403) die "This database was added to another server in EveryUp, or deleted. Copy the command from this server's DB tab." ;;
    *) die "$base_url does not take databases (HTTP $answer). Check the address and the version of EveryUp." ;;
  esac
}

# Opens a connection without logging in. MySQL and MariaDB greet first, with their version.
greet_db() {
  greeted=$(curl -s --max-time 3 -o "$work/greeting" -w '%{time_connect}' "telnet://${db_endpoint%%/*}" </dev/null) || true
  case "$greeted" in *[1-9]*) ;; *) return 1 ;; esac
  case "$db_kind" in mysql | mariadb)
    read_db_version "$(tr -c '[:alnum:].+~-' '\n' <"$work/greeting" 2>/dev/null | grep -m 1 -E '[0-9]+\.[0-9]+\.[0-9]+')" ;;
  esac
}

read_db_version() {
  case "$1" in
    '') return ;;
    *MariaDB*) db_kind=mariadb ;;
    *) db_kind=mysql ;;
  esac
  db_version=${1#5.5.5-}
  db_version=${db_version%%[!0-9.]*}
}

db_at_least() { [ "$(printf '%s\n%s\n' "$1" "${db_version:-99}" | sort -V | head -n 1)" = "$1" ]; }

# ---- What is asked of a database. One row each, so that one connection is enough. Below 0: cannot be measured.

oracle_values="uptime:db.uptime:s blocked:db.blocked longest:db.transaction.longest:s"
mysql_values="connections_max:db.connections.max size:db.size:By deadlocks:db.deadlocks disk_read:db.disk.read:By replicas:db.replicas query_stats:db.query_stats memory_limit:db.memory.limit:By"
postgresql_values="uptime:db.uptime:s active:db.connections.active longest:db.transaction.longest:s blocked:db.blocked replicas:db.replicas query_stats:db.query_stats"
sqlserver_values="connections_max:db.connections.max uptime:db.uptime:s size:db.size:By disk_read:db.disk.read:By"

mysql_sql() {
  tables=information_schema.INNODB_TABLESPACES status=performance_schema.global_status
  deadlocks="SELECT count FROM information_schema.INNODB_METRICS WHERE name = 'lock_deadlocks'"
  replicas="SELECT COUNT(*) FROM performance_schema.threads WHERE processlist_command LIKE 'Binlog Dump%'"
  if [ "$db_kind" = mariadb ]; then
    tables=information_schema.INNODB_SYS_TABLESPACES status=information_schema.GLOBAL_STATUS
    deadlocks="SELECT variable_value FROM information_schema.GLOBAL_STATUS WHERE variable_name = 'Innodb_deadlocks'"
    replicas="SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE command LIKE 'Binlog Dump%'"
  elif ! db_at_least 8.0; then
    tables=information_schema.INNODB_SYS_TABLESPACES
  fi
  cat <<SQL
SELECT SUBSTRING_INDEX(VERSION(), '-', 1) AS version, CAST(@@max_connections AS SIGNED) AS connections_max,
 CAST(COALESCE((SELECT SUM(file_size) FROM $tables WHERE name LIKE '%/%'), -1) AS SIGNED) AS size,
 CAST(COALESCE(($deadlocks), -1) AS SIGNED) AS deadlocks,
 CAST(COALESCE((SELECT variable_value FROM $status WHERE variable_name = 'Innodb_data_read'), -1) AS SIGNED) AS disk_read,
 CAST(COALESCE(($replicas), -1) AS SIGNED) AS replicas, CAST(@@performance_schema AS SIGNED) AS query_stats,
 CAST(@@innodb_buffer_pool_size AS SIGNED) AS memory_limit
SQL
}

# The receiver looks up MySQL's version once, when it starts. If MySQL is down at that moment, it asks for the
# replication in the words of old versions from then on. So that is asked here.
replication_sql() {
  cat <<'SQL'
SELECT CAST(MIN(running) AS SIGNED) AS running FROM (
 SELECT service_state = 'ON' AS running FROM performance_schema.replication_connection_status WHERE channel_name NOT LIKE 'group_replication%'
 UNION ALL SELECT service_state = 'ON' FROM performance_schema.replication_applier_status WHERE channel_name NOT LIKE 'group_replication%'
) parts HAVING running IS NOT NULL
SQL
}

postgresql_sql() {
  stats=0
  if [ "$db_stats" = true ]; then stats=1; fi
  cat <<SQL
SELECT extract(epoch FROM now() - pg_postmaster_start_time())::bigint AS uptime,
 count(*) FILTER (WHERE state = 'active' AND backend_type = 'client backend') AS active,
 coalesce(max(extract(epoch FROM now() - xact_start)) FILTER (WHERE backend_type = 'client backend'), 0)::bigint AS longest,
 count(*) FILTER (WHERE wait_event_type = 'Lock') AS blocked,
 (SELECT count(*) FROM pg_stat_replication) AS replicas, $stats AS query_stats
FROM pg_stat_activity WHERE pid <> pg_backend_pid()
SQL
}

# The size on disk comes with the permission that everything else needs. Azure SQL Database limits the connections by
# what was bought, and does not say to how many.
sqlserver_sql() {
  cat <<'SQL'
SELECT CAST(CASE WHEN SERVERPROPERTY('EngineEdition') = 5 THEN -1
  ELSE COALESCE((SELECT NULLIF(CAST(value_in_use AS int), 0) FROM sys.configurations WHERE name = 'user connections'), @@MAX_CONNECTIONS) END AS bigint) AS connections_max,
 (SELECT DATEDIFF(SECOND, sqlserver_start_time, GETDATE()) FROM sys.dm_os_sys_info) AS uptime, size, disk_read
FROM (SELECT COALESCE(SUM(CASE WHEN COALESCE(DB_NAME(database_id), '') NOT IN ('master', 'tempdb', 'model', 'msdb') THEN size_on_disk_bytes END), 0) AS size,
 COALESCE(SUM(num_of_bytes_read), 0) AS disk_read FROM sys.dm_io_virtual_file_stats(NULL, NULL)) files
SQL
}

# The sessions that wait for a lock with the one right before them, a row each; none while nothing is blocked. The
# receivers' own list has every running session instead, which grows with the connections. Values never leave the
# server: the text is the database's normalized one, or has its values replaced here.
block_columns="waiting_session waiting_user waiting_client waiting_app waiting_database waiting_query waited_seconds blocking_session blocking_user blocking_client blocking_app blocking_database blocking_query blocking_idle blocking_seconds object lock_mode"

mysql_blocks_sql() {
  cat <<'SQL'
SELECT STRAIGHT_JOIN CAST(r.trx_mysql_thread_id AS CHAR) AS waiting_session, COALESCE(rt.processlist_user, '') AS waiting_user,
 COALESCE(rt.processlist_host, '') AS waiting_client, '' AS waiting_app, COALESCE(rt.processlist_db, '') AS waiting_database,
 COALESCE(rs.digest_text, '') AS waiting_query, CAST(COALESCE(TIMESTAMPDIFF(SECOND, r.trx_wait_started, NOW()), 0) AS CHAR) AS waited_seconds,
 CAST(b.trx_mysql_thread_id AS CHAR) AS blocking_session, COALESCE(bt.processlist_user, '') AS blocking_user,
 COALESCE(bt.processlist_host, '') AS blocking_client, '' AS blocking_app, COALESCE(bt.processlist_db, '') AS blocking_database,
 COALESCE(bs.digest_text, '') AS blocking_query, IF(bt.processlist_command = 'Sleep', '1', '0') AS blocking_idle,
 CAST(TIMESTAMPDIFF(SECOND, b.trx_started, NOW()) AS CHAR) AS blocking_seconds, COALESCE(l.object_name, '') AS object, COALESCE(l.lock_mode, '') AS lock_mode
FROM performance_schema.data_lock_waits w
 JOIN information_schema.INNODB_TRX r ON r.trx_id = w.requesting_engine_transaction_id
 JOIN information_schema.INNODB_TRX b ON b.trx_id = w.blocking_engine_transaction_id
 LEFT JOIN performance_schema.data_locks l ON l.engine_lock_id = w.requesting_engine_lock_id
 LEFT JOIN performance_schema.threads rt ON rt.processlist_id = r.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads bt ON bt.processlist_id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.events_statements_current rs ON rs.thread_id = rt.thread_id AND COALESCE(rs.nesting_event_type, '') <> 'STATEMENT'
 LEFT JOIN performance_schema.events_statements_current bs ON bs.thread_id = bt.thread_id AND COALESCE(bs.nesting_event_type, '') <> 'STATEMENT'
LIMIT 200
SQL
}

# MariaDB and MySQL 5.7. Only MariaDB can replace the values itself; 5.7 has its statistics on by default.
old_mysql_blocks_sql() {
  waiting=NULL blocking=NULL
  if [ "$db_kind" = mariadb ]; then
    values=$(
      cat <<'REGEXP'
(?s)/[*].*?[*]/|(--|#)[^\n]*|''([^''\\\\]|''''|\\\\.)*''?|"([^"\\\\]|\\\\.)*"?|(?<![\\w`])[0-9][\\w.]*
REGEXP
    )
    waiting="REGEXP_REPLACE(r.trx_query, '$values', '?')" blocking="REGEXP_REPLACE(b.trx_query, '$values', '?')"
  fi
  client() { echo "IF(LOCATE(':', $1.host) > 0, LEFT($1.host, CHAR_LENGTH($1.host) - 1 - CHAR_LENGTH(SUBSTRING_INDEX($1.host, ':', -1))), COALESCE($1.host, ''))"; }
  cat <<SQL
SELECT CAST(r.trx_mysql_thread_id AS CHAR) AS waiting_session, COALESCE(rp.user, '') AS waiting_user,
 $(client rp) AS waiting_client, '' AS waiting_app, COALESCE(rp.db, '') AS waiting_database,
 COALESCE(rs.digest_text, $waiting, '') AS waiting_query, CAST(COALESCE(TIMESTAMPDIFF(SECOND, r.trx_wait_started, NOW()), 0) AS CHAR) AS waited_seconds,
 CAST(b.trx_mysql_thread_id AS CHAR) AS blocking_session, COALESCE(bp.user, '') AS blocking_user,
 $(client bp) AS blocking_client, '' AS blocking_app, COALESCE(bp.db, '') AS blocking_database,
 COALESCE(bs.digest_text, $blocking, '') AS blocking_query, IF(bp.command = 'Sleep', '1', '0') AS blocking_idle,
 CAST(TIMESTAMPDIFF(SECOND, b.trx_started, NOW()) AS CHAR) AS blocking_seconds, COALESCE(l.lock_table, '') AS object, COALESCE(l.lock_mode, '') AS lock_mode
FROM information_schema.INNODB_LOCK_WAITS w
 JOIN information_schema.INNODB_TRX r ON r.trx_id = w.requesting_trx_id
 JOIN information_schema.INNODB_TRX b ON b.trx_id = w.blocking_trx_id
 LEFT JOIN information_schema.INNODB_LOCKS l ON l.lock_id = w.requested_lock_id
 LEFT JOIN information_schema.PROCESSLIST rp ON rp.id = r.trx_mysql_thread_id
 LEFT JOIN information_schema.PROCESSLIST bp ON bp.id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads rt ON rt.processlist_id = r.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads bt ON bt.processlist_id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.events_statements_current rs ON rs.thread_id = rt.thread_id AND COALESCE(rs.nesting_event_type, '') <> 'STATEMENT'
 LEFT JOIN performance_schema.events_statements_current bs ON bs.thread_id = bt.thread_id AND COALESCE(bs.nesting_event_type, '') <> 'STATEMENT'
LIMIT 200
SQL
}

# Only the longest match counts, so a quote within a comment or a name within a text does not end it.
postgresql_blocks_sql() {
  values=$(
    cat <<'REGEXP'
/\*([^*]|\*+[^*/])*\*+/|--[^\n]*|\m[eE]''(\\.|[^''\\])*''?|''([^'']|'''')*''?|\$\$([^$]|\$[^$])*\$\$|\$[A-Za-z_]\w*\$.*|(?<![\w$.])[0-9][\w.]*
REGEXP
  )
  text() { printf "coalesce(regexp_replace(%s.query, '%s', '?', 'g'), '')" "$1" "$values"; }
  cat <<SQL
SELECT w.pid::text AS waiting_session, coalesce(w.usename, '') AS waiting_user, coalesce(host(w.client_addr), '') AS waiting_client,
 coalesce(w.application_name, '') AS waiting_app, coalesce(w.datname, '') AS waiting_database, $(text w) AS waiting_query,
 coalesce(extract(epoch FROM now() - coalesce((to_jsonb(l) ->> 'waitstart')::timestamptz, w.query_start)), 0)::bigint::text AS waited_seconds,
 w.blocker::text AS blocking_session, coalesce(b.usename, '') AS blocking_user, coalesce(host(b.client_addr), '') AS blocking_client,
 coalesce(b.application_name, '') AS blocking_app, coalesce(b.datname, '') AS blocking_database, $(text b) AS blocking_query,
 CASE WHEN b.state LIKE 'idle in transaction%' THEN '1' ELSE '0' END AS blocking_idle,
 coalesce(extract(epoch FROM now() - b.xact_start), 0)::bigint::text AS blocking_seconds, '' AS object, coalesce(l.mode, '') AS lock_mode
FROM (SELECT *, unnest(pg_blocking_pids(pid)) AS blocker FROM pg_stat_activity WHERE wait_event_type = 'Lock') w
 LEFT JOIN pg_stat_activity b ON b.pid = w.blocker
 LEFT JOIN LATERAL (SELECT * FROM pg_locks WHERE pg_locks.pid = w.pid AND NOT granted LIMIT 1) l ON true
LIMIT 200
SQL
}

# SQL Server has no regular expressions, so a loop goes from one quote, comment or number to the next. What it cannot
# follow to its end, a text that was cut off or a comment in a comment, it drops to the end. Web leaves out the
# statistics of statements with @everyup_ in them.
sqlserver_blocks_sql() {
  cat <<'SQL'
SET NOCOUNT ON; SET DEADLOCK_PRIORITY LOW; SET LOCK_TIMEOUT 5000;
DECLARE @everyup_waits TABLE (waiter int, blocker int, seconds bigint, mode nvarchar(60));
DECLARE @everyup_sessions TABLE (id int PRIMARY KEY, idle bit, quoted bit, seconds int, login nvarchar(128), app nvarchar(128), db nvarchar(128), client nvarchar(48), raw nvarchar(max), query nvarchar(max));
INSERT INTO @everyup_waits SELECT TOP (100) session_id, blocking_session_id, wait_time / 1000, REPLACE(wait_type, 'LCK_M_', '') FROM sys.dm_exec_requests
 WHERE blocking_session_id > 0 AND blocking_session_id <> session_id AND wait_type LIKE 'LCK%' ORDER BY wait_time DESC;
INSERT INTO @everyup_sessions (id, idle, quoted, seconds, login, app, db, client, raw)
SELECT s.session_id, CASE WHEN r.session_id IS NULL THEN 1 ELSE 0 END, s.quoted_identifier,
 (SELECT MAX(DATEDIFF(SECOND, a.transaction_begin_time, GETDATE())) FROM sys.dm_tran_session_transactions t JOIN sys.dm_tran_active_transactions a ON a.transaction_id = t.transaction_id WHERE t.session_id = s.session_id),
 s.login_name, s.program_name, DB_NAME(COALESCE(r.database_id, s.database_id)), NULLIF(c.client_net_address, '<local machine>'),
 LEFT(CASE WHEN r.session_id IS NULL THEN q.text ELSE SUBSTRING(q.text, r.statement_start_offset / 2 + 1, CASE WHEN r.statement_end_offset <= 0 THEN 8000 ELSE (r.statement_end_offset - r.statement_start_offset) / 2 + 1 END) END, 8000)
FROM sys.dm_exec_sessions s
 OUTER APPLY (SELECT TOP (1) * FROM sys.dm_exec_requests WHERE session_id = s.session_id ORDER BY blocking_session_id DESC) r
 OUTER APPLY (SELECT TOP (1) client_net_address, most_recent_sql_handle FROM sys.dm_exec_connections WHERE session_id = s.session_id ORDER BY CASE WHEN most_recent_sql_handle IS NULL THEN 1 ELSE 0 END, last_read DESC) c
 OUTER APPLY sys.dm_exec_sql_text(COALESCE(r.sql_handle, c.most_recent_sql_handle)) q
WHERE s.session_id IN (SELECT waiter FROM @everyup_waits UNION SELECT blocker FROM @everyup_waits);
DECLARE @raw nvarchar(max), @rest nvarchar(max), @out nvarchar(max), @quoted bit, @at int, @end int, @depth int, @this nchar(1), @next nchar(1), @before nchar(1), @close nchar(1), @until datetime = DATEADD(SECOND, 3, GETDATE());
WHILE GETDATE() < @until
BEGIN
 SET @raw = NULL;
 SELECT TOP (1) @raw = raw, @quoted = quoted FROM @everyup_sessions WHERE query IS NULL AND raw IS NOT NULL;
 IF @raw IS NULL BREAK;
 SELECT @rest = @raw, @out = N'', @before = N' ', @depth = 1, @end = 1;
 IF @rest LIKE N'(@%'
 BEGIN
  WHILE @depth > 0
  BEGIN
   SET @at = PATINDEX(N'%[()]%', SUBSTRING(@rest, @end + 1, 8000));
   IF @at = 0 BREAK;
   SET @end = @end + @at;
   SET @depth = @depth + CASE SUBSTRING(@rest, @end, 1) WHEN N'(' THEN 1 ELSE -1 END;
  END;
  IF @depth = 0 SET @rest = SUBSTRING(@rest, @end + 1, 8000);
 END;
 WHILE DATALENGTH(@rest) > 0
 BEGIN
  SET @at = PATINDEX(N'%[''"/0-9[-]%' COLLATE Latin1_General_BIN, @rest COLLATE Latin1_General_BIN);
  IF @at = 0 BEGIN SET @out = @out + @rest; BREAK; END;
  IF @at > 1 SET @before = SUBSTRING(@rest, @at - 1, 1);
  SELECT @out = @out + LEFT(@rest, @at - 1), @this = SUBSTRING(@rest, @at, 1), @next = SUBSTRING(@rest, @at + 1, 1), @end = @at;
  IF @this IN (N'''', N'"', N'[')
  BEGIN
   SET @close = CASE @this WHEN N'[' THEN N']' ELSE @this END;
   SET @end = CHARINDEX(@close, @rest, @at + 1);
   WHILE @end > 0 AND SUBSTRING(@rest, @end + 1, 1) = @close SET @end = CHARINDEX(@close, @rest, @end + 2);
   IF @end = 0 SELECT @out = @out + N'?', @end = 8000;
   ELSE SET @out = @out + CASE WHEN @this = N'[' OR @this = N'"' AND @quoted = 1 THEN SUBSTRING(@rest, @at, @end - @at + 1) ELSE N'?' END;
  END
  ELSE IF @this = N'/' AND @next = N'*'
  BEGIN
   SET @end = CHARINDEX(N'*/', @rest, @at + 2) + 1;
   IF @end = 1 OR CHARINDEX(N'/*', SUBSTRING(@rest, @at + 2, @end - @at - 2)) > 0 SET @end = 8000;
   SET @out = @out + N' ';
  END
  ELSE IF @this = N'-' AND @next = N'-'
  BEGIN
   SET @end = CHARINDEX(NCHAR(10), @rest, @at);
   IF @end = 0 SET @end = 8000;
   SET @out = @out + N' ';
  END
  ELSE IF @this LIKE N'[0-9]'
  BEGIN
   SET @end = PATINDEX(N'%[^0-9A-Za-z_.]%' COLLATE Latin1_General_BIN, SUBSTRING(@rest, @at, 8000) COLLATE Latin1_General_BIN) + @at - 2;
   IF @end < @at SET @end = 8000;
   SET @out = @out + CASE WHEN @before LIKE N'[0-9A-Za-z_@#]' COLLATE Latin1_General_BIN OR UNICODE(@before) > 127 THEN SUBSTRING(@rest, @at, @end - @at + 1) ELSE N'?' END;
  END
  ELSE SET @out = @out + @this;
  SELECT @before = SUBSTRING(@rest, @end, 1), @rest = SUBSTRING(@rest, @end + 1, 8000);
 END;
 UPDATE @everyup_sessions SET query = LEFT(@out, 4000) WHERE raw = @raw AND quoted = @quoted;
END;
SELECT CAST(w.waiter AS varchar(11)) AS waiting_session, COALESCE(a.login, '') AS waiting_user, COALESCE(a.client, '') AS waiting_client, COALESCE(a.app, '') AS waiting_app,
 COALESCE(a.db, '') AS waiting_database, COALESCE(a.query, '') AS waiting_query, CAST(w.seconds AS varchar(20)) AS waited_seconds,
 CAST(w.blocker AS varchar(11)) AS blocking_session, COALESCE(b.login, '') AS blocking_user, COALESCE(b.client, '') AS blocking_client, COALESCE(b.app, '') AS blocking_app,
 COALESCE(b.db, '') AS blocking_database, COALESCE(b.query, '') AS blocking_query, CAST(COALESCE(b.idle, 0) AS char(1)) AS blocking_idle,
 CAST(COALESCE(b.seconds, 0) AS varchar(11)) AS blocking_seconds, '' AS object, w.mode AS lock_mode
FROM @everyup_waits w LEFT JOIN @everyup_sessions a ON a.id = w.waiter LEFT JOIN @everyup_sessions b ON b.id = w.blocker
SQL
}

# ---- The Collector's configuration

# V$SQL keeps a query as it was sent, here without line ends: a "--" comment goes on to its end. A q'...' text can end
# in many ways, so everything from it on is replaced. ALTER SYSTEM KILL SESSION takes the session as it is here.
oracle_blocks_sql() {
  cat <<'SQL'
SELECT w.sid || ',' || w.serial# AS "waiting_session", COALESCE(w.username, ' ') AS "waiting_user", COALESCE(w.machine, ' ') AS "waiting_client",
 COALESCE(w.module, w.program, ' ') AS "waiting_app", SYS_CONTEXT('USERENV', 'CON_NAME') AS "waiting_database",
 COALESCE((SELECT MAX(REGEXP_REPLACE(q.sql_text, '/\*([^*]|\*+[^*/])*(\*+/|$)|--.*|[nN]?[qQ]''.*|''([^'']|'''')*(''|$)|(^|[^A-Za-z0-9_$#.:"''])[0-9][0-9A-Za-z_.]*', '\5?', 1, 0, 'n')) FROM v$sql q WHERE q.sql_id = w.sql_id), ' ') AS "waiting_query", TO_CHAR(w.seconds_in_wait) AS "waited_seconds",
 COALESCE(b.sid || ',' || NULLIF(TO_CHAR(b.serial#), ''), TO_CHAR(w.blocking_session)) AS "blocking_session", COALESCE(b.username, ' ') AS "blocking_user",
 COALESCE(b.machine, ' ') AS "blocking_client", COALESCE(b.module, b.program, ' ') AS "blocking_app", SYS_CONTEXT('USERENV', 'CON_NAME') AS "blocking_database",
 COALESCE((SELECT MAX(REGEXP_REPLACE(q.sql_text, '/\*([^*]|\*+[^*/])*(\*+/|$)|--.*|[nN]?[qQ]''.*|''([^'']|'''')*(''|$)|(^|[^A-Za-z0-9_$#.:"''])[0-9][0-9A-Za-z_.]*', '\5?', 1, 0, 'n')) FROM v$sql q WHERE q.sql_id = COALESCE(b.sql_id, b.prev_sql_id)), ' ') AS "blocking_query", CASE b.status WHEN 'INACTIVE' THEN '1' ELSE '0' END AS "blocking_idle",
 TO_CHAR(COALESCE(ROUND((SYSDATE - t.start_date) * 86400), 0)) AS "blocking_seconds",
 COALESCE((SELECT MAX(o.object_name) FROM dba_objects o WHERE o.object_id = w.row_wait_obj#), ' ') AS "object",
 DECODE(MOD(w.p1, 65536), 2, 'ROW SHARE', 3, 'ROW EXCLUSIVE', 4, 'SHARE', 5, 'SHARE ROW EXCLUSIVE', 6, 'EXCLUSIVE', ' ') AS "lock_mode"
FROM v$session w LEFT JOIN v$session b ON b.sid = w.blocking_session LEFT JOIN v$transaction t ON t.ses_addr = b.saddr
WHERE w.blocking_session IS NOT NULL AND w.event LIKE 'enq%' FETCH FIRST 200 ROWS ONLY
SQL
}

oracle_sql() {
  cat <<'SQL'
SELECT ROUND((SYSDATE - startup_time) * 86400) AS "uptime",
 (SELECT COUNT(*) FROM v$session WHERE blocking_session IS NOT NULL AND event LIKE 'enq%') AS "blocked",
 (SELECT COALESCE(ROUND((SYSDATE - MIN(start_date)) * 86400), 0) FROM v$transaction) AS "longest" FROM v$instance
SQL
}

yaml_list() { echo "$*" | sed 's/ /, /g'; }

receiver_metrics() {
  echo "    metrics:"
  for metric in $1; do echo "      $db_metrics.$metric: {enabled: true}"; done
  for metric in $2; do echo "      $db_metrics.$metric: {enabled: false}"; done
}

# The sum of the values that SQL of our own measures: pairs of column and metric, with the unit.
sql_metrics() {
  printf '      - sql: %s\n' "$(yaml_string "$(printf '%s' "$1" | tr '\n' ' ')")"
  echo "        metrics:"
  attributes=$3
  for value in $2; do
    column=${value%%:*} metric=${value#*:} unit=
    case "$metric" in *:*) unit=${metric#*:} metric=${metric%%:*} ;; esac
    echo "          - {metric_name: $metric, value_column: $column${unit:+, unit: $unit}${attributes:+, attribute_columns: [$attributes]}}"
    attributes=
  done
}

sql_logs() {
  printf '      - sql: %s\n' "$(yaml_string "$(printf '%s' "$1" | tr '\n' ' ')")"
  echo "        logs: [{body_column: waiting_session, attribute_columns: [$(yaml_list "$block_columns")]}]"
}

asks_sql() { case "$db_kind" in redis | mongodb | elasticsearch) return 1 ;; esac }
has_queries() { case "$db_kind" in redis | elasticsearch) return 1 ;; esac }

# Writes the whole file to standard output. $1 is the exporter.
write_db() {
  # PostgreSQL's receiver does not check the certificate unless it is told to.
  case "$db_tls" in
    verify) tls='{insecure: false, insecure_skip_verify: false}' mysql_tls='&tls=true' ssl=verify-full mssql_tls='encrypt=true&trustservercertificate=false' ;;
    unchecked) tls='{insecure: false, insecure_skip_verify: true}' mysql_tls='&tls=skip-verify' ssl=require mssql_tls='encrypt=true&trustservercertificate=true' ;;
    *) tls='{insecure: true}' mysql_tls='' ssl=disable mssql_tls='encrypt=disable' ;;
  esac
  cat <<YAML
# Written by the EveryUp install command. Running the command again replaces this file.
# account: $db_account
YAML
  case "$db_kind" in sqlserver | oracle | mongodb | elasticsearch)
    cat <<YAML
#   endpoint: $(yaml_string "$db_endpoint")
#   username: $(yaml_string "$db_user")
#   password: $(yaml_string "$db_password")
YAML
    ;;
  esac
  if [ "$db_kind" = oracle ]; then
    case "$db_tls" in verify) oracle_tls='&SSL=true&SSL+VERIFY=true' ;; unchecked) oracle_tls='&SSL=true&SSL+VERIFY=false' ;; *) oracle_tls='' ;; esac
    source="oracle://$db_user:$db_password@$db_endpoint?CONNECTION+TIMEOUT=10$oracle_tls"
    cat <<YAML
receivers:
  $db_receiver/everyup-db-$db:
    datasource: $(yaml_string "$source")
    collection_interval: 30s
YAML
  elif [ "$db_kind" = mongodb ]; then
    # Only this one: the other members of a replica set are databases of their own. Without the two
    # limits, the Collector takes a minute to stop while MongoDB does not answer.
    cat <<YAML
receivers:
  $db_receiver/everyup-db-$db:
    hosts: [{endpoint: $(yaml_string "$db_endpoint/?serverSelectionTimeoutMS=5000")}]
    direct_connection: true
    timeout: 10s
    username: $(yaml_string "$db_user")
    password: $(yaml_string "$db_password")
    tls: $tls
    collection_interval: 30s
YAML
  elif [ "$db_kind" = elasticsearch ]; then
    scheme=https
    if [ "$db_tls" = off ]; then scheme=http; fi
    cat <<YAML
receivers:
  $db_receiver/everyup-db-$db:
    endpoint: $(yaml_string "$scheme://$db_endpoint")
    username: $(yaml_string "$db_user")
    password: $(yaml_string "$db_password")
    tls: $tls
    collection_interval: 30s
YAML
  elif [ "$db_kind" = sqlserver ]; then
    # Only this form says how to encrypt. TCP is named because a receiver that cannot use a protocol stops the Collector.
    source="sqlserver://$db_user:$db_password@${db_endpoint%%/*}?protocol=tcp&app+name=EveryUp&dial+timeout=10&$mssql_tls"
    if [ "$db_azure" = true ]; then source="$source&database=$(printf '%s' "${db_endpoint#*/}" | sed 's/ /%20/g')"; fi
    cat <<YAML
receivers:
  $db_receiver/everyup-db-$db:
    datasource: $(yaml_string "$source")
    collection_interval: 30s
YAML
  else
    cat <<YAML
receivers:
  $db_receiver/everyup-db-$db:
    endpoint: $(yaml_string "$db_endpoint")
    transport: $db_transport
    username: $(yaml_string "$db_user")
    password: $(yaml_string "$db_password")
    tls: $tls
    collection_interval: 30s
YAML
  fi
  receivers=$db_receiver/everyup-db-$db
  case "$db_kind" in
    mysql | mariadb)
      wanted="query.count query.execution.time innodb.transaction.active.duration.max innodb.row_lock.wait.count"
      if [ "$db_replication" = receiver ]; then wanted="$wanted replica.time_behind_source replica.thread.running"; fi
      receiver_metrics "$wanted" \
        "buffer_pool.data_pages buffer_pool.page_flushes buffer_pool.pages double_writes handlers index.io.wait.count index.io.wait.time locks log_operations mysqlx_connections opened_resources operations page_operations prepared_statements row_locks row_operations sorts table.io.wait.count table.io.wait.time tmp_resources"
      cat <<YAML
    resource_attributes: {db.system.name: {enabled: true}}
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50}
  sql_query/everyup-db-$db:
    driver: mysql
    datasource: $(yaml_string "$db_user:$db_password@$db_transport($db_endpoint)/?timeout=10s$mysql_tls")
YAML
      sql=$(mysql_sql) values=$mysql_values attributes=version
      if [ "$db_kind" = mysql ] && db_at_least 8.0; then blocks=$(mysql_blocks_sql); else blocks=$(old_mysql_blocks_sql); fi
      ;;
    postgresql)
      wanted="blks_hit blks_read deadlocks wal.delay" events="{}"
      if [ "$db_stats" = true ]; then wanted="$wanted query.execution.time" events="{db.server.top_query: {enabled: true}}"; fi
      receiver_metrics "$wanted" \
        "bgwriter.buffers.allocated bgwriter.buffers.writes bgwriter.checkpoint.count bgwriter.duration bgwriter.maxwritten blocks_read commits database.count index.scans index.size operations replication.data_delay rollbacks rows table.count table.size table.vacuum.count wal.age wal.lag"
      socket=$db_host
      if [ "$db_transport" = unix ]; then socket=/${db_endpoint%:*}; fi
      # An EXPLAIN of each query would leave errors in the database's log, and its result is not stored.
      cat <<YAML
    resource_attributes: {db.system.version: {enabled: true}}
    exclude_databases: [rdsadmin, azure_maintenance, azure_sys, cloudsqladmin, alloydbadmin, alloydbmetadata]
    events: $events
    top_query_collection: {collection_interval: 60s, top_n_query: 50, max_explain_each_interval: 0}
  sql_query/everyup-db-$db:
    driver: postgres
    datasource: $(yaml_string "host='$socket' port=$db_port user='$db_user' password='$db_password' dbname=postgres sslmode=$ssl connect_timeout=10")
YAML
      sql=$(postgresql_sql) values=$postgresql_values attributes= blocks=$(postgresql_blocks_sql)
      ;;
    sqlserver)
      wanted="batch.request.rate deadlock.rate memory.usage processes.blocked transaction.longest_running_time"
      if [ "$db_azure" = false ]; then wanted="$wanted availability_group.database_replica.secondary_lag"; fi
      receiver_metrics "$wanted" \
        "batch.sql_compilation.rate batch.sql_recompilation.rate lock.wait.rate lock.wait_time.avg page.checkpoint.flush.rate page.lazy_write.rate page.life_expectancy page.operation.rate page.split.rate transaction.rate transaction.write.rate transaction_log.flush.data.rate transaction_log.flush.rate transaction_log.flush.wait.rate transaction_log.growth.count transaction_log.shrink.count transaction_log.usage"
      cat <<YAML
    resource_attributes: {db.system.version: {enabled: true}}
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50}
  sql_query/everyup-db-$db:
    driver: sqlserver
    datasource: $(yaml_string "$source")
YAML
      sql=$(sqlserver_sql) values=$sqlserver_values attributes= blocks=$(sqlserver_blocks_sql)
      ;;
    redis)
      receiver_metrics "cmd.usec cmd.calls maxmemory" \
        "clients.max_input_buffer clients.max_output_buffer commands connections.received connections.rejected cpu.time db.avg_ttl db.expires latest_fork memory.fragmentation_ratio memory.lua memory.peak memory.rss net.input net.output rdb.changes_since_last_save replication.backlog_first_byte_offset replication.offset"
      ;;
    oracle)
      receiver_metrics "sql_service.response.duration buffer_cache.utilization sga.usage" \
        "cpu_time dml_locks.limit dml_locks.usage enqueue_locks.limit enqueue_locks.usage enqueue_resources.limit enqueue_resources.usage exchange_deadlocks hard_parses logical_reads parse_calls processes.limit processes.usage tablespace_size.limit transactions.limit transactions.usage user_commits user_rollbacks"
      cat <<YAML
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50}
  sql_query/everyup-db-$db:
    driver: oracle
    datasource: $(yaml_string "$source")
YAML
      sql=$(oracle_sql) values=$oracle_values attributes= blocks=$(oracle_blocks_sql)
      ;;
    mongodb)
      receiver_metrics "operation.latency.count operation.latency.time wtcache.bytes.read lock.deadlock.count replica_set.lag uptime global_lock.queue.count" \
        "collection.count cursor.count cursor.timeout.count data.size database.count document.operation.count extent.count global_lock.time index.access.count index.count index.size network.io.receive network.io.transmit network.request.count object.count operation.count operation.time session.count"
      cat <<YAML
    resource_attributes: {db.system.version: {enabled: true}}
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50, max_explain_each_interval: 0}
YAML
      ;;
    elasticsearch)
      receiver_metrics "" \
        "breaker.memory.estimated breaker.memory.limit breaker.tripped indexing_pressure.memory.limit indexing_pressure.memory.total.primary_rejections indexing_pressure.memory.total.replica_rejections memory.indexing_pressure node.cache.count node.cache.evictions node.cache.memory.usage node.cluster.connections node.cluster.io node.disk.io.write node.documents node.fs.disk.available node.fs.disk.free node.fs.disk.total node.ingest.documents node.ingest.documents.current node.ingest.operations.failed node.open_files node.pipeline.ingest.documents.current node.pipeline.ingest.documents.preprocessed node.pipeline.ingest.operations.failed node.script.cache_evictions node.script.compilation_limit_triggered node.script.compilations node.shards.data_set.size node.shards.reserved.size node.thread_pool.tasks.finished node.thread_pool.tasks.queued node.thread_pool.threads node.translog.operations node.translog.size node.translog.uncommitted.size os.cpu.load_avg.15m os.cpu.load_avg.1m os.cpu.load_avg.5m os.cpu.usage os.memory"
      for metric in classes.loaded gc.collections.count gc.collections.elapsed memory.heap.committed memory.nonheap.committed memory.nonheap.used memory.pool.max memory.pool.used threads.count; do
        echo "      jvm.$metric: {enabled: false}"
      done
      printf '    skip_cluster_metrics: true\n    indices: []\n'
      ;;
  esac
  if asks_sql; then
    receivers="$receivers, sql_query/everyup-db-$db"
    cat <<YAML
    collection_interval: 30s
    timeout: 10s
    max_open_conn: 1
    queries:
YAML
    sql_metrics "$sql" "$values" "$attributes"
    if [ "$db_kind" = mysql ] && [ "$db_replication" = sql ]; then
      sql_metrics "$(replication_sql)" running:db.replication.running ""
      sql_metrics "SHOW REPLICA STATUS" Seconds_Behind_Source:db.replication.lag:s ""
    fi
    if [ "$db_kind" = postgresql ] && [ "$db_stats" = true ]; then
      sql_metrics "SELECT coalesce(sum(calls), 0)::bigint AS calls FROM pg_stat_statements(false)" calls:db.queries ""
    fi
    sql_logs "$blocks"
  fi
  if has_queries; then
    # Web tells by the run that PostgreSQL's first statistics are those since the database started.
    cat <<YAML
processors:
  transform/everyup-db-$db:
    error_mode: ignore
    log_statements:
      - set(resource.attributes["everyup.run"], "run \${env:INVOCATION_ID}")
      - delete_key(log.attributes, "mysql.query_plan")
      - delete_key(log.attributes, "postgresql.query_plan")
      - delete_key(log.attributes, "sqlserver.query_plan")
      - delete_key(log.attributes, "oracledb.query_plan")
      - delete_key(log.attributes, "mongodb.explain_plan.text")
      - delete_key(log.attributes, "mongodb.operation.comment")
YAML
  fi
  echo exporters:
  if [ "$1" = debug ]; then
    exporter=debug
    echo "  debug: {verbosity: detailed, sampling_initial: 100000}"
  else
    exporter=otlp_http/everyup-db-$db
    cat <<YAML
  $exporter:
    endpoint: "$base_url/api/v1/otlp/databases/$db"
    headers:
      Authorization: "Bearer $EVERYUP_API_KEY"
YAML
  fi
  cat <<YAML
service:
  pipelines:
    metrics/everyup-db-$db:
      receivers: [$receivers]
      exporters: [$exporter]
YAML
  if has_queries; then
    cat <<YAML
    logs/everyup-db-$db:
      receivers: [$receivers]
      processors: [transform/everyup-db-$db]
      exporters: [$exporter]
YAML
  fi
  own_metrics_off
}

# ---- Connecting

# Runs a second Collector for some seconds with exactly the settings that are about to be used, as the same user.
# What it reads and what goes wrong is in $work/trial. Nothing is sent.
try_db() {
  trial=$conf_dir/.everyup-db-trial.yaml
  (others='' && write_db debug) >"$trial"
  protect "$trial"
  # A receiver and, where it is asked, SQL of our own.
  first=$db_metrics.uptime second=db.query_stats
  case "$db_kind" in
    postgresql) first=postgresql.backends ;;
    sqlserver) first=sqlserver.user.connection.count second=db.uptime ;;
    redis) second=redis.uptime ;;
    oracle) first=oracledb.sessions.usage second=db.uptime ;;
    mongodb) second=$first ;;
    elasticsearch) first=elasticsearch.node.http.connections second=$first ;;
  esac
  : >"$work/trial"
  systemd-run --quiet --collect --wait --pipe --unit=everyup-db-trial -p "User=$service" -p RuntimeMaxSec=40 \
    /usr/bin/otelcol-contrib "--config=$trial" </dev/null 2>&1 | cat >"$work/trial" &
  waited=0
  while [ "$waited" -lt 25 ]; do
    sleep 1
    waited=$((waited + 1))
    if grep -q "Name: $first\$" "$work/trial" && grep -q "Name: $second\$" "$work/trial"; then break; fi
    if [ "$waited" -ge 6 ] && [ -n "$(trial_errors)" ]; then break; fi
  done
  # The other values of the same round.
  sleep 1
  systemctl stop everyup-db-trial.service 2>/dev/null || true
  wait
  rm -f "$trial"
  grep -q "Name: $first\$" "$work/trial"
}

# The errors in the database's words. EXPLAIN is what the account is not allowed on purpose.
trial_errors() {
  grep -E '	(error|warn|fatal)	|^Error: |^[0-9/]+ .* error' "$work/trial" | grep -viE 'explain|version could not be detected' |
    sed -n 's/.*"error": "\(\([^"\\]\|\\.\)*\)".*/\1/p; s/^Error: //p; s/^.*finished with error: //p' |
    sed 's/\\"/"/g; s/^scraper: //; s/^getTopQuery failed getting log rows: //; s/; Error .*//' | cut -c1-300 | sort -u
}

trial_value() { grep -A 12 "Name: $1\$" "$work/trial" | sed -n 's/^Value: //p' | head -n 1; }

# Why it did not work: password, encryption, permission or address.
explain_db() {
  errors=$(trial_errors)
  case "$errors" in
    *"Access denied for user"* | *"password authentication failed"* | *WRONGPASS* | *NOAUTH* | *"invalid password"* | *"invalid username-password"* | *"no password is set"* | *"does not exist"* | *"Login failed"* | *"Cannot open database"* | *ORA-01017* | *ORA-28000* | *AuthenticationFailed* | *"requires authentication"* | *"status 401"*)
      reason=password text="The database did not accept ${db_user:+the user $db_user with }this password." ;;
    *"no pg_hba.conf entry"* | *"is not allowed to connect"* | *"is blocked because"*)
      reason=refused text="The database does not let this server log in. Allow $db_user from this server's address (PostgreSQL: pg_hba.conf)." ;;
    *ORA-12514* | *ORA-12505*) reason=address text="This Oracle has no service with the name ${db_endpoint#*/}. Run the command again with another name." ;;
    *x509* | *certificate*) reason=certificate text="The certificate of the database could not be checked." ;;
    *"does not support TLS"* | *"SSL is not enabled"* | *"server does not support encryption"* | *"does not look like a TLS handshake"* | *"cannot read handshake packet"* | *EOF* | *"connection reset"*)
      reason=plain text="The encrypted connection could not be set up." ;;
    *"no such host"* | *"server misbehaving"*) reason=address text="There is no server with the name $db_host." ;;
    *"connection refused"* | *"unable to open tcp connection"* | *timeout* | *"deadline exceeded"* | *"no route"* | *unreachable* | *"no such file"* | *"bad connection"*)
      reason=address text="Nothing answers at $db_endpoint. Check that the database is running, and the address, port and firewall." ;;
    *denied* | *NOPERM* | *privilege* | *permission* | *"not authorized"* | *ORA-00942* | *"status 403"*) reason=permission text="The account lacks a permission." ;;
    *) reason=other text="The connection did not work." ;;
  esac
  if [ -n "$errors" ]; then text="$text
$(printf '%s\n' "$errors" | head -n 3 | sed 's/^/  /')"; fi
}

not_encrypted="The database does not offer encryption, so the connection is not encrypted."

# Redis without encryption does not answer the start of an encrypted connection at all, but this it does.
redis_in_plain() { printf 'PING\r\n' | curl -s --max-time 2 "telnet://$db_endpoint" 2>/dev/null | grep -qE '^(\+PONG|-[A-Z]+ )'; }

# Whether the database starts an encrypted connection, for those that answer nothing understandable when they do not.
speaks_tls() {
  encrypted=$(curl -sk --max-time 5 -o /dev/null -w '%{time_appconnect}' "https://${db_endpoint%%/*}/" 2>/dev/null </dev/null) || true
  case "$encrypted" in *[1-9]*) ;; *) return 1 ;; esac
}

# With encryption and a checked certificate if the database has it, otherwise with less, and says so.
connect_db() {
  db_tls=verify
  if [ "$db_local" = true ]; then db_tls=off; elif [ "$db_kind" = redis ] && redis_in_plain; then
    note_tls=$not_encrypted
    db_tls=off
  fi
  case "$db_kind" in oracle | mongodb | elasticsearch)
    if speaks_tls; then
      # On this server, the certificate it made itself is fine.
      if [ "$db_local" = true ]; then db_tls=unchecked; fi
    elif [ "$db_local" = false ]; then
      note_tls=$not_encrypted
      db_tls=off
    fi
    ;;
  esac
  while ! try_db; do
    explain_db
    case "$reason $db_tls" in
      "certificate verify")
        note_tls="The connection is encrypted, but this server cannot check the certificate of the database. To have it checked, add the certificate authority of the database to this server's list and run this command again."
        db_tls=unchecked
        ;;
      # A SQL Server that encrypts every connection hangs up. On this server, the certificate it made itself is fine.
      "certificate off" | "plain off")
        if [ "$db_kind" != sqlserver ] || [ "$db_local" != true ]; then return 1; fi
        db_tls=unchecked
        ;;
      "plain verify" | "plain unchecked")
        if [ "$db_local" = true ]; then return 1; fi
        note_tls=$not_encrypted
        db_tls=off
        ;;
      *) return 1 ;;
    esac
  done
}

# The script itself arrives on standard input, so questions go to the terminal.
ask() {
  printf '%s' "$1" >/dev/tty
  IFS= read -r answer </dev/tty || die "No answer. Nothing was changed."
}

ask_hidden() {
  trap 'stty echo </dev/tty; exit 130' INT
  stty -echo </dev/tty 2>/dev/null || true
  ask "$1"
  stty echo </dev/tty 2>/dev/null || true
  trap 'exit 130' INT
  printf '\n' >/dev/tty
}

# It has what a password policy may ask for, and nothing that SQL, YAML or a connection string reads differently. Oracle
# takes up to 30 characters before version 23.
new_password() { printf '%sAa1-' "$(od -An -N 12 -tx1 /dev/urandom | tr -d ' \n')"; }

# One Collector has up to 10 connections open at a time, and a second one tries out a change.
mysql_account_sql() {
  role="PROCESS, REPLICATION CLIENT"
  if [ "$db_kind" = mariadb ] && db_at_least 10.5; then role="PROCESS, SLAVE MONITOR"; fi
  cat <<SQL
CREATE USER IF NOT EXISTS '$db_user'@'$1' IDENTIFIED BY '$db_password';
ALTER USER '$db_user'@'$1' IDENTIFIED BY '$db_password' WITH MAX_USER_CONNECTIONS 20;
GRANT $role ON *.* TO '$db_user'@'$1';
GRANT SELECT ON performance_schema.* TO '$db_user'@'$1';
SQL
}

# Since 2022 the permission is a part of the old one. Managed Instance keeps the old name, and says that it is version 12.
sqlserver_account_sql() {
  if [ "$db_azure" = true ]; then
    say "Run this in SQL Server as the server's administrator, in the database master:"
  else
    say "Run this in SQL Server as an administrator:"
  fi
  cat <<SQL

IF SUSER_ID('$db_user') IS NULL CREATE LOGIN [$db_user] WITH PASSWORD = '$db_password';
ELSE ALTER LOGIN [$db_user] WITH PASSWORD = '$db_password';
SQL
  if [ "$db_azure" = true ]; then
    cat <<SQL
ALTER SERVER ROLE [##MS_ServerStateReader##] ADD MEMBER [$db_user];

Then this in the database ${db_endpoint#*/}:

IF USER_ID('$db_user') IS NULL CREATE USER [$db_user] FOR LOGIN [$db_user];
SQL
  else
    cat <<SQL
DECLARE @grant nvarchar(200) = 'GRANT VIEW SERVER ' + CASE WHEN CAST(PARSENAME(CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(20)), 4) AS int) >= 16 THEN 'PERFORMANCE ' ELSE '' END + 'STATE TO [$db_user]';
EXEC (@grant);

It has to allow logins with a password (SQL Server and Windows Authentication mode).
SQL
  fi
}

# The password would expire after 180 days in most databases, so the account has a profile of its own.
oracle_account_sql() {
  cat <<SQL
CREATE PROFILE $db_user LIMIT PASSWORD_LIFE_TIME UNLIMITED;
CREATE USER $db_user IDENTIFIED BY "$db_password" PROFILE $db_user;
ALTER USER $db_user IDENTIFIED BY "$db_password";
GRANT CREATE SESSION TO $db_user;
SQL
  for view in V_\$SESSION V_\$SYSSTAT V_\$SYSMETRIC V_\$CON_SYSMETRIC V_\$RESOURCE_LIMIT V_\$OSSTAT V_\$SGAINFO V_\$INSTANCE V_\$DATABASE V_\$CONTAINERS V_\$SQL \
    V_\$SQL_PLAN_STATISTICS_ALL V_\$LOCK V_\$PROCESS V_\$PARAMETER V_\$TRANSACTION DBA_OBJECTS DBA_PROCEDURES DBA_TABLESPACES DBA_DATA_FILES DBA_TABLESPACE_USAGE_METRICS; do
    case "${db_host:-}" in
      # Amazon's administrator cannot give these away itself.
      *.rds.amazonaws.com*) echo "EXEC rdsadmin.rdsadmin_util.grant_sys_object('$view', UPPER('$db_user'), 'SELECT');" ;;
      *) echo "GRANT SELECT ON SYS.$view TO $db_user;" ;;
    esac
  done
}

mongodb_account_js() {
  echo "try { db.getSiblingDB('admin').dropUser('$db_user') } catch (e) {}; db.getSiblingDB('admin').createUser({user: '$db_user', pwd: '$db_password', roles: ['clusterMonitor']})"
}

elasticsearch_role() { echo '{"cluster": ["monitor"]}'; }
elasticsearch_user() { echo "{\"password\": \"$db_password\", \"roles\": [\"$db_user\"]}"; }

elasticsearch_account() {
  url=https unchecked=
  case "$db_tls" in off) url=http ;; unchecked) unchecked=" -k" ;; esac
  for call in "role/$db_user' -d '$(elasticsearch_role)" "user/$db_user' -d '$(elasticsearch_user)"; do
    echo "curl$unchecked -u elastic -X PUT -H 'Content-Type: application/json' '$url://$db_endpoint/_security/$call'"
  done
}

as_mysql_admin() {
  client=$(command -v mysql || command -v mariadb) || return 1
  "$client" --batch --skip-column-names --connect-timeout=5 "$@"
}

as_postgres() { (cd / && runuser -u postgres -- psql -XAtq -v ON_ERROR_STOP=1 -p "$db_port" -d postgres "$@"); }

# Logs in as the administrator where the database lets root in without a password, and makes the account. The account
# is this server's own, so it is not written to the log that replicas follow.
mysql_account() {
  found=$(as_mysql_admin -e "SELECT VERSION(), @@port, @@socket" 2>/dev/null </dev/null) || return 1
  [ "$(printf '%s' "$found" | cut -f 2)" = "$db_port" ] || return 1
  read_db_version "$(printf '%s' "$found" | cut -f 1)"
  db_endpoint=$(printf '%s' "$found" | cut -f 3) db_transport=unix db_account=mysql
  if [ "$(as_mysql_admin -e "SELECT COUNT(*) FROM mysql.user WHERE user = 'everyup' AND host = 'localhost'" </dev/null)" = 0 ]; then db_created=true; fi
  { echo "SET SESSION sql_log_bin = 0;" && mysql_account_sql localhost; } | as_mysql_admin 2>"$work/sql" ||
    die "$(db_label) did not let root make the account:
$(cat "$work/sql")"
  say "Made the account everyup in $(db_label). It can read statistics, not the data of your apps."
}

postgresql_account() {
  socket=$(as_postgres -c "SHOW unix_socket_directories" 2>/dev/null </dev/null) || return 1
  socket=${socket%%,*} db_user=$service db_account="postgresql $service"
  db_endpoint=${socket#/}:$db_port db_transport=unix
  new_role() {
    if [ -z "$(as_postgres -c "SELECT 1 FROM pg_roles WHERE rolname = '$db_user'" </dev/null)" ]; then
      if [ "$(as_postgres -c "SELECT pg_is_in_recovery()" </dev/null)" = t ]; then
        die "This PostgreSQL is a standby, which has the accounts of its primary. Run this on the primary as postgres, then this command again:
CREATE ROLE \"$db_user\" LOGIN CONNECTION LIMIT 20;
GRANT pg_monitor TO \"$db_user\";
Nothing was changed."
      fi
      echo "CREATE ROLE \"$db_user\" LOGIN CONNECTION LIMIT 20;" | as_postgres 2>"$work/sql" || die "PostgreSQL did not let postgres make the account:
$(cat "$work/sql")"
      db_created=true
    fi
    if [ "$(as_postgres -c "SELECT pg_is_in_recovery()" </dev/null)" = f ]; then echo "SET log_statement = 'none'; SET pg_stat_statements.track = 'none'; GRANT pg_monitor TO \"$db_user\";$1" | as_postgres 2>/dev/null; fi
  }
  new_role ""
  # The system tells PostgreSQL who it is, as for the postgres user. Where that is turned off, a password does.
  if ! (cd / && runuser -u "$service" -- psql -XAtqw -h "$socket" -p "$db_port" -d postgres -c "SELECT 1") >/dev/null 2>&1 </dev/null; then
    if [ "$db_created" = true ]; then drop_db_account; fi
    db_created=false db_user=everyup db_account="postgresql everyup"
    new_role "ALTER ROLE everyup PASSWORD '$db_password';"
  fi
  say "Made the account $db_user in PostgreSQL. It can read statistics, not the data of your apps."
  case "$(as_postgres -c "SHOW shared_preload_libraries" </dev/null)" in *pg_stat_statements*)
    if [ -z "$(as_postgres -c "SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'" </dev/null)" ]; then
      as_postgres -c "CREATE EXTENSION pg_stat_statements" >/dev/null 2>&1 </dev/null && say "Turned on the extension pg_stat_statements in the database postgres."
    fi ;;
  esac
}

# Set back what was made when the connection fails after all, or when the database is disconnected.
drop_db_account() {
  case "$db_account" in
    mysql) echo "SET SESSION sql_log_bin = 0; DROP USER IF EXISTS 'everyup'@'localhost';" | as_mysql_admin 2>/dev/null ;;
    postgresql\ *) echo "DROP ROLE IF EXISTS \"${db_account#* }\";" | as_postgres 2>/dev/null ;;
  esac
}

# shellcheck disable=SC2329 # called by finish
restore_db() {
  systemctl stop everyup-db-trial.service 2>/dev/null || true
  rm -f "$conf_dir/.everyup-db-trial.yaml"
  if [ "$db_created" = true ]; then drop_db_account || true; fi
  if [ "$db_written" = true ]; then restore_previous; fi
}

# The account by hand: shows what to run, and goes on when it works.
#
# The name is this database's own. A replica gets the accounts of its source, and two servers can read the same
# database: with one name for all, the password of the last would lock out the others.
account_by_hand() {
  own_user=everyup_$(printf '%s' "$db" | tr -d - | tr '[:upper:]' '[:lower:]' | cut -c1-8)
  db_user=$own_user db_account=hand
  greet_db || die "Nothing answers at $db_endpoint. Check that $(db_label) is running, and the address, port and firewall. Nothing was changed."
  (: </dev/tty) 2>/dev/null || die "This database needs a step by hand. Run the command in a terminal. Nothing was changed."
  # Oracle refuses a wrong service name before it asks who it is.
  if [ "$db_kind" = oracle ] && ! connect_db && [ "$reason" = address ]; then die "$text
Nothing was changed."; fi
  {
    say ""
    case "$db_kind" in
      mysql | mariadb)
        say "Run this in $(db_label) as an administrator. If this is a read-only replica, run it on its source:"
        say ""
        mysql_account_sql "%"
        ;;
      postgresql)
        say "Run this in PostgreSQL as an administrator, in the database postgres. If this is a standby, run it on its primary."
        say ""
        cat <<SQL
-- It is fine if this says that the role already exists.
CREATE ROLE $db_user LOGIN CONNECTION LIMIT 20;
ALTER ROLE $db_user PASSWORD '$db_password';
GRANT pg_monitor TO $db_user;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SQL
        ;;
      sqlserver)
        sqlserver_account_sql
        ;;
      redis)
        say "Redis asks for a password. Run this in redis-cli, which makes an account that can only read statistics:"
        say ""
        say "ACL SETUSER $db_user reset on >$db_password +info +ping"
        say "ACL SAVE        (or CONFIG REWRITE, if Redis has no ACL file)"
        say ""
        say "If Redis is older than 6, or the cloud service has no such accounts, type its password below instead."
        ;;
      oracle)
        say "Run this in Oracle as an administrator. If it has several databases, go to the one with the service ${db_endpoint#*/} first (ALTER SESSION SET CONTAINER = <name>;). It is fine if it says that the profile or the user already exists:"
        say ""
        oracle_account_sql
        ;;
      mongodb)
        say "Run this in mongosh as an administrator. If this is a secondary, run it on the primary:"
        say ""
        mongodb_account_js
        ;;
      elasticsearch)
        say "Run this in another terminal. It makes a role that can only read statistics and a user with it. Each of the two asks for the password of the user elastic:"
        say ""
        elasticsearch_account
        ;;
    esac
    say ""
  }
  made=$db_password
  while :; do
    if [ "$db_kind" = redis ]; then
      ask_hidden "Press Enter when it is done, or type the password of Redis: "
      db_user=$own_user db_password=$made
      if [ -n "$answer" ]; then db_user='' db_password=$answer; fi
    else
      ask "Press Enter when it is done (Ctrl+C to stop): "
    fi
    say "Checking the connection..."
    if connect_db; then return; fi
    say "$text"
  done
}

# Everything up to the configuration of the Collector, which stays as it is when something is wrong.
prepare_db() {
  db=$app app='' db_kind=$1
  target=$conf_dir/everyup-db-$db.yaml
  [ -n "$(package_version)" ] && [ -f "$conf_dir/everyup.yaml" ] ||
    die "This server does not send its own status to EveryUp yet. Run its install command first (the server's 인프라 (Infrastructure) tab in EveryUp), then this one. Nothing was changed."
  EVERYUP_API_KEY=$(sed -n 's/^ *Authorization: "Bearer \(.*\)"$/\1/p' "$conf_dir/everyup.yaml" | head -n 1)
  db_version='' db_stats=true db_replication=receiver db_user='' note_tls='' db_account=none
  read_db_address "$2"
  check_db_id
  db_receiver=$db_kind db_metrics=$db_kind
  case "$db_kind" in
    mariadb) db_receiver=mysql db_metrics=mysql ;;
    sqlserver) db_receiver=sql_server ;;
    oracle) db_receiver=oracledb db_metrics=oracledb ;;
  esac

  # A second run keeps the password: the configuration that is there goes on working if this run fails.
  db_password='' known_user='' known_endpoint='' known_account=''
  if [ -f "$target" ]; then
    setting() { sed -n "s/^[# ]   $1: '\(.*\)'\$/\1/p" "$target" | head -n 1 | sed "s/''/'/g; s/\\$\\$/\$/g"; }
    db_password=$(setting password) known_user=$(setting username) known_endpoint=$(setting endpoint)
    known_account=$(sed -n 's/^# account: //p' "$target")
  fi
  if [ -z "$db_password" ]; then db_password=$(new_password) known_endpoint=''; fi
  if [ "$db_azure" = true ] || [ "$db_kind" = oracle ]; then
    db_name=
    case "$known_endpoint" in "$db_endpoint"/*) db_name=${known_endpoint#*/} ;; esac
    if [ -z "$db_name" ]; then
      (: </dev/tty) 2>/dev/null || die "$([ "$db_kind" = oracle ] && echo Oracle || echo "Azure SQL Database") needs the name of the database. Run the command in a terminal. Nothing was changed."
      if [ "$db_kind" = oracle ]; then
        ask "Oracle shows one database at a time. Service name that your apps connect to, such as FREEPDB1: "
      else
        ask "Azure SQL Database shows one database at a time. Name of the database: "
      fi
      db_name=$answer
    fi
    case "$db_name" in '' | *[!A-Za-z0-9._\ -]*) die "The name of the database must have only letters, digits, spaces and . _ -. Nothing was changed." ;; esac
    db_endpoint=$db_endpoint/$db_name
  fi

  say "Connecting to $(db_label)..."
  connected=false
  case "$db_kind" in redis | mongodb | elasticsearch)
    # Without a password it needs no account.
    made=$db_password db_password=''
    if connect_db; then connected=true; else
      if [ "$reason" != password ]; then die "$text
Nothing was changed."; fi
      db_password=$made
    fi
    ;;
  mysql | mariadb | postgresql)
    if [ "$db_local" = true ]; then
      db_user=everyup
      case "$db_kind" in
        mysql | mariadb) if mysql_account; then connected=account; fi ;;
        postgresql) if postgresql_account; then connected=account; fi ;;
      esac
    fi
    ;;
  esac
  if [ "$connected" = false ]; then greet_db || true; fi
  if [ "$db_kind" = mysql ] && db_at_least 8.0.22; then db_replication=sql; fi
  for other in "$conf_dir"/everyup-db-*.yaml; do
    if [ -f "$other" ] && [ "$other" != "$target" ] && grep -qxF -e "    endpoint: $(yaml_string "$db_endpoint")" -e "#   endpoint: $(yaml_string "$db_endpoint")" "$other"; then
      die "This database is connected to EveryUp already, as $(basename "$other" .yaml | sed 's/^everyup-db-//'). Nothing was changed."
    fi
  done
  if [ "$connected" = false ] && [ "$known_endpoint" = "$db_endpoint" ]; then
    db_user=$known_user db_account=$known_account
    if connect_db; then connected=true; else say "$text"; fi
  fi
  case "$connected" in
    account) connect_db || die "$text
Nothing was changed." ;;
    false) account_by_hand ;;
  esac

  # What is missing, and how to get it.
  if [ "$db_kind" = postgresql ] && trial_errors | grep -q pg_stat_statements; then
    db_stats=false
    connect_db || die "$text
Nothing was changed."
  fi
  say "Connected${db_version:+ to $(db_label) $db_version}."
  if [ -n "$note_tls" ]; then say "Note: $note_tls"; fi
  if [ "$db_stats" = false ]; then
    say "Note: pg_stat_statements is off, so queries, queries per second and the response time are missing. To turn it on, add it to shared_preload_libraries in postgresql.conf, restart PostgreSQL, run CREATE EXTENSION pg_stat_statements in the database postgres, and run this command again."
  elif [ "$(trial_value db.query_stats)" = 0 ]; then
    say "Note: performance_schema is off, so slow queries and the response time are missing. To turn it on, put performance_schema=ON under [mysqld] in the configuration of $(db_label) and restart it. This command does not have to run again."
  fi
  if [ "$db_kind" = sqlserver ] && [ "$(trial_value db.connections.max)" = -1 ]; then
    say "Note: the maximum number of connections is missing, because Azure SQL Database does not tell it. Other databases of the same server need a command of their own."
  fi
  # The Oracle receiver guesses the cloud from these two, and no value needs it.
  lacking=$(trial_errors | grep -iE 'denied|privilege|permission|NOPERM|not authorized|ORA-00942' | grep -vE 'V_\$(DATAFILE|PDBS)' | head -n 3) || true
  if [ -n "$lacking" ]; then
    say "Note: some values are missing because the account lacks a permission:"
    say "$lacking" | sed 's/^/  /'
  fi
}

# Lines of the Collector itself can hold a query with its values, when it could not read one. Log files that the
# system's log goes to, such as /var/log/syslog, have them too. Those that were connected before get the filter here.
leave_out_own_log() {
  for file in "$conf_dir"/everyup-logs-*.yaml; do
    if [ -f "$file" ] && grep -q '^  file_log/' "$file" && ! grep -q "$service\\\\" "$file"; then
      own_log_filter >"$work/filter"
      sed -i "/^    on_truncate: read_new\$/r $work/filter" "$file"
    fi
  done
}

own_log_filter() {
  cat <<YAML
    operators:
      # The Collector's own lines in the system's log: they can hold a query with its values.
      - type: filter
        expr: 'body matches "$service\\\\[[0-9]+\\\\]: "'
YAML
}

disconnect_db() {
  db=$1 app=''
  target=$conf_dir/everyup-db-$db.yaml
  [ -f "$target" ] || die "No database with this ID is connected on this server: $db. Nothing was changed."
  db_account=$(sed -n 's/^# account: //p' "$target")
  db_port=$(sed -n "s/^    endpoint: '.*:\([0-9]*\)'\$/\1/p" "$target" | head -n 1)
  account=$(sed -n "s/^[# ]   username: '\(.*\)'\$/\1/p" "$target" | head -n 1)
  kind=$(sed -n 's/^  \([a-z_]*\)\/everyup-db-.*:$/\1/p' "$target" | head -n 1)
  save_previous
  changed=true
  rm -f "$target"
  options=$(other_options)
  for file in "$conf_dir"/everyup*.yaml; do if [ -f "$file" ]; then options="$options --config=$file"; fi; done
  write_options "${options# }"
  if [ -z "$options" ]; then
    systemctl disable --now --quiet "$service"
  elif ! { validate && start_service; }; then
    die "The Collector did not start without this database, so it is still connected. See: journalctl -u $service"
  fi
  changed=false
  say "Done. This database is no longer collected."
  case "$db_account" in
    mysql | postgresql\ *)
      if drop_db_account; then say "The account EveryUp used in the database was deleted."; else
        say "The account EveryUp used is still in the database, because root could not log in. Delete it there: $([ "$db_account" = mysql ] && echo "DROP USER 'everyup'@'localhost';" || echo "DROP ROLE \"${db_account#* }\";")"
      fi
      ;;
    hand)
      case "$kind" in
        mysql) say "Delete the account in the database: DROP USER '$account'@'%';" ;;
        postgresql) say "Delete the account in the database: DROP ROLE $account;" ;;
        sql_server) say "Delete the account in the database: DROP LOGIN [$account];" ;;
        redis) if [ -n "$account" ]; then say "Delete the account in Redis: ACL DELUSER $account"; fi ;;
        oracledb) say "Delete the account in the database: DROP USER $account CASCADE; DROP PROFILE $account CASCADE;" ;;
        mongodb) say "Delete the account in the database: db.getSiblingDB('admin').dropUser('$account')" ;;
        elasticsearch) say "Delete the account in the database: DELETE /_security/user/$account and DELETE /_security/role/$account" ;;
      esac
      ;;
  esac
}

# Runs on every exit, including Ctrl+C: a half-made change never stays.
# shellcheck disable=SC2329 # called by the traps in main
finish() {
  status=$?
  trap - EXIT INT TERM
  if [ "$changed" = true ]; then "$undo"; fi
  if [ -n "$stage" ]; then rm -rf "$stage"; fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
  exit "$status"
}

main() {
  usage="Usage: install.sh <everyup-url> [logs <app-id> <file or systemd service>... | app <app-id> <language> <systemd service> <app name> <data types> | signals <app-id> <data types> | auto <app-id> <systemd service> <app name> <data types> | remove <systemd service> | db <db-id> <mysql|mariadb|postgresql|sqlserver|redis|oracle|mongodb|elasticsearch> [<host>[:<port>]] | remove-db <db-id>]"
  [ "$#" -ge 1 ] || die "$usage"
  base_url=${1%/}
  if [ "$#" -gt 1 ]; then
    mode=$2
    case "$mode $#" in
      "logs 3") die "$usage" ;;
      logs\ [1-9]* | "app 7" | "signals 4" | "auto 6" | "remove 3" | "db 4" | "db 5" | "remove-db 3") [ -n "$3" ] || die "$usage" ;;
      *) die "$usage" ;;
    esac
    app=$3
    target=$conf_dir/everyup-logs-$app.yaml
    folder_rules=$tmpfiles_dir/everyup-logs-$app.conf
    shift 3
    case "$mode" in
      remove | remove-db)
        set -- "$app"
        app=
        folder_rules=
        ;;
      db) folder_rules= ;;
    esac
  fi
  check_input
  check_host
  if [ "$mode" = logs ]; then for source; do check_source "$source"; done; fi

  trap finish EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  work=$(mktemp -d)
  case "$mode" in
    app)
      undo=restore_app
      connect_app "$@"
      return
      ;;
    signals)
      if [ ! -f "$observer_dir/apps/$app" ]; then
        undo=restore_app
        change_signals "$@"
        return
      fi
      mode=auto
      prepare_auto_again "$@"
      ;;
    auto) prepare_auto "$@" ;;
    remove)
      undo=restore_auto
      disconnect "$@"
      return
      ;;
    remove-db)
      disconnect_db "$@"
      return
      ;;
    db)
      undo=restore_db
      changed=true
      prepare_db "$1" "${2:-}"
      shift "$#"
      ;;
  esac
  save_previous
  if [ "$mode" = db ]; then db_written=true; fi
  if [ "$mode" = auto ]; then
    undo=restore_auto
    save_observer
    # From here on, the sources are those of the logs.
    case ",$signals," in *,logs,*) set -- "$name" ;; *) set -- ;; esac
  fi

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
    if [ "$#" -gt 0 ]; then write_logs "$@"; else rm -f "$target"; fi
    if [ "$mode" = auto ]; then write_auto; fi
    # The list of extensions is the one thing the Collector replaces instead of merging.
    case " $others " in "  " | *" $merge_lists "*) ;; *) options="$others $merge_lists" ;; esac
  elif [ "$mode" = db ]; then
    leave_out_own_log
    write_db send >"$target"
    protect "$target"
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
  if [ -n "$app" ] && [ "$#" -gt 0 ]; then keep_journal_place "$@"; fi
  if [ "$mode" = auto ]; then
    apply_observer
    wait_for_observer
  fi
  changed=false
  if [ "$mode" = infrastructure ]; then send_versions; fi

  say ""
  if [ "$mode" = auto ]; then
    rm -f "$observer_program.old"
    for id in $replaced; do forget_state "$id"; done
    # Logs that are turned off, too.
    if [ "$#" = 0 ]; then rm -f "$state_dir"/*"everyup-$app"*; fi
    say "Done. $name now sends its ${ports:+requests (port $ports)}${ports:+${1:+ and }}${1:+logs} to $base_url and keeps doing so after a reboot. The app was not restarted."
    if [ -n "$ports" ]; then say "If the app moves to another port, run this command again."; fi
    say "To disconnect it: curl -fsSL '$base_url/api/v1/collector/install.sh' | sudo sh -s -- '$base_url' remove '$name'"
    return
  elif [ "$mode" = db ]; then
    say "Done. The status of $(db_label) goes to $base_url and keeps doing so after a reboot. The database was not restarted."
    say "To disconnect it: curl -fsSL '$base_url/api/v1/collector/install.sh' | sudo sh -s -- '$base_url' remove-db '$db'"
    return
  elif [ -n "$app" ]; then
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
