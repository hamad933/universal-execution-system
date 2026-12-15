"""Windows dispatch over the C API of the selected VirtualBox installation."""

import ctypes as c
from pathlib import Path
from runpy import run_path
from uuid import UUID


class InstalledComUnavailable(OSError):
    pass


VT_EMPTY, VT_NULL, VT_I4, VT_BSTR, VT_DISPATCH = 0, 1, 3, 8, 9
VT_BOOL, VT_UNKNOWN, VT_UI4, VT_I8, VT_UI8 = 11, 13, 19, 20, 21


class VariantValue(c.Union):
    _fields_ = [("signed", c.c_int32), ("unsigned", c.c_uint32),
                ("wide", c.c_int64), ("uwide", c.c_uint64), ("boolean", c.c_int16),
                ("pointer", c.c_void_p), ("record", c.c_void_p * 2)]


class Variant(c.Structure):
    _fields_ = [("vt", c.c_uint16), ("reserved", c.c_uint16 * 3), ("value", VariantValue)]


class DispatchParameters(c.Structure):
    _fields_ = [("args", c.POINTER(Variant)), ("named", c.c_void_p),
                ("count", c.c_uint32), ("named_count", c.c_uint32)]


null_guid = (c.c_byte * 16)()
dispatch_guid = (c.c_byte * 16).from_buffer_copy(UUID("00020400-0000-0000-c000-000000000046").bytes_le)


def method(pointer, index, result, *parameters):
    table = c.cast(pointer, c.POINTER(c.POINTER(c.c_void_p))).contents
    return c.WINFUNCTYPE(result, c.c_void_p, *parameters)(table[index])


def checked(result, name):
    if result < 0:
        raise OSError(f"VBOX_COM_{name.upper()}:0x{result & 0xffffffff:08x}")


class Dispatch:
    commands = {"findMachine", "lockMachine", "unlockMachine", "resume", "powerButton",
                "discardSavedState", "getGuestEnteredACPIMode"}

    def __init__(self, manager, pointer):
        if not pointer:
            raise InstalledComUnavailable("VBOX_COM_INTERFACE_UNAVAILABLE")
        self.manager = manager
        self.pointer = pointer
        manager.interfaces.append(pointer)

    def __getattr__(self, name):
        if name in self.commands:
            return lambda *args: self.invoke(name, 1, args)
        return self.invoke(name, 2, ())

    def invoke(self, name, flags, args):
        resolve = method(self.pointer, 5, c.c_long, c.c_void_p, c.POINTER(c.c_wchar_p),
                         c.c_uint32, c.c_uint32, c.POINTER(c.c_long))
        names = (c.c_wchar_p * 1)(name)
        member = c.c_long()
        checked(resolve(self.pointer, null_guid, names, 1, 0, c.byref(member)), name)
        values = (Variant * len(args))()
        result = Variant()
        try:
            for item, value in zip(values, reversed(args)):
                if isinstance(value, bool):
                    item.vt, item.value.boolean = VT_BOOL, -int(value)
                elif isinstance(value, int):
                    item.vt, item.value.signed = VT_I4, value
                elif isinstance(value, str):
                    item.vt, item.value.pointer = VT_BSTR, self.manager.ole.SysAllocString(value)
                elif isinstance(value, Dispatch):
                    method(value.pointer, 1, c.c_ulong)(value.pointer)
                    item.vt, item.value.pointer = VT_DISPATCH, value.pointer
                else:
                    raise TypeError("VBOX_COM_ARGUMENT_UNSUPPORTED")
            params = DispatchParameters(values, None, len(args), 0)
            invoke = method(self.pointer, 6, c.c_long, c.c_long, c.c_void_p, c.c_uint32, c.c_uint16,
                            c.POINTER(DispatchParameters), c.POINTER(Variant), c.c_void_p, c.c_void_p)
            checked(invoke(self.pointer, member, null_guid, 0, flags, c.byref(params), c.byref(result), None, None), name)
            return self.result(result)
        finally:
            self.manager.ole.VariantClear(c.byref(result))
            for value in values:
                self.manager.ole.VariantClear(c.byref(value))

    def result(self, result):
        kind, value = result.vt, result.value
        if kind in (VT_EMPTY, VT_NULL):
            return None
        if kind == VT_BSTR:
            return c.wstring_at(value.pointer) if value.pointer else ""
        if kind == VT_BOOL:
            return bool(value.boolean)
        if kind in (VT_I4, VT_UI4, VT_I8, VT_UI8):
            return {VT_I4: value.signed, VT_UI4: value.unsigned, VT_I8: value.wide, VT_UI8: value.uwide}[kind]
        if kind == VT_DISPATCH:
            interface = Dispatch(self.manager, value.pointer)
            result.vt = VT_EMPTY
            return interface
        if kind == VT_UNKNOWN:
            return self.manager.dispatch(value.pointer)
        raise TypeError(f"VBOX_COM_RESULT_UNSUPPORTED:{kind}")


class InstalledVBox:
    def __init__(self, executable):
        program = Path(executable).resolve(strict=True)
        directory = program.parent
        library = (directory / "VBoxCAPI.dll").resolve(strict=True)
        constants = (directory / "sdk" / "install" / "vboxapi" / "VirtualBox_constants.py").resolve(strict=True)
        if program.name.lower() != "vboxmanage.exe" or library.parent != directory or not constants.is_relative_to(directory):
            raise InstalledComUnavailable("VBOX_COM_INSTALLATION_MISMATCH")
        self.constants = run_path(str(constants))["VirtualBoxReflectionInfo"](False)
        self.interfaces = []
        self.ole = c.WinDLL("oleaut32.dll")
        self.ole.SysAllocString.argtypes = [c.c_wchar_p]
        self.ole.SysAllocString.restype = c.c_void_p
        self.ole.VariantClear.argtypes = [c.POINTER(Variant)]
        self.library = c.CDLL(str(library), winmode=0x1100)
        table = self.library.VBoxGetCAPIFunctions
        table.argtypes, table.restype = [c.c_uint32], c.c_void_p
        address = table(0x00040001)
        if not address:
            raise InstalledComUnavailable("VBOX_COM_CAPI_UNAVAILABLE")
        size, version = (c.c_uint32 * 2).from_address(address)
        if version != 0x00040001 or size < 8 + 4 * c.sizeof(c.c_void_p):
            raise InstalledComUnavailable("VBOX_COM_CAPI_VERSION_UNSUPPORTED")
        # V4.1 starts with GetVersion, GetAPIVersion, ClientInitialize and ClientUninitialize.
        startup, shutdown = (c.c_void_p * 4).from_address(address + 8)[2:]
        initialize = c.CFUNCTYPE(c.c_int32, c.c_void_p, c.POINTER(c.c_void_p))(startup)
        self.shutdown = c.CFUNCTYPE(None)(shutdown)
        client = c.c_void_p()
        checked(initialize(None, c.byref(client)), "client_initialize")
        try:
            self.interfaces.append(client.value)
            self.client = self.dispatch(client.value)
            self.vbox = self.client.virtualBox
        except Exception:
            self.deinit()
            raise

    def dispatch(self, pointer):
        result = c.c_void_p()
        query = method(pointer, 0, c.c_long, c.c_void_p, c.POINTER(c.c_void_p))
        checked(query(pointer, dispatch_guid, c.byref(result)), "query_interface")
        return Dispatch(self, result.value)

    def getSessionObject(self, _vbox):
        return self.client.session

    def deinit(self):
        for pointer in reversed(self.interfaces):
            if pointer:
                method(pointer, 2, c.c_ulong)(pointer)
        self.interfaces.clear()
        self.shutdown()
