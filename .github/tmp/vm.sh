#!/usr/bin/env bash
# vm.sh <cloud image url> <command>: boots the image under KVM, installs Docker, loads the two images and runs the command there.
set -euo pipefail
sudo apt-get update -qq; sudo apt-get install -y -qq qemu-system-x86 qemu-utils cloud-image-utils >/dev/null
sudo chmod 666 /dev/kvm; ls -l /dev/kvm
mkdir -p /tmp/vm && cd /tmp/vm
curl -fsSL --retry 3 "$1" -o disk.img; qemu-img resize disk.img 40G
ssh-keygen -q -t ed25519 -N '' -f key
printf '#cloud-config\nusers:\n  - name: tester\n    sudo: ALL=(ALL) NOPASSWD:ALL\n    shell: /bin/bash\n    ssh_authorized_keys: ["%s"]\n' "$(cat key.pub)" > user; cloud-localds seed.img user
qemu-system-x86_64 -enable-kvm -cpu host -smp 4 -m 9G -display none -serial file:serial.log -drive file=disk.img,if=virtio -drive file=seed.img,if=virtio,format=raw -netdev user,id=n,hostfwd=tcp::2222-:22 -device virtio-net-pci,netdev=n -daemonize
S="ssh -i key -p 2222 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 tester@127.0.0.1"
for i in $(seq 90); do $S true 2>/dev/null && break; sleep 3; done; $S 'cloud-init status --wait || true; uname -r; cat /etc/os-release | head -3'
$S 'sudo bash -s' <<'IN'
set -e
if command -v dnf >/dev/null; then
  dnf -q -y install dnf-plugins-core python3 zstd curl tar >/dev/null; dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
  if grep -q 'VERSION_ID="8' /etc/os-release; then dnf -q -y install python3.11 >/dev/null; ln -sf /usr/bin/python3.11 /usr/local/bin/python3; fi
  dnf -q -y install docker-ce docker-ce-cli containerd.io docker-compose-plugin >/dev/null
else
  if grep -q bullseye /etc/os-release; then rm -f /etc/apt/sources.list.d/*; echo 'deb http://archive.debian.org/debian bullseye main' > /etc/apt/sources.list; fi
  export DEBIAN_FRONTEND=noninteractive; apt-get update -qq; apt-get install -y -qq curl python3 zstd ca-certificates >/dev/null; curl -fsSL https://get.docker.com | sh >/dev/null 2>&1
fi
systemctl enable --now docker; usermod -aG docker tester
IN
cd "$GITHUB_WORKSPACE"; S="${S/-i key/-i /tmp/vm/key}"
tar cf - .github/tmp web/docker-compose.yml | $S 'mkdir -p work && tar xf - -C work'
for f in web agent; do zstd -dc $f.tar.zst | $S 'docker load'; done
$S "export GITHUB_WORKSPACE=/home/tester/work; $2; rc=\$?; pkill -f hook.p[y]; exit \$rc"
if [ -n "${3:-}" ]; then  # the rest after a real reboot
  $S 'cat /proc/sys/kernel/random/boot_id; sudo reboot' || true; sleep 20
  for i in $(seq 60); do $S true 2>/dev/null && break; sleep 3; done; $S 'cat /proc/sys/kernel/random/boot_id; uptime'
  $S "export GITHUB_WORKSPACE=/home/tester/work; $3; rc=\$?; pkill -f hook.p[y]; exit \$rc"
fi
