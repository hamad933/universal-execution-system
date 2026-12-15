#!/usr/bin/env bash
set -euo pipefail
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends linux-image-virtual busybox-static grub-common grub-pc-bin xorriso cpio kmod zstd mtools
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
kernel=$(find /boot -maxdepth 1 -name 'vmlinuz-*-generic' -printf '%f\n' | sort -V | tail -1)
test -n "$kernel"
version=${kernel#vmlinuz-}
cfg=/boot/config-$version
echo "GUEST_KERNEL=$version"
grep -E '^CONFIG_(ACPI|ACPI_BUTTON|INPUT_EVDEV|SERIAL_8250_CONSOLE|DEVTMPFS)=' "$cfg"
grep -Eq '^CONFIG_ACPI_BUTTON=[ym]$' "$cfg"
grep -Eq '^CONFIG_INPUT_EVDEV=[ym]$' "$cfg"
root="$work/init"; iso="$work/iso"
mkdir -p "$root"/{bin,sbin,dev,proc,sys,run,lib/modules/"$version"} "$iso/boot/grub"
cp /bin/busybox "$root/bin/"
for cmd in sh mount mkdir cat sleep modprobe echo; do ln -s busybox "$root/bin/$cmd"; done
for module in button evdev; do
  if modprobe -S "$version" --show-depends "$module" | grep -q '^insmod '; then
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
    done < <(modprobe -S "$version" --show-depends "$module")
  fi
done
for f in modules.builtin modules.builtin.modinfo modules.order; do if [ -f "/lib/modules/$version/$f" ]; then cp "/lib/modules/$version/$f" "$root/lib/modules/$version/"; fi; done
depmod -b "$root" "$version"
gcc -static -O2 -Wall -Wextra -o "$root/guest" ues-acpi-guest.c
cat > "$root/init" <<'EOF'
#!/bin/sh
export PATH=/bin:/sbin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
modprobe button || true
modprobe evdev || true
exec /guest > /dev/ttyS0 2>&1
EOF
chmod 755 "$root/init"
(cd "$root" && find . -print0 | cpio --null -o -H newc | gzip -9 > "$iso/boot/initrd.gz")
sudo cp "/boot/$kernel" "$iso/boot/vmlinuz"
sudo chmod 644 "$iso/boot/vmlinuz"
cat > "$iso/boot/grub/grub.cfg" <<'EOF'
set timeout=0
set default=0
menuentry "CEP ACPI test guest" {
  linux /boot/vmlinuz console=ttyS0,115200n8 rdinit=/init panic=-1 quiet
  initrd /boot/initrd.gz
}
EOF
grub-mkrescue -d /usr/lib/grub/i386-pc -o "$PWD/cep-acpi-fixture.iso" "$iso"
sha256sum cep-acpi-fixture.iso
