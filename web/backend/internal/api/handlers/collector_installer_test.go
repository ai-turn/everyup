package handlers

import (
	"os/exec"
	"strings"
	"testing"
)

// collectorHarness runs the real installer against stub package and service commands in a temporary
// root, so its branches are covered without touching the machine. A real Linux server covers the rest.
const collectorHarness = `set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export WORK="$work" CALLS="$work/calls"
mkdir "$work/bin" "$work/systemd"
export PATH="$work/bin:$PATH"
cat > "$work/install.sh" <<'EVERYUP_SCRIPT'
__SCRIPT__
EVERYUP_SCRIPT
sed -i "s|/etc/otelcol-contrib|$work/etc|g; s|/run/systemd/system|$work/systemd|g; s|/etc/debian_version|$work/debian|g; s|/var/lib/otelcol-contrib|$work/state|g; s|/etc/tmpfiles.d|$work/tmpfiles.d|g; s|-o \"\$service\" -g \"\$service\"||" "$work/install.sh"

stub() { { echo '#!/bin/sh'; echo 'printf "%s\n" "${0##*/} $*" >> "$CALLS"'; cat; } > "$work/bin/$1"; chmod +x "$work/bin/$1"; }
stub id <<'S'
case "$1" in -nG) echo otelcol-contrib ;; *) echo 0 ;; esac
S
# The service's user reads nothing under a folder named closed, until an access rule lets it.
stub runuser <<'S'
shift 6
for f; do case "$f" in */closed/*) [ -f "$WORK/acl-set" ] || echo "$f" ;; esac; done
S
stub getfacl <<'S'
case "$1 $2" in "-cp "*/closed) if [ -f "$WORK/acl-set" ]; then echo user:otelcol-contrib:r-x; fi ;; esac
S
stub setfacl <<'S'
case "$1" in --restore=*) rm -f "$WORK/acl-set" ;; *) [ -n "${NO_ACL:-}" ] || touch "$WORK/acl-set" ;; esac
S
stub uname <<'S'
case "$1" in -m) echo "${MACHINE:-x86_64}" ;; *) echo Linux ;; esac
S
for name in sleep chown journalctl usermod gpasswd; do stub "$name" </dev/null; done
stub sha256sum <<'S'
cat > /dev/null
[ -z "${BAD_CHECKSUM:-}" ]
S
stub curl <<'S'
[ -z "${OFFLINE:-}" ] || exit 6
S
# The package: installing it writes the example config and the default options, unless a file is already there.
cat > "$work/bin/install-package" <<'S'
#!/bin/sh
mkdir -p "$WORK/etc"
echo 0.167.0 > "$WORK/package"
[ -f "$WORK/etc/config.yaml" ] || echo example > "$WORK/etc/config.yaml"
[ -f "$WORK/etc/otelcol-contrib.conf" ] || echo "OTELCOL_OPTIONS=\"--config=$WORK/etc/config.yaml\"" > "$WORK/etc/otelcol-contrib.conf"
S
chmod +x "$work/bin/install-package"
stub dpkg <<'S'
install-package
S
stub dpkg-query <<'S'
case "$2" in
  *Version*) [ -f "$WORK/package" ] && printf 'installed %s' "$(cat "$WORK/package")" ;;
  *) echo " $WORK/etc/config.yaml $(echo example | md5sum | cut -d' ' -f1)" ;;
esac
S
stub rpm <<'S'
case "$1" in
  -q) if [ -f "$WORK/package" ]; then cat "$WORK/package"; else echo "package is not installed"; exit 1; fi ;;
  -V) [ "$(cat "$WORK/etc/config.yaml")" = example ] || echo "S.5....T.  c $WORK/etc/config.yaml" ;;
  *) install-package ;;
esac
S
stub systemd-run <<'S'
# With SELinux the service cannot be given a file as its output, only a pipe.
if [ -f /dev/stdout ] || [ -f /dev/stderr ]; then echo "Remote peer disconnected" >&2; exit 1; fi
[ -z "${INVALID:-}" ] || { echo "invalid keys: nonsense"; exit 1; }
S
stub systemctl <<'S'
case "$1" in
  cat) case "$2" in otelcol-contrib) [ -f "$WORK/package" ] ;; *) [ "$2" = nginx ] ;; esac ;;
  is-active) [ -f "$WORK/active" ] ;;
  restart) if [ -n "${CRASH:-}" ]; then rm -f "$WORK/active"; else touch "$WORK/active"; fi ;;
  disable) rm -f "$WORK/active" ;;
  show) case "$*" in *ExecStart*) echo "${EXEC_START:-otelcol-contrib \$OTELCOL_OPTIONS}" ;; *) echo MainPID=42 ;; esac ;;
esac
S

reset() { rm -rf "$work/etc" "$work/package" "$work/active" "$work/debian" "$work/calls"; : > "$work/calls"; [ "$1" = rpm ] || touch "$work/debian"; }
install() { { echo "EVERYUP_API_KEY='everyup_test'"; cat "$work/install.sh"; } | sh -s -- "$@" > "$work/out" 2>&1; }
refused() { if install https://monitor.example.com/ "$@"; then echo "should have failed"; cat "$work/out"; exit 1; fi; }
options() { sed -n 's/^OTELCOL_OPTIONS=//p' "$work/etc/otelcol-contrib.conf"; }
equal() { [ "$1" = "$2" ] || { echo "case $case: got [$1], want [$2]"; cat "$work/out"; exit 1; }; }
trap 'code=$?; [ $code = 0 ] || { echo "failed in case: $case"; cat "$work/out"; }; rm -rf "$work"' EXIT
ours="--config=$work/etc/everyup.yaml"

for format in deb rpm; do
  case="$format: new server"; reset $format
  install https://monitor.example.com/
  equal "$(options)" "\"$ours\""
  grep -q "otelcol-contrib_0.167.0_linux_amd64.$format" "$CALLS"
  grep -qF 'endpoint: "https://monitor.example.com/api/v1/otlp"' "$work/etc/everyup.yaml"
  grep -qF 'Authorization: "Bearer everyup_test"' "$work/etc/everyup.yaml"
  grep -q 'level: none' "$work/etc/everyup.yaml"
  equal "$(stat -c %a "$work/etc/everyup.yaml")" 640
  if grep -q everyup_test "$CALLS" "$work/out"; then echo "the key leaked into a command line or the output"; exit 1; fi

  case="$format: second run"; cp -r "$work/etc" "$work/first"; : > "$CALLS"
  install https://monitor.example.com/
  diff -r "$work/first" "$work/etc"; rm -r "$work/first"
  if grep -q '^curl' "$CALLS"; then echo "downloaded again"; exit 1; fi

  case="$format: a Collector already in use"; reset $format
  install-package; echo mine > "$work/etc/config.yaml"; echo 0.150.0 > "$work/package"; touch "$work/active"
  printf '# note\nOTELCOL_OPTIONS="--config=%s --config /srv/more.yaml --set=a=b"\nTOKEN=x\n' "$work/etc/config.yaml" > "$work/etc/otelcol-contrib.conf"
  cp "$work/etc/otelcol-contrib.conf" "$work/conf.before"
  install https://monitor.example.com
  equal "$(options)" "\"--config=$work/etc/config.yaml --config=/srv/more.yaml --set=a=b $ours\""
  equal "$(cat "$work/etc/config.yaml") $(cat "$work/package")" "mine 0.150.0"
  grep -q '^TOKEN=x$' "$work/etc/otelcol-contrib.conf"
  if grep -q 'level: none' "$work/etc/everyup.yaml"; then echo "turned off the server's own Collector metrics"; exit 1; fi

  case="$format: rejected configuration"
  cp "$work/conf.before" "$work/etc/otelcol-contrib.conf"; echo previous > "$work/etc/everyup.yaml"
  export INVALID=1; refused; unset INVALID
  cmp "$work/conf.before" "$work/etc/otelcol-contrib.conf"
  equal "$(cat "$work/etc/everyup.yaml")" previous
  grep -q 'invalid keys: nonsense' "$work/out"
  test -f "$work/active"

  case="$format: crash after the restart"
  export CRASH=1; refused; unset CRASH
  cmp "$work/conf.before" "$work/etc/otelcol-contrib.conf"
  equal "$(cat "$work/etc/everyup.yaml")" previous
done

case="old package only EveryUp uses"; reset deb
install https://monitor.example.com; echo 0.150.0 > "$work/package"
install https://monitor.example.com
equal "$(cat "$work/package")" 0.167.0

case="new server, rejected"; reset deb
export INVALID=1; refused; unset INVALID
test ! -e "$work/etc/everyup.yaml"
grep -q '^systemctl disable --now' "$CALLS"

case="offline"; reset deb
export OFFLINE=1; refused; unset OFFLINE
grep -q 'copy that file here' "$work/out"

case="checksum"; reset deb
export BAD_CHECKSUM=1; refused; unset BAD_CHECKSUM
if grep -q '^dpkg ' "$CALLS"; then echo "installed an unverified package"; exit 1; fi

case="service with its own ExecStart"; reset deb; install-package
export EXEC_START=/opt/otelcol; refused; unset EXEC_START
grep -q 'by hand' "$work/out"

case="arm64"; reset rpm
MACHINE=aarch64 install https://monitor.example.com
grep -q 'linux_arm64.rpm' "$CALLS"

case="unsafe address"; reset deb
if install 'https://x.example.com/"$(id)'; then exit 1; fi
if sh "$work/install.sh" https://monitor.example.com > "$work/out" 2>&1; then echo "ran without a key"; exit 1; fi
grep -q 'API key is missing' "$work/out"

mkdir -p "$work/my logs" "$work/closed"; : > "$work/my logs/it's \$1.log"; : > "$work/closed/app.log"
logs="--config=$work/etc/everyup-logs-app-1.yaml"; yaml="$work/etc/everyup-logs-app-1.yaml"
gate=--feature-gates=confmap.enableMergeAppendOption

case="logs on a new server"; reset deb
install https://monitor.example.com logs app-1 "$work/my logs/*.log" nginx
equal "$(options)" "\"$logs\""
grep -qF -- "- '$work/my logs/*.log'" "$yaml"
grep -qF -- "- '$work/my logs/*.log{.,-}[0-9]*'" "$yaml"
grep -qF -- "- 'nginx'" "$yaml"
grep -qF 'receivers: [file_log/everyup-app-1, journald/everyup-app-1]' "$yaml"
grep -q 'level: none' "$yaml"
grep -q '^usermod -aG systemd-journal otelcol-contrib$' "$CALLS"
equal "$(stat -c %a "$yaml")" 640
if grep -q everyup_test "$CALLS" "$work/out"; then echo "the key leaked"; exit 1; fi

case="a path that YAML and the Collector would change"
install https://monitor.example.com logs app-1 "$work/my logs/it's \$1.log"
grep -qF -- "- '$work/my logs/it''s \$\$1.log'" "$yaml"
grep -q 'on_truncate: read_new' "$yaml"; grep -q 'fsync: true' "$yaml"
if grep -q journald "$yaml"; then echo "kept a source that was not asked for"; exit 1; fi

case="infrastructure and logs side by side"
install https://monitor.example.com
equal "$(options)" "\"$logs $ours\""

case="logs next to another configuration"; reset deb
install-package; echo mine > "$work/etc/config.yaml"
install https://monitor.example.com logs app-1 nginx
equal "$(options)" "\"--config=$work/etc/config.yaml $gate $logs\""
install https://monitor.example.com logs app-1 nginx
equal "$(options)" "\"--config=$work/etc/config.yaml $gate $logs\""

case="a file the Collector cannot read"; reset deb
install https://monitor.example.com logs app-1 "$work/closed/*.log"
grep -q '^setfacl -d' "$CALLS"
equal "$(cat "$work/tmpfiles.d/everyup-logs-app-1.conf")" "a+ \"$work/closed\" - - - - u:otelcol-contrib:r-x,m::r-x"
rm "$work/acl-set"; export NO_ACL=1; refused logs app-2 "$work/closed/app.log"; unset NO_ACL
grep -qF "$work/closed/app.log" "$work/out"; grep -q 'cannot read' "$work/out"
test ! -e "$work/etc/everyup-logs-app-2.yaml"; test ! -e "$work/tmpfiles.d/everyup-logs-app-2.conf"

case="access is taken back when the change fails"
export INVALID=1; refused logs app-2 "$work/closed/app.log" nginx; unset INVALID
grep -q '^gpasswd -d otelcol-contrib systemd-journal$' "$CALLS"
test ! -e "$work/tmpfiles.d/everyup-logs-app-2.conf"; test -e "$work/tmpfiles.d/everyup-logs-app-1.conf"

case="logs that do not exist"; reset deb
refused logs app-1 "$work/none/*.log"; grep -q 'No file matches' "$work/out"
refused logs app-1 nope; grep -q 'no systemd service named nope' "$work/out"
refused logs app-1 logs/app.log; grep -q 'full file path' "$work/out"
refused logs app-1; grep -q 'Usage' "$work/out"
if grep -q '^curl' "$CALLS"; then echo "installed before checking"; exit 1; fi
`

func TestCollectorInstaller(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("POSIX shell unavailable")
	}
	if kernel, err := exec.Command(sh, "-c", "uname -s").Output(); err != nil || strings.TrimSpace(string(kernel)) != "Linux" {
		t.Skipf("Linux shell required; this one reports %q", strings.TrimSpace(string(kernel)))
	}
	cmd := exec.Command(sh, "-s")
	cmd.Stdin = strings.NewReader(strings.Replace(collectorHarness, "__SCRIPT__", collectorInstallScript, 1))
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("collector installer: %v\n%s", err, out)
	}
}

// The Windows installer, the same way: collector_installer_test.ps1 replaces the commands that touch the machine.
func TestCollectorInstallerWindows(t *testing.T) {
	shell := "powershell"
	if _, err := exec.LookPath(shell); err != nil {
		if shell, err = exec.LookPath("pwsh"); err != nil {
			t.Skip("PowerShell is not installed")
		}
	}
	out, err := exec.Command(shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "collector_installer_test.ps1", "-Installer", "collector_install.ps1").CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
}
