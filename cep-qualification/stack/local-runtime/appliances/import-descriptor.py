"""Read selected native VM definitions and stream declared OVA members."""

import hashlib
import json
import re
import shutil
import sys
import tarfile
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree as ET

MAX_DESCRIPTOR = 4 * 1024 * 1024


def xml_tree(data):
    if len(data) > MAX_DESCRIPTOR or re.search(br'<!\s*(DOCTYPE|ENTITY)\b', data, re.I):
        raise ValueError("UNSAFE_VM_DESCRIPTOR")
    root = ET.fromstring(data)
    for el in root.iter():
        el.tag = el.tag.rsplit("}", 1)[-1]
        el.attrib = {key.rsplit("}", 1)[-1]: value for key, value in el.attrib.items()}
    return root


def virtualbox_identity(root):
    machine = root.find("./Machine")
    if machine is None:
        raise ValueError("VBOX_MACHINE_DESCRIPTOR_REQUIRED")
    machine_id = (machine.get("uuid") or "").strip("{}").lower()
    if not re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", machine_id):
        raise ValueError("VBOX_MACHINE_UUID_REQUIRED")
    media = []
    def walk_disks(parent, parent_id=None):
        for disk in parent.findall("./HardDisk"):
            identity = disk.get("uuid")
            media.append({"id": identity, "parent": parent_id, "location": disk.get("location"),
                          "format": disk.get("format"), "type": disk.get("type")})
            walk_disks(disk, identity)
    registry = machine.find("./MediaRegistry/HardDisks")
    if registry is not None:
        walk_disks(registry)
    owners = [("current", machine)] + [(snap.get("uuid"), snap) for snap in machine.findall(".//Snapshot")]
    attachments = []
    for owner, node in owners:
        controllers = node.findall("./Hardware/StorageControllers/StorageController") or node.findall("./StorageControllers/StorageController")
        for controller in controllers:
            for attachment in controller.findall("./AttachedDevice"):
                image = attachment.find("./Image")
                attachments.append({"owner": owner, "controller": controller.get("name"),
                                    "port": attachment.get("port"), "device": attachment.get("device"),
                                    "kind": attachment.get("type"), "image": image.get("uuid") if image is not None else None})
    return {"machineId": machine_id, "name": machine.get("name"),
            "savedStateReference": machine.get("stateFile"),
            "topology": {"currentSnapshot": machine.get("currentSnapshot"), "media": media,
                         "attachments": attachments, "snapshots": [owner for owner, _ in owners[1:]]}}


def virtualbox(root):
    machine = root.find("./Machine")
    if machine is None:
        raise ValueError("VBOX_MACHINE_DESCRIPTOR_REQUIRED")
    if machine.get("currentSnapshot"):
        raise ValueError("VBOX_SNAPSHOT_DISK_GRAPH_REQUIRES_RECONCILIATION")
    media = {el.get("uuid"): el for el in machine.findall("./MediaRegistry/HardDisks/HardDisk")}
    disks = []
    slots = []
    controllers = machine.findall("./Hardware/StorageControllers/StorageController")
    controllers = controllers or machine.findall("./StorageControllers/StorageController")
    for controller in controllers:
        for attached in controller.findall("./AttachedDevice[@type='HardDisk']"):
            image = attached.find("./Image")
            disk = media.get(image.get("uuid")) if image is not None else None
            if disk is None or not disk.get("location"):
                raise ValueError("VBOX_ATTACHED_MEDIA_UNRESOLVED")
            disks.append(disk.get("location"))
            slots.append({"slot": f"{controller.get('name', '')}:{attached.get('port', '0')}:{attached.get('device', '0')}",
                          "locator": disk.get("location"), "mediumId": image.get("uuid")})
    interfaces = machine.findall("./Hardware/Network/Adapter[@enabled='true']")
    firmware = machine.find("./Hardware/Firmware")
    return {"name": machine.get("name"), "disks": disks, "diskSlots": slots, "nicCount": len(interfaces),
            "savedStateReference": machine.get("stateFile"),
            "firmware": firmware.get("type", "BIOS") if firmware is not None else "BIOS",
            "memMiB": int(machine.find("./Hardware/Memory").get("RAMSize")),
            "cpus": int(machine.find("./Hardware/CPU").get("count", "1"))}


