"""Relay Ethernet frames between a CEP-owned TAP and the Docker exec stream."""

import fcntl
import ipaddress
import os
import selectors
import socket
import struct
import sys


def device_request(name, value):
    return struct.pack("16s24s", name, value)


def write_all(fd, data):
    view = memoryview(data)
    while view:
        view = view[os.write(fd, view):]


def run(address, mac):
    parts = mac.split(':')
    if len(parts) != 6 or parts[0] != '02' or any(len(p) != 2 for p in parts):
        raise ValueError('invalid CEP TAP MAC')
    hwaddr = bytes.fromhex(''.join(parts))
    name = b"ceptap0"
    ip = ipaddress.IPv4Interface(address) if address else None
    tap = os.open("/dev/net/tun", os.O_RDWR)
    try:
        fcntl.ioctl(tap, 0x400454CA, device_request(name, struct.pack("h", 0x0002 | 0x1000)))
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as interface:
            fcntl.ioctl(interface, 0x8924, device_request(name, struct.pack('H', 1) + hwaddr))
            if ip:
                fcntl.ioctl(interface, 0x8916, device_request(name, struct.pack("H", socket.AF_INET) + b"\0\0" + ip.ip.packed))
                fcntl.ioctl(interface, 0x891C, device_request(name, struct.pack("H", socket.AF_INET) + b"\0\0" + ip.netmask.packed))
            flags = fcntl.ioctl(interface, 0x8913, device_request(name, b""))
            initial = struct.unpack_from("h", flags, 16)[0]
            fcntl.ioctl(interface, 0x8914, device_request(name, struct.pack("h", initial | 1)))
        write_all(1, b"CEPTAP1\n")
        incoming = bytearray()
        with selectors.DefaultSelector() as channels:
            channels.register(tap, selectors.EVENT_READ)
            channels.register(0, selectors.EVENT_READ)
            while True:
                for key, _ in channels.select():
                    if key.fd == tap:
                        frame = os.read(tap, 9216)
                        if len(frame) >= 14:
                            write_all(1, struct.pack(">H", len(frame)) + frame)
                    else:
                        block = os.read(0, 16384)
                        if not block:
                            return
                        incoming.extend(block)
                        while len(incoming) >= 2:
                            length = struct.unpack_from(">H", incoming)[0]
                            if not 14 <= length <= 9216:
                                raise ValueError("invalid Ethernet frame length")
                            if len(incoming) < length + 2:
                                break
                            os.write(tap, incoming[2:length + 2])
                            del incoming[:length + 2]
    finally:
        os.close(tap)


if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2])
