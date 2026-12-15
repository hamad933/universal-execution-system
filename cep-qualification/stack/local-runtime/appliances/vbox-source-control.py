"""Exact VirtualBox source-session observation and guarded native maintenance.

Uses the installed vendor SDK; no registration, fallback hypervisor, lock-file
deletion, or cold boot. Shared Console access acts on an exact live session.
A write lock fences discardSavedState(False), which retains the saved-state file.
"""
import hashlib
import json
import os
import re
import sys
from pathlib import Path

def fail(code):
    raise ValueError(code)

def sdk(executable):
    if os.name == "nt" and executable:
        import vbox_installed_com
        try:
            return vbox_installed_com.InstalledVBox(executable)
        except OSError as exc:
            # A selected installation can provide COM without registering its Python client.
            installed_com_error = str(exc)
    else:
        installed_com_error = None
    # The vendor installer may expose its SDK outside Python's default path.
    for root in [os.environ.get("VBOX_MSI_INSTALL_PATH"), os.environ.get("VBOX_INSTALL_PATH"),
                 str(Path(os.environ["ProgramFiles"]) / "Oracle" / "VirtualBox") if os.environ.get("ProgramFiles") else None]:
        if root:
            candidate = Path(root) / "sdk" / "install"
            if (candidate / "vboxapi" / "__init__.py").is_file():
                sys.path.append(str(candidate))
    try:
        from vboxapi import VirtualBoxManager
        return VirtualBoxManager(None, None)
    except (ImportError, OSError):
        if os.name != "nt":
            fail("APPLIANCE_VBOX_SOURCE_SDK_UNAVAILABLE")
        try:
            # The registered COM type library is the same vendor API.
            # EnsureDispatch loads the actual installed enums; do not hard-code
            # values which differ between VirtualBox major versions.
            from win32com.client import gencache, constants
            class NativeInterface:
                """Map SDK lower-camel members to installed COM typelib names."""
                def __init__(self, interface):
                    self.interface = interface
                @staticmethod
                def wrap(value):
                    if getattr(value, "_oleobj_", None) is not None:
                        return NativeInterface(value)
                    return value
                def __getattr__(self, name):
                    interface = self.interface
                    names = set(dir(interface))
                    names.update(getattr(interface, "_prop_map_get_", {}))
                    names.update(getattr(interface, "_prop_map_put_", {}))
                    matches = [actual for actual in names if actual.casefold() == name.casefold()]
                    if name in matches:
                        actual = name
                    elif len(matches) == 1:
                        actual = matches[0]
                    else:
                        raise AttributeError("VBOX_COM_MEMBER_UNAVAILABLE:" + name)
                    value = getattr(interface, actual)
                    if getattr(value, "_oleobj_", None) is not None:
                        return NativeInterface(value)
                    if callable(value):
                        def invoke(*args):
                            return NativeInterface.wrap(value(*[
                                arg.interface if isinstance(arg, NativeInterface) else arg for arg in args
                            ]))
                        return invoke
                    return value
            class NativeCOM:
                def __init__(self):
                    try:
                        self.client = NativeInterface(gencache.EnsureDispatch("VirtualBox.VirtualBoxClient"))
                    except Exception:
                        self.client = None
                    self.vbox = self.client.virtualBox if self.client else NativeInterface(gencache.EnsureDispatch("VirtualBox.VirtualBox"))
                    self.constants = constants
                def getSessionObject(self, _vbox):
                    return self.client.session if self.client else NativeInterface(gencache.EnsureDispatch("VirtualBox.Session"))
                def deinit(self):
                    self.vbox = None
                    self.client = None
            return NativeCOM()
        except (ImportError, OSError) as exc:
            if installed_com_error:
                fail("APPLIANCE_VBOX_SOURCE_COM_UNAVAILABLE:" + installed_com_error)
            raise ValueError("APPLIANCE_VBOX_SOURCE_COM_UNAVAILABLE") from exc

def path_identity(actual, expected):
    if not actual or not expected:
        return False
    try:
        return (os.path.normcase(os.path.realpath(actual)) == os.path.normcase(os.path.realpath(expected))
                and os.path.samefile(actual, expected))
    except OSError:
        return False

def file_identity(path):
    s = os.stat(path)
    return {"bytes": str(s.st_size), "mtimeNs": str(s.st_mtime_ns),
            "device": str(s.st_dev), "inode": str(s.st_ino)}

