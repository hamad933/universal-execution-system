"""Read-only Windows source-file access diagnosis using native share semantics.

Restart Manager observations are associated resource users, not permission to
terminate a process or delete a marker. A successful probe is not a retained
read lease and an empty process list never establishes a stale lock.
"""
import ctypes as C
import json
import sys
from ctypes import wintypes as W

if sys.platform != "win32":
    raise SystemExit("APPLIANCE_SOURCE_WINDOWS_ACCESS_PROVIDER_REQUIRED")
k = C.WinDLL("kernel32", use_last_error=True)
rm = C.WinDLL("Rstrtmgr", use_last_error=True)
INVALID = C.c_void_p(-1).value
k.CreateFileW.argtypes = [W.LPCWSTR, W.DWORD, W.DWORD, W.LPVOID, W.DWORD, W.DWORD, W.HANDLE]
k.CreateFileW.restype = W.HANDLE
k.CloseHandle.argtypes = [W.HANDLE]
k.CloseHandle.restype = W.BOOL
k.OpenProcess.argtypes = [W.DWORD, W.BOOL, W.DWORD]
k.OpenProcess.restype = W.HANDLE
k.GetProcessTimes.argtypes = [W.HANDLE] + [C.POINTER(W.FILETIME)] * 4
k.GetProcessTimes.restype = W.BOOL
k.QueryFullProcessImageNameW.argtypes = [W.HANDLE, W.DWORD, W.LPWSTR, C.POINTER(W.DWORD)]
k.QueryFullProcessImageNameW.restype = W.BOOL

class UniqueProcess(C.Structure):
    _fields_ = [("pid", W.DWORD), ("started", W.FILETIME)]

class ProcessInfo(C.Structure):
    _fields_ = [("process", UniqueProcess), ("app", W.WCHAR * 256),
                ("service", W.WCHAR * 64), ("kind", C.c_int), ("status", W.ULONG),
                ("session", W.DWORD), ("restartable", W.BOOL)]

rm.RmStartSession.argtypes = [C.POINTER(W.DWORD), W.DWORD, W.LPWSTR]
rm.RmStartSession.restype = W.DWORD
rm.RmEndSession.argtypes = [W.DWORD]
rm.RmEndSession.restype = W.DWORD
rm.RmRegisterResources.argtypes = [W.DWORD, W.UINT, C.POINTER(W.LPCWSTR),
                                  W.UINT, C.POINTER(UniqueProcess), W.UINT, C.POINTER(W.LPCWSTR)]
rm.RmRegisterResources.restype = W.DWORD
rm.RmGetList.argtypes = [W.DWORD, C.POINTER(W.UINT), C.POINTER(W.UINT),
                         C.POINTER(ProcessInfo), C.POINTER(W.DWORD)]
rm.RmGetList.restype = W.DWORD

def ticks(ft):
    return (int(ft.dwHighDateTime) << 32) | int(ft.dwLowDateTime)

def process_identity(item):
    pid = int(item.process.pid)
    birth = ticks(item.process.started)
    result = {"pid": pid, "creationIdentity": str(birth), "application": item.app,
              "service": item.service or None, "identity": "RM_REPORTED_NOT_REVALIDATED"}
    handle = k.OpenProcess(0x1000, False, pid)
    if not handle:
        return result
    try:
        created, exited, kernel, user = [W.FILETIME() for _ in range(4)]
        if not k.GetProcessTimes(handle, C.byref(created), C.byref(exited), C.byref(kernel), C.byref(user)):
            return result
        if ticks(created) != birth:
            result["identity"] = "PID_REUSED_OR_CHANGED"
            return result
        result["identity"] = "PROCESS_CREATION_MATCHED"
        path = C.create_unicode_buffer(32768)
        size = W.DWORD(len(path))
        if k.QueryFullProcessImageNameW(handle, 0, path, C.byref(size)):
            result["executable"] = path.value
        return result
    finally:
        k.CloseHandle(handle)

def using_resource(path):
    session, key = W.DWORD(), C.create_unicode_buffer(33)
    code = rm.RmStartSession(C.byref(session), 0, key)
    if code:
        return {"state": "UNAVAILABLE", "win32": int(code), "processes": []}
    try:
        files = (W.LPCWSTR * 1)(path)
        code = rm.RmRegisterResources(session, 1, files, 0, None, 0, None)
        if code:
            return {"state": "UNAVAILABLE", "win32": int(code), "processes": []}
        for _ in range(4):
            needed, count, reasons = W.UINT(), W.UINT(), W.DWORD()
            code = rm.RmGetList(session, C.byref(needed), C.byref(count), None, C.byref(reasons))
            if code == 0 and needed.value == 0:
                return {"state": "OBSERVED", "processes": []}
            if code != 234:
                return {"state": "UNAVAILABLE", "win32": int(code), "processes": []}
            # Allocate only the exact number reported by the OS.
            count.value = needed.value
            info = (ProcessInfo * count.value)()
            code = rm.RmGetList(session, C.byref(needed), C.byref(count), info, C.byref(reasons))
            if code == 0:
                return {"state": "OBSERVED", "processes": [process_identity(item) for item in info[:count.value]]}
            if code != 234:
                return {"state": "UNAVAILABLE", "win32": int(code), "processes": []}
        return {"state": "CHANGED_DURING_OBSERVATION", "processes": []}
    finally:
        rm.RmEndSession(session)

def probe(path):
    # Same GENERIC_READ / FILE_SHARE_READ boundary used by staged import.
    handle = k.CreateFileW(path, 0x80000000, 1, None, 3, 0x80, None)
    if handle == INVALID or handle is None:
        code = C.get_last_error()
        state = {32:"SHARING_CONFLICT",33:"LOCK_CONFLICT",5:"ACCESS_DENIED",
                 2:"MISSING",3:"MISSING"}.get(code, "READ_ACCESS_UNAVAILABLE")
        return {"state": state, "win32": code}
    k.CloseHandle(handle)
    return {"state": "READ_SHARE_AVAILABLE_AT_OBSERVATION"}

def diagnose(resource):
    path = resource["path"]
    first = probe(path)
    users = using_resource(path) if first["state"] in ("SHARING_CONFLICT","LOCK_CONFLICT") else None
    second = probe(path) if users else first
    return {"path": path, "kind": resource["kind"], "access": second,
            "initialAccess": first, "resourceUsers": users, "changedDuringObservation": first != second,
            "custodyHeld": False, "staleLockEstablished": False}

if __name__ == "__main__":
    resources = json.loads(sys.argv[1])
    print(json.dumps([diagnose(resource) for resource in resources], ensure_ascii=True))
