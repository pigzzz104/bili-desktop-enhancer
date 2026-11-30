#!/usr/bin/env python3
"""
Generate a standard Windows x64 COFF resource object (.syso) containing:
  - RT_ICON (3) & RT_GROUP_ICON (14): application icon (16/32/48 DIB + 256 PNG)
  - RT_VERSION (16): VS_VERSIONINFO metadata
  - RT_MANIFEST (24): asInvoker UAC + Windows 10/11 compatibility manifest

Also supports --verify-pe <exe> to verify the linked PE resource directory and
confirm no high-risk PowerShell launcher literals exist in the binary.
"""
import argparse
import math
import os
import struct
import sys
import zlib


def render_icon_rgba(size):
    """Render the pink rounded-square sliders icon as top-down RGBA rows."""
    w = h = size
    r_corner = size * 0.22
    cx = cy = (size - 1) / 2.0
    half = size / 2.0
    pixels = bytearray(w * h * 4)
    idx = 0
    for y in range(h):
        t = y / max(1, h - 1)
        br = int(251 + (224 - 251) * t)
        bg = int(114 + (78 - 114) * t)
        bb = int(153 + (123 - 153) * t)
        ny = (y - cy) / half
        for x in range(w):
            dx = max(abs(x - cx) - (half - r_corner), 0.0)
            dy = max(abs(y - cy) - (half - r_corner), 0.0)
            dist = math.hypot(dx, dy) - r_corner
            if dist > 0.7:
                idx += 4
                continue
            alpha = int(max(0.0, min(1.0, 0.7 - dist)) * 255)
            nx = (x - cx) / half
            on_icon = (
                (abs(ny + 0.24) < 0.055 and abs(nx) < 0.48)
                or math.hypot(nx + 0.16, ny + 0.24) < 0.145
                or (abs(ny - 0.24) < 0.055 and abs(nx) < 0.48)
                or math.hypot(nx - 0.16, ny - 0.24) < 0.145
            )
            if on_icon:
                pixels[idx : idx + 4] = bytes((255, 255, 255, alpha))
            else:
                pixels[idx : idx + 4] = bytes((br, bg, bb, alpha))
            idx += 4
    return pixels