def process_observation(pid):
    if not pid:
        return None
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes
            k = ctypes.WinDLL("kernel32", use_last_error=True)
            k.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            k.OpenProcess.restype = wintypes.HANDLE
            k.CloseHandle.argtypes = [wintypes.HANDLE]
            k.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
            k.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
            h = k.OpenProcess(0x1000, False, pid)
            if not h:
                return None
            try:
                created, exited, kernel, user = [wintypes.FILETIME() for _ in range(4)]
                buf = ctypes.create_unicode_buffer(32768)
                size = wintypes.DWORD(len(buf))
                if not k.GetProcessTimes(h, ctypes.byref(created), ctypes.byref(exited), ctypes.byref(kernel), ctypes.byref(user)):
                    return None
                if not k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
                    return None
                return {"pid": pid, "executable": buf.value,
                        "creationIdentity": str((created.dwHighDateTime << 32) | created.dwLowDateTime)}
            finally:
                k.CloseHandle(h)
        # Linux qualification route: /proc start ticks plus boot identity.
        proc = Path("/proc") / str(pid)
        raw = (proc / "stat").read_text()
        ticks = raw[raw.rfind(")") + 2:].split()[19]
        boot = Path("/proc/sys/kernel/random/boot_id").read_text().strip()
        return {"pid": pid, "executable": os.readlink(proc / "exe"),
                "creationIdentity": boot + ":" + ticks}
    except (OSError, ValueError, IndexError, AttributeError):
        return None

def descriptor_hash(path):
    with open(path, "rb") as src:
        data = src.read(4 * 1024 * 1024 + 1)
    if len(data) > 4 * 1024 * 1024:
        fail("APPLIANCE_SOURCE_DEFINITION_INVALID")
    return hashlib.sha256(data).hexdigest()

def name_of(constants, prefix, value, names):
    for name in names:
        if getattr(constants, prefix + "_" + name, None) == value:
            return name
    return "Unknown"

def observe(machine, c):
    state = name_of(c, "MachineState", machine.state,
        ("PoweredOff","Saved","Aborted","AbortedSaved","Running","Paused","Stuck",
         "Starting","Stopping","Saving","Restoring","Teleporting","LiveSnapshotting"))
    session = name_of(c, "SessionState", machine.sessionState,
        ("Unlocked","Locked","Spawning","Unlocking"))
    pid = int(machine.sessionPID) if session in ("Locked","Unlocking") else None
    return {"machineId": str(machine.id).lower().strip("{}"),
            "configFile": str(machine.settingsFilePath), "state": state,
            "lastStateChange": str(machine.lastStateChange),
            "sessionState": session, "sessionPID": pid if pid and pid > 0 else None,
            "sessionName": str(machine.sessionName) if session in ("Locked","Spawning","Unlocking") else None,
            "stateFilePath": str(machine.stateFilePath or "")}

def require_binding(machine, request):
    if str(machine.id).lower().strip("{}") != request["machineId"] or not path_identity(machine.settingsFilePath, request["path"]):
        fail("APPLIANCE_SOURCE_PROVIDER_IDENTITY_CHANGED")

def require_epoch(machine, c, request):
    require_binding(machine, request)
    actual = observe(machine, c)
    if actual["state"] != request["state"] or actual["lastStateChange"] != request["lastStateChange"]:
        fail("APPLIANCE_SOURCE_STATE_CHANGED")
    if descriptor_hash(request["path"]) != request["descriptorDigest"]:
        fail("APPLIANCE_SOURCE_DEFINITION_CHANGED")
    return actual

def require_live_session(machine, c, request, state):
    require_binding(machine, request)
    observed = observe(machine, c)
    if observed["state"] != state or observed["sessionState"] != "Locked":
        fail("APPLIANCE_SOURCE_STATE_CHANGED")
    if process_observation(observed["sessionPID"]) != request.get("processObservation"):
        fail("APPLIANCE_SOURCE_SESSION_IDENTITY_CHANGED")
    return observed


def guest_acpi_ready(console):
    try:
        return bool(console.getGuestEnteredACPIMode())
    except AttributeError:
        return bool(console.guestEnteredACPIMode)

