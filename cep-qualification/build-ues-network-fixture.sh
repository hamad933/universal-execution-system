#!/usr/bin/env bash
set -euo pipefail
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends linux-image-virtual busybox-static grub-common grub-pc-bin xorriso cpio kmod zstd mtools
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
kernel=$(find /boot -maxdepth 1 -name 'vmlinuz-*-generic' -printf '%f\n' | sort -V | tail -1)
test -n "$kernel"
version=${kernel#vmlinuz-}
root="$work/init"; iso="$work/iso"
mkdir -p "$root"/{bin,sbin,dev,proc,sys,run,lib/modules/"$version"} "$iso/boot/grub"
cp /bin/busybox "$root/bin/"
for cmd in sh mount mkdir cat sleep modprobe echo ip ping stty; do ln -s busybox "$root/bin/$cmd"; done
for module in virtio_pci virtio_net; do
  modprobe -S "$version" --show-depends "$module" > "$work/modules-$module"
  while read -r verb file rest; do
    if [ "$verb" = insmod ]; then
      dest="$root$file"; mkdir -p "$(dirname "$dest")"
      case "$file" in
        *.zst) zstd -q -d -c "$file" > "${dest%.zst}" ;;
        *.xz) xz -dc "$file" > "${dest%.xz}" ;;
        *.gz) gzip -dc "$file" > "${dest%.gz}" ;;
        *) cp "$file" "$dest" ;;
      esac
    fi
  done < "$work/modules-$module"
done
for f in modules.builtin modules.builtin.modinfo modules.order; do if [ -f "/lib/modules/$version/$f" ]; then cp "/lib/modules/$version/$f" "$root/lib/modules/$version/"; fi; done
depmod -b "$root" "$version"
cat > "$root/init" <<'GUEST'
#!/bin/sh
export PATH=/bin:/sbin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
modprobe virtio_pci || true
modprobe virtio_net || true
exec </dev/ttyS0 >/dev/ttyS0 2>&1
stty 115200 cs8 -cstopb -parenb -echo icanon icrnl
boot=$(cat /proc/sys/kernel/random/boot_id)
for n in 1 2 3 4 5 6 7 8 9 10; do [ -e /sys/class/net/eth0 ] && break; sleep 1; done
if ! ip link set eth0 up; then echo 'CEP_NET_GUEST_NIC_MISSING'; while true; do sleep 60; done; fi
echo "CEP_NET_BOOT $boot"
while true; do
  if ! IFS= read -r line; then sleep 1; continue; fi
  set -- $line
  token=$1; verb=$2; target=$3
  echo "CEP_NET_BEGIN $token"
  rc=0
  case "$verb" in
    addr) ip addr replace "$target" dev eth0 || rc=$? ;;
    ping) ping -c 2 -W 2 "$target" || rc=$? ;;
    status) echo "BOOT_ID $boot"; echo "MAC $(cat /sys/class/net/eth0/address)"; ip -4 addr show dev eth0 || rc=$? ;;
    *) rc=99 ;;
  esac
  echo "CEP_NET_END $token $rc"
done
GUEST
chmod 755 "$root/init"
(cd "$root" && find . -print0 | cpio --null -o -H newc | gzip -9 > "$iso/boot/initrd.gz")
sudo cp "/boot/$kernel" "$iso/boot/vmlinuz"
sudo chmod 644 "$iso/boot/vmlinuz"
cat > "$iso/boot/grub/grub.cfg" <<'EOF_GRUB'
set timeout=0
set default=0
menuentry "CEP isolated network test guest" {
  linux /boot/vmlinuz console=ttyS0,115200n8 rdinit=/init panic=-1 quiet net.ifnames=0 biosdevname=0 noapic
  initrd /boot/initrd.gz
}
EOF_GRUB
grub-mkrescue -d /usr/lib/grub/i386-pc -o "$PWD/cep-network-fixture.iso" "$iso"
sha256sum cep-network-fixture.iso > cep-network-fixture.iso.sha256
cat cep-network-fixture.iso.sha256