def encode_png(size, rgba):
    rows = []
    stride = size * 4
    for y in range(size):
        rows.append(b"\x00" + bytes(rgba[y * stride : (y + 1) * stride]))
    raw = b"".join(rows)

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def encode_dib_icon_frame(size, rgba):
    """Build a 32-bit BGRA DIB + AND mask for classic Windows icon sizes."""
    stride = size * 4
    xor_buf = bytearray(size * size * 4)
    dst = 0
    for y in range(size - 1, -1, -1):
        row_off = y * stride
        for x in range(size):
            p = row_off + x * 4
            r, g, b, a = rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3]
            xor_buf[dst : dst + 4] = bytes((b, g, r, a))
            dst += 4
    and_row_bytes = ((size + 31) // 32) * 4
    and_buf = bytes(and_row_bytes * size)
    header = struct.pack(
        "<IiiHHIIiiII",
        40,
        size,
        size * 2,
        1,
        32,
        0,
        len(xor_buf) + len(and_buf),
        0,
        0,
        0,
        0,
    )
    return header + bytes(xor_buf) + and_buf


def build_icon_resources():
    frames = []
    for icon_id, size in enumerate((16, 32, 48, 256), start=1):
        rgba = render_icon_rgba(size)
        if size == 256:
            data = encode_png(size, rgba)
        else:
            data = encode_dib_icon_frame(size, rgba)
        frames.append((icon_id, size, data))

    grp = bytearray(struct.pack("<HHH", 0, 1, len(frames)))
    for icon_id, size, data in frames:
        dim = 0 if size >= 256 else size
        grp.extend(struct.pack("<BBBBHHIH", dim, dim, 0, 0, 1, 32, len(data), icon_id))
    return [(i, d) for i, _, d in frames], bytes(grp)


def pad4(buf):
    rem = len(buf) % 4
    return buf + (b"\x00" * (4 - rem) if rem else b"")


def encode_u16_z(s):
    return (s + "\x00").encode("utf-16le")


def build_version_block(key, value_bytes, value_len_field, block_type, children):
    out = bytearray()
    out.extend(struct.pack("<HHH", 0, value_len_field, block_type))
    out.extend(encode_u16_z(key))
    out = bytearray(pad4(bytes(out)))
    if value_bytes:
        out.extend(value_bytes)
        if children:
            out = bytearray(pad4(bytes(out)))
    for idx, child in enumerate(children):
        out.extend(child)
        if idx < len(children) - 1:
            out = bytearray(pad4(bytes(out)))
    struct.pack_into("<H", out, 0, len(out))
    return bytes(out)


def parse_version_quad(ver_str):
    clean = ver_str.strip().lstrip("vV").split("-", 1)[0]
    parts = [int(p) for p in clean.split(".") if p.isdigit()]
    while len(parts) < 4:
        parts.append(0)
    return tuple(parts[:4])


def build_version_info(version_str):
    major, minor, patch, build = parse_version_quad(version_str)
    ver_dot = f"{major}.{minor}.{patch}.{build}"
    ver_short = f"{major}.{minor}.{patch}"

    fixed = struct.pack(
        "<13I",
        0xFEEF04BD,
        0x00010000,
        (major << 16) | minor,
        (patch << 16) | build,
        (major << 16) | minor,
        (patch << 16) | build,
        0x0000003F,
        0x00000000,
        0x00040004,  # VOS_NT_WINDOWS32
        0x00000001,  # VFT_APP
        0x00000000,
        0x00000000,
        0x00000000,
    )

    strings = [
        ("CompanyName", "Bili Desktop Enhancer Open Source"),
        ("FileDescription", "Bili Desktop Enhancer Launcher"),
        ("FileVersion", ver_dot),
        ("InternalName", "bili-desktop-enhancer"),
        ("LegalCopyright", "MIT License"),
        ("OriginalFilename", "Bili-Enhancer-windows-amd64.exe"),
        ("ProductName", "Bili Desktop Enhancer"),
        ("ProductVersion", ver_short),
    ]
    str_blocks = []
    for k, v in strings:
        v_bytes = encode_u16_z(v)
        # wValueLength for String blocks is UTF-16 code unit count including NUL
        str_blocks.append(build_version_block(k, v_bytes, len(v) + 1, 1, []))

    string_table = build_version_block("040904B0", b"", 0, 1, str_blocks)
    string_file_info = build_version_block("StringFileInfo", b"", 0, 1, [string_table])

    var_val = struct.pack("<HH", 0x0409, 0x04B0)
    var_block = build_version_block("Translation", var_val, len(var_val), 0, [])
    var_file_info = build_version_block("VarFileInfo", b"", 0, 1, [var_block])

    return build_version_block(
        "VS_VERSION_INFO", fixed, len(fixed), 0, [string_file_info, var_file_info]
    )


def build_manifest(version_str):
    major, minor, patch, build = parse_version_quad(version_str)
    ver_quad = f"{major}.{minor}.{patch}.{build}"
    xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="{ver_quad}" processorArchitecture="amd64" name="BiliDesktopEnhancer.Launcher" type="win32"/>
  <description>Bili Desktop Enhancer Launcher</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}}"/>
      <supportedOS Id="{{1f676c76-80e1-4239-95bb-83d0f6d0da78}}"/>
      <supportedOS Id="{{4a2f28e3-53b9-4441-ba9c-d69d4a4a6e38}}"/>
      <supportedOS Id="{{35138b9a-5d96-4fbd-8e2d-a2440225f93a}}"/>
    </application>
  </compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    </windowsSettings>
  </application>