def main(request):
    if not re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", request.get("machineId", "")):
        fail("APPLIANCE_SOURCE_MACHINE_ID_REQUIRED")
    manager = sdk(request.get("executable"))
    session = None
    locked = False
    try:
        vbox, c = manager.vbox, manager.constants
        if request.get("version") and re.match(r"^\d+\.\d+\.\d+", str(vbox.version)).group() != request["version"]:
            fail("APPLIANCE_SOURCE_SDK_VERSION_MISMATCH")
        machine = vbox.findMachine(request["machineId"])
        require_binding(machine, request)
        result = observe(machine, c)
        result["version"] = str(vbox.version)
        mode = request["mode"]
        if mode == "inspect":
            # The registered session is provider ownership evidence, not an OS
            # disk handle or proof that a missing/old lock is stale.
            if result["sessionState"] in ("Locked","Unlocking","Spawning"):
                result["sessionCustody"] = "PROVIDER_SESSION_PRESENT"
            elif result["sessionState"] == "Unlocked":
                result["sessionCustody"] = "NO_PROVIDER_SESSION_AT_OBSERVATION"
            else:
                result["sessionCustody"] = "UNOBSERVED"
            if result["state"] == "Saved" and result["stateFilePath"]:
                try:
                    result["savedIdentity"] = file_identity(result["stateFilePath"])
                except OSError:
                    result["savedIdentity"] = None
            process = process_observation(result["sessionPID"])
            if result["state"] in ("Running","Paused") and result["sessionState"] == "Locked" and process:
                session = manager.getSessionObject(vbox)
                try:
                    machine.lockMachine(session, c.LockType_Shared)
                    locked = True
                    require_binding(session.machine, request)
                    console = session.console
                    result["sharedConsoleAvailable"] = bool(console)
                    result["guestAcpiReady"] = bool(console) and guest_acpi_ready(console)
                except Exception as exc:
                    result["guestAcpiReady"] = False
                    result["guestAcpiReason"] = str(exc)[:240]
                finally:
                    if locked:
                        session.unlockMachine()
                        locked = False
            again = observe(machine, c)
            for key in ("state", "lastStateChange", "sessionState", "sessionPID", "sessionName", "stateFilePath"):
                if result[key] != again[key]:
                    fail("APPLIANCE_SOURCE_PROVIDER_OBSERVATION_CHANGED")
            result["processObservation"] = process
            return result
        if mode not in ("discard", "resume", "powerbutton"):
            fail("APPLIANCE_SOURCE_ACTION_INVALID")
        require_epoch(machine, c, request)
        session = manager.getSessionObject(vbox)
        if mode in ("resume", "powerbutton"):
            expected = "Paused" if mode == "resume" else "Running"
            require_live_session(machine, c, request, expected)
            machine.lockMachine(session, c.LockType_Shared)
            locked = True
            require_epoch(machine, c, request)
            require_live_session(machine, c, request, expected)
            require_binding(session.machine, request)
            console = session.console
            if not console:
                fail("APPLIANCE_SOURCE_LIVE_CONSOLE_UNAVAILABLE")
            if mode == "resume":
                console.resume()
                require_live_session(machine, c, request, "Running")
            else:
                if not guest_acpi_ready(console):
                    fail("APPLIANCE_SOURCE_GUEST_ACPI_NOT_READY")
                console.powerButton()
            return {"action": mode, "previousState": expected, "providerSessionFenced": True}
        if mode == "discard":
            if result["state"] != "Saved" or result["sessionState"] != "Unlocked":
                fail("APPLIANCE_SOURCE_DISCARD_REQUIRES_SAVED_UNLOCKED_VM")
            machine.lockMachine(session, c.LockType_Write)
            locked = True
            mutable = session.machine
            current = require_epoch(mutable, c, request)
            saved = current["stateFilePath"]
            if not path_identity(saved, request.get("savedPath")) or file_identity(saved) != request.get("savedIdentity"):
                fail("APPLIANCE_SOURCE_SAVED_STATE_IDENTITY_CHANGED")
            # Vendor-native maintenance: keep the file for possible re-adoption.
            # No source disk, snapshot, or unrelated lock is removed.
            mutable.discardSavedState(False)
            after = observe(mutable, c)
            if after["state"] != "PoweredOff" or after["stateFilePath"] or file_identity(saved) != request["savedIdentity"]:
                fail("APPLIANCE_SOURCE_DISCARD_READBACK_UNCERTAIN")
            return {"action": mode, "state": after["state"], "savedPath": saved,
                    "savedFileRetained": True, "providerSessionFenced": True}
    finally:
        try:
            if locked:
                session.unlockMachine()
        finally:
            manager.deinit()

if __name__ == "__main__":
    try:
        print(json.dumps(main(json.loads(sys.argv[1])), ensure_ascii=True))
    except Exception as exc:
        # Command failure is not proof of non-effect. The caller reconciles
        # provider state before deciding whether any operation can be repeated.
        print(str(exc), file=sys.stderr)
        sys.exit(1)