def ovf(root):
    systems = root.findall("./VirtualSystem")
    if len(systems) != 1:
        raise ValueError("OVF_SINGLE_VIRTUAL_SYSTEM_REQUIRED")
    vm = systems[0]
    files = {el.get("id"): el.get("href") for el in root.findall("./References/File")}
    disk_files = {el.get("diskId"): files.get(el.get("fileRef")) for el in root.findall("./DiskSection/Disk")}
    types = {}
    for item in vm.findall("./VirtualHardwareSection/Item"):
        types.setdefault(item.findtext("ResourceType"), []).append(item)
    disks = []
    for item in types.get("17", []):
        resource = item.findtext("HostResource", "")
        disk = disk_files.get(resource.rsplit("/", 1)[-1])
        if not disk:
            raise ValueError("OVF_DISK_REFERENCE_UNRESOLVED")
        disks.append(disk)
    if not disks and disk_files:
        disks = list(disk_files.values())
    mem = types.get("4", [None])[0]
    cpu = types.get("3", [None])[0]
    extra = {el.get("key"): el.get("value") for el in vm.findall(".//Config")}
    if mem is not None and mem.findtext("AllocationUnits", "byte * 2^20") not in {"byte * 2^20", "MegaBytes", "MB"}:
        raise ValueError("OVF_MEMORY_UNITS_UNSUPPORTED")
    return {"name": vm.findtext("Name") or vm.get("id"), "disks": disks,
            "nicCount": len(types.get("10", [])), "memMiB": int(mem.findtext("VirtualQuantity")) if mem is not None else 512,
            "cpus": int(cpu.findtext("VirtualQuantity")) if cpu is not None else 1,
            "firmware": extra.get("firmware", "BIOS")}


def archive_member(name):
    if not name or "\\" in name or ":" in name or "\0" in name:
        raise ValueError("UNSAFE_OVA_MEMBER")
    rel = PurePosixPath(name)
    if rel.is_absolute() or ".." in rel.parts or not rel.parts:
        raise ValueError("UNSAFE_OVA_MEMBER")
    return rel.as_posix()


def ova(path, stage):
    with tarfile.open(path, "r:") as tar:
        files = {}
        for entry in tar:
            key = archive_member(entry.name)
            if not (entry.isreg() or entry.isdir()) or key.casefold() in files:
                raise ValueError("UNSAFE_OR_DUPLICATE_OVA_MEMBER")
            files[key.casefold()] = entry
            if len(files) > 2048:
                raise ValueError("OVA_MEMBER_LIMIT")
        defs = [entry for entry in files.values() if entry.isreg() and entry.name.lower().endswith(".ovf")]
        if len(defs) != 1 or defs[0].size > MAX_DESCRIPTOR:
            raise ValueError("OVF_DESCRIPTOR_REQUIRED")
        definition = defs[0]
        descriptor = ovf(xml_tree(tar.extractfile(definition).read(MAX_DESCRIPTOR + 1)))
        paths, sizes = [], []
        for i, selected in enumerate(descriptor["disks"]):
            name = (PurePosixPath(archive_member(definition.name)).parent / archive_member(selected)).as_posix()
            entry = files.get(name.casefold())
            if not entry or not entry.isreg() or entry.size <= 0:
                raise ValueError("OVA_DECLARED_MEDIA_MISSING")
            paths.append((entry, f"disk-{i}{PurePosixPath(name).suffix}"))
            sizes.append(entry.size)
        if stage:
            if sum(sizes) > shutil.disk_usage(stage).free:
                raise ValueError("APPLIANCE_STORAGE_CAPACITY_INSUFFICIENT")
            for entry, name in paths:
                with tar.extractfile(entry) as source, (stage / name).open("xb") as target:
                    shutil.copyfileobj(source, target, length=1024 * 1024)
        return {**descriptor, "disks": [name for _, name in paths], "archiveBytes": sum(sizes)}


def main():
    path = Path(sys.argv[1])
    ext = path.suffix.lower()
    if ext == ".ova":
        result = ova(path, Path(sys.argv[2]) if len(sys.argv) > 2 else None)
    else:
        with path.open("rb") as source:
            data = source.read(MAX_DESCRIPTOR + 1)
        tree = xml_tree(data)
        if ext == ".vbox" and len(sys.argv) == 3 and sys.argv[2] == "--source-identity":
            result = virtualbox_identity(tree)
            result["descriptorDigest"] = hashlib.sha256(data).hexdigest()
        else:
            result = virtualbox(tree) if ext == ".vbox" else ovf(tree)
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, ET.ParseError, tarfile.TarError, AttributeError, TypeError) as error:
        sys.exit(str(error))