</assembly>
"""
    return xml.encode("utf-8")


def build_rsrc_coff(resources):
    """
    Build an amd64 COFF object file containing a single .rsrc section.
    resources: list of (type_id, name_id, lang_id, data_bytes)
    """
    tree = {}
    for t_id, n_id, l_id, data in resources:
        tree.setdefault(t_id, {}).setdefault(n_id, {})[l_id] = data

    type_ids = sorted(tree.keys())

    # Calculate directory table sizes
    l1_size = 16 + 8 * len(type_ids)
    l2_offsets = {}
    cursor = l1_size
    for t_id in type_ids:
        l2_offsets[t_id] = cursor
        cursor += 16 + 8 * len(tree[t_id])

    l3_offsets = {}
    for t_id in type_ids:
        for n_id in sorted(tree[t_id].keys()):
            l3_offsets[(t_id, n_id)] = cursor
            cursor += 16 + 8 * len(tree[t_id][n_id])

    data_entry_offsets = {}
    for t_id in type_ids:
        for n_id in sorted(tree[t_id].keys()):
            for l_id in sorted(tree[t_id][n_id].keys()):
                data_entry_offsets[(t_id, n_id, l_id)] = cursor
                cursor += 16

    # Align payload start to 8 bytes
    if cursor % 8:
        cursor += 8 - (cursor % 8)

    payload_offsets = {}
    payloads = bytearray()
    for t_id in type_ids:
        for n_id in sorted(tree[t_id].keys()):
            for l_id in sorted(tree[t_id][n_id].keys()):
                raw = tree[t_id][n_id][l_id]
                payload_offsets[(t_id, n_id, l_id)] = cursor + len(payloads)
                payloads.extend(raw)
                rem = len(payloads) % 8
                if rem:
                    payloads.extend(b"\x00" * (8 - rem))

    rsrc = bytearray()

    # Level 1 directory
    rsrc.extend(struct.pack("<IIHHHH", 0, 0, 0, 0, 0, len(type_ids)))
    for t_id in type_ids:
        rsrc.extend(struct.pack("<II", t_id, 0x80000000 | l2_offsets[t_id]))

    # Level 2 directories
    for t_id in type_ids:
        n_ids = sorted(tree[t_id].keys())
        rsrc.extend(struct.pack("<IIHHHH", 0, 0, 0, 0, 0, len(n_ids)))
        for n_id in n_ids:
            rsrc.extend(struct.pack("<II", n_id, 0x80000000 | l3_offsets[(t_id, n_id)]))

    # Level 3 directories
    for t_id in type_ids:
        for n_id in sorted(tree[t_id].keys()):
            l_ids = sorted(tree[t_id][n_id].keys())
            rsrc.extend(struct.pack("<IIHHHH", 0, 0, 0, 0, 0, len(l_ids)))
            for l_id in l_ids:
                rsrc.extend(struct.pack("<II", l_id, data_entry_offsets[(t_id, n_id, l_id)]))

    # Data entries + relocations (IMAGE_REL_AMD64_ADDR32NB = 0x0003)
    relocs = bytearray()
    num_relocs = 0
    for t_id in type_ids:
        for n_id in sorted(tree[t_id].keys()):
            for l_id in sorted(tree[t_id][n_id].keys()):
                entry_off = len(rsrc)
                assert entry_off == data_entry_offsets[(t_id, n_id, l_id)]
                data_off = payload_offsets[(t_id, n_id, l_id)]
                data_len = len(tree[t_id][n_id][l_id])
                rsrc.extend(struct.pack("<IIII", data_off, data_len, 0, 0))
                relocs.extend(struct.pack("<IIH", entry_off, 0, 0x0003))
                num_relocs += 1

    while len(rsrc) < cursor:
        rsrc.append(0)
    rsrc.extend(payloads)

    # COFF File Header (20) + Section Header (40) = 60 bytes
    raw_ptr = 60
    reloc_ptr = raw_ptr + len(rsrc)
    sym_ptr = reloc_ptr + len(relocs)

    coff_header = struct.pack(
        "<HHIIIHH",
        0x8664,  # IMAGE_FILE_MACHINE_AMD64
        1,       # NumberOfSections
        0,       # TimeDateStamp
        sym_ptr, # PointerToSymbolTable
        1,       # NumberOfSymbols
        0,       # SizeOfOptionalHeader
        0,       # Characteristics
    )
    sec_header = struct.pack(
        "<8sIIIIIIHHI",
        b".rsrc\x00\x00\x00",
        0,
        0,
        len(rsrc),
        raw_ptr,
        reloc_ptr,
        0,
        num_relocs,
        0,
        0x40000040,  # IMAGE_SCN_CNT_INITIALIZED_DATA | IMAGE_SCN_MEM_READ
    )
    # 1 symbol: ".rsrc" (section 1, static)
    sym_entry = struct.pack("<8sIhHBB", b".rsrc\x00\x00\x00", 0, 1, 0, 3, 0)
    str_table = struct.pack("<I", 4)

    return coff_header + sec_header + bytes(rsrc) + bytes(relocs) + sym_entry + str_table


def verify_pe(exe_path):
    with open(exe_path, "rb") as f:
        data = f.read()

    if data[:2] != b"MZ":
        raise SystemExit("Not a valid MZ/PE file")
    pe_off = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe_off : pe_off + 4] != b"PE\x00\x00":
        raise SystemExit("Missing PE signature")

    machine, num_sec, _, _, _, opt_size, _ = struct.unpack_from("<HHIIIHH", data, pe_off + 4)
    if machine != 0x8664:
        raise SystemExit(f"Unexpected PE machine: 0x{machine:x}")

    opt_off = pe_off + 24
    magic = struct.unpack_from("<H", data, opt_off)[0]
    if magic != 0x20B:
        raise SystemExit(f"Expected PE32+ (0x20b), got 0x{magic:x}")

    # Resource directory entry is DataDirectory[2] at opt_off + 112 + 2*8
    rsrc_rva, rsrc_size = struct.unpack_from("<II", data, opt_off + 112 + 16)
    if rsrc_rva == 0 or rsrc_size == 0:
        raise SystemExit("PE has no .rsrc resource directory")

    sec_off = opt_off + opt_size
    sections = []
    for i in range(num_sec):
        name, vsize, vaddr, raw_sz, raw_ptr = struct.unpack_from("<8sIIII", data, sec_off + i * 40)
        sections.append((name.rstrip(b"\x00").decode("ascii", "replace"), vsize, vaddr, raw_sz, raw_ptr))

    def rva_to_off(rva):
        for _, vsize, vaddr, raw_sz, raw_ptr in sections:
            span = max(vsize, raw_sz)
            if vaddr <= rva < vaddr + span:
                return raw_ptr + (rva - vaddr)
        raise SystemExit(f"RVA 0x{rva:x} not mapped to any section")

    base = rva_to_off(rsrc_rva)
    _, _, _, _, n_named, n_id = struct.unpack_from("<IIHHHH", data, base)
    found_types = {}
    for i in range(n_named + n_id):
        res_id, entry_off = struct.unpack_from("<II", data, base + 16 + i * 8)
        if not (entry_off & 0x80000000):
            continue
        l2 = base + (entry_off & 0x7FFFFFFF)
        _, _, _, _, n2_named, n2_id = struct.unpack_from("<IIHHHH", data, l2)
        items = []
        for j in range(n2_named + n2_id):
            id2, off2 = struct.unpack_from("<II", data, l2 + 16 + j * 8)
            l3 = base + (off2 & 0x7FFFFFFF)
            _, _, _, _, n3_named, n3_id = struct.unpack_from("<IIHHHH", data, l3)
            for k in range(n3_named + n3_id):
                _, off3 = struct.unpack_from("<II", data, l3 + 16 + k * 8)
                data_rva, data_sz, _, _ = struct.unpack_from("<IIII", data, base + off3)
                d_off = rva_to_off(data_rva)
                items.append((id2, data[d_off : d_off + data_sz]))
        found_types[res_id] = items

    for req_type in (3, 14, 16, 24):
        if req_type not in found_types or not found_types[req_type]:
            raise SystemExit(f"Missing required PE resource type {req_type}")

    ver_blob = found_types[16][0][1]
    if b"\xbd\x04\xef\xfe" not in ver_blob:
        raise SystemExit("Invalid VS_FIXEDFILEINFO signature in RT_VERSION")

    manifest_txt = found_types[24][0][1].decode("utf-8", errors="strict")
    if 'level="asInvoker"' not in manifest_txt:
        raise SystemExit("Manifest missing asInvoker declaration")

    forbidden = [
        b"-EncodedCommand",
        b"-ExecutionPolicy",
        b"WScript.Shell",
        b"powershell.exe",
    ]
    for pat in forbidden:
        if pat in data:
            raise SystemExit(f"Forbidden high-risk literal found in PE binary: {pat!r}")

    print(
        f"PE resource verification passed: {os.path.basename(exe_path)} "
        f"(RT_ICON={len(found_types[3])}, RT_GROUP_ICON={len(found_types[14])}, "
        f"RT_VERSION={len(ver_blob)}B, RT_MANIFEST={len(manifest_txt)}B, 0 risky literals)"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", default="1.2.0")
    parser.add_argument("--output", default="rsrc_windows_amd64.syso")
    parser.add_argument("--verify-pe", default="")
    args = parser.parse_args()

    if args.verify_pe:
        verify_pe(args.verify_pe)
        return

    icon_frames, group_icon = build_icon_resources()
    version_info = build_version_info(args.version)
    manifest = build_manifest(args.version)

    resources = []
    for icon_id, frame_bytes in icon_frames:
        resources.append((3, icon_id, 0x0409, frame_bytes))
    resources.append((14, 1, 0x0409, group_icon))
    resources.append((16, 1, 0x0409, version_info))
    resources.append((24, 1, 0x0409, manifest))

    coff = build_rsrc_coff(resources)
    with open(args.output, "wb") as f:
        f.write(coff)
    print(f"Generated {args.output} ({len(coff)} bytes) for version {args.version}")


if __name__ == "__main__":
    main()
