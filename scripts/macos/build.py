"""Build a universal Stalkxr test app on Windows. No remote build service."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TAURI = ROOT / "src-tauri"
TARGET = TAURI / "target"
ARCHES = ("aarch64-apple-darwin", "x86_64-apple-darwin")
CONFIG = json.loads((TAURI / "tauri.conf.json").read_text())
MAC = json.loads((TAURI / "tauri.macos.conf.json").read_text())
MINIMUM = MAC["bundle"]["macOS"]["minimumSystemVersion"]
VERSION = CONFIG["version"]
SIGNER = "apple-codesign-0.29.0-x86_64-pc-windows-msvc"
STUBS = "cross-sysroot-0.10.2"


def run(*args, env=None):
    subprocess.run(args, cwd=ROOT, env=env, check=True)


def download(path, url, checksum):
    if not path.is_file():
        print("Downloading", path.name, flush=True)
        with urllib.request.urlopen(url, timeout=100) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != checksum:
            raise RuntimeError(f"Checksum mismatch for {path.name}")
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise RuntimeError(f"Checksum mismatch for cached {path.name}")
    return path


def prepare_sdk(work):
    """Assemble link-only framework declarations. No Apple binaries are bundled."""
    bundle = download(
        work / f"{STUBS}.crate",
        f"https://static.crates.io/crates/cross-sysroot/{STUBS}.crate",
        "1e2eeeda4556692f19f5cb0cfd9172fa10017b646a4befd89b094d5099b2cf74",
    )
    sdk = work / "MacOSX.sdk"

    def put(path, text):
        file = sdk / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8", newline="\n")

    with tarfile.open(bundle) as archive:
        files = {
            Path(m.name).name: archive.extractfile(m).read().decode()
            for m in archive if m.isfile() and m.name.startswith(f"{STUBS}/data/")
            and m.name.endswith((".tbd", "SDKSettings.json", "macos-additions.json"))
        }
    put("SDKSettings.json", files["SDKSettings.json"])
    additions = json.loads(files["macos-additions.json"])
    # The published stubs do not include UserNotifications. These are the three
    # Objective-C classes used by daily/macos.rs, available since macOS 10.14.
    files["UserNotifications.tbd"] = """--- !tapi-tbd
tbd-version: 4
targets: [ x86_64-macos, arm64-macos ]
install-name: '/System/Library/Frameworks/UserNotifications.framework/Versions/A/UserNotifications'
current-version: 1.0.0
compatibility-version: 1.0.0
exports:
  - targets: [ x86_64-macos, arm64-macos ]
    objc-classes: [ UNUserNotificationCenter, UNMutableNotificationContent, UNNotificationRequest ]
...
"""
    for filename, text in files.items():
        if not filename.endswith(".tbd"):
            continue
        name = Path(filename).stem
        install = re.search(r"^install-name:\s*(.+)$", text, re.M)[1].strip().strip("'")
        if name == "libSystem":
            text = re.sub(r",\s*arm64e\.x1-\w+", "", text)
            for alias in ("c", "m", "pthread", "dl", "info", "rpcsvc"):
                put(f"usr/lib/lib{alias}.tbd", text)
        symbols = [s for s, v in additions.get(install, {}).items()
                   if tuple(map(int, v.split("."))) <= tuple(map(int, MINIMUM.split(".")))]
        if symbols:
            arch = re.search(r"targets:\s+(\[.*?\])", text)[1]
            exports = f"exports:\n  - targets: {arch}\n    symbols: [ {', '.join(symbols)} ]\n"
            text = text.replace("exports:\n", exports, 1)
        directory = "usr/lib" if name.startswith("lib") else f"System/Library/Frameworks/{name}.framework"
        put(f"{directory}/{filename}", text)
        put(Path(install.lstrip("/")).with_suffix(".tbd"), text)
    return sdk, json.loads(files["SDKSettings.json"])["Version"]


def prepare_signer(work):
    bundle = download(
        work / f"{SIGNER}.zip",
        f"https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/{SIGNER}.zip",
        "54bb500e2da7a8de02fcae0f331d1cac6e6d7173b4281042ff9c528ba3159aaa",
    )
    signer = work / "rcodesign.exe"
    with zipfile.ZipFile(bundle) as archive:
        signer.write_bytes(archive.read(f"{SIGNER}/rcodesign.exe"))
    return signer


def prepare_build(work):
    sdk, version = prepare_sdk(work)
    zig = work / "compiler" / "ziglang" / "zig.exe"
    if not zig.exists():
        run(sys.executable, "-m", "pip", "install", "--target", work / "compiler", "ziglang==0.14.1")
    # cc-rs uses clang's arm64-apple-macosx spelling. Zig uses aarch64-macos.
    compiler = work / "zigcc.py"
    compiler.write_text(
        "import sys, subprocess\n"
        "args = [s for s in sys.argv[3:] if not s.startswith('--target=')]\n"
        "sys.exit(subprocess.call([sys.argv[1], 'cc', '-target', sys.argv[2], *args]))\n"
    )
    ar = work / "llvm-ar.cmd"
    ar.write_text(f'@"{zig}" ar %*\n')
    linker = work / "fix-linker.exe"
    run("rustc", HERE / "linker.rs", "-o", linker)
    rust = Path(subprocess.check_output(["rustc", "--print", "sysroot"], text=True).strip())
    lld = rust / "lib/rustlib/x86_64-pc-windows-msvc/bin/rust-lld.exe"
    if not lld.exists():
        raise RuntimeError("The x64 MSVC Rust toolchain with rust-lld is required.")
    env = dict(os.environ, STALKXR_LLD=str(lld), SDKROOT=str(sdk),
               MACOSX_DEPLOYMENT_TARGET=MINIMUM, CARGO_TARGET_DIR=str(TARGET),
               ZIG_LOCAL_CACHE_DIR=str(work / "zig-local"), ZIG_GLOBAL_CACHE_DIR=str(work / "zig-cache"))
    for target, cpu, label in zip(ARCHES, ["aarch64", "x86_64"], ["arm", "intel"]):
        cc = work / f"clang-{label}.cmd"
        cc.write_text(f'@"{sys.executable}" "{compiler}" "{zig}" {cpu}-macos %*\n')
        key = target.replace("-", "_")
        env[f"CC_{key}"] = str(cc)
        env[f"AR_{key}"] = str(ar)
    # Rust embeds source paths in panic locations, even in stripped builds.
    # Encode arguments separately to preserve spaces in account and project names.
    env["CARGO_ENCODED_RUSTFLAGS"] = "\x1f".join([
        "-Clinker-flavor=ld64.lld", f"-Clinker={linker}", "-Clink-arg=-syslibroot",
        f"-Clink-arg={sdk}", "-Clink-arg=-platform_version", "-Clink-arg=macos",
        f"-Clink-arg={MINIMUM}", f"-Clink-arg={version}",
        f"--remap-path-prefix={Path.home()}=/build", f"--remap-path-prefix={ROOT}=/src",
    ])
    return env


def bundle_info():
    identifier = CONFIG["identifier"]
    profile_type = identifier + ".profile"
    return {
        "CFBundleName": CONFIG["productName"], "CFBundleDisplayName": CONFIG["productName"],
        "CFBundleIdentifier": identifier, "CFBundleExecutable": "stalkxr",
        "CFBundleVersion": VERSION, "CFBundleShortVersionString": VERSION,
        "CFBundleDevelopmentRegion": "en", "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundlePackageType": "APPL", "CFBundleIconFile": "icon.icns",
        "NSHighResolutionCapable": True, "NSPrincipalClass": "NSApplication",
        "LSMinimumSystemVersion": MINIMUM, "LSApplicationCategoryType": "public.app-category.utilities",
        "CFBundleDocumentTypes": [{
            "CFBundleTypeName": "Stalkxr profile", "CFBundleTypeRole": "Editor",
            "CFBundleTypeExtensions": ["stalkxr"], "LSHandlerRank": "Owner",
            "LSItemContentTypes": [profile_type],
        }],
        "UTExportedTypeDeclarations": [{
            "UTTypeIdentifier": profile_type, "UTTypeDescription": "Stalkxr profile",
            "UTTypeConformsTo": ["public.json"],
            "UTTypeTagSpecification": {"public.filename-extension": ["stalkxr"]},
        }],
    }


def package(work, signer, output):
    with tempfile.TemporaryDirectory(dir=work) as tmp:
        app = Path(tmp) / "Stalkxr.app"
        contents = app / "Contents"
        exe = contents / "MacOS/stalkxr"
        exe.parent.mkdir(parents=True)
        (contents / "Resources").mkdir()
        shutil.copyfile(TAURI / "icons/icon.icns", contents / "Resources/icon.icns")
        (contents / "Info.plist").write_bytes(plistlib.dumps(bundle_info()))
        run(signer, "macho-universal-create", "-o", exe, *(TARGET / t / "release/stalkxr" for t in ARCHES))
        run(signer, "sign", app)
        verify_architectures(exe.read_bytes(), contents)
        archive = Path(tmp) / "Stalkxr.zip"
        # Windows ZIP defaults drop the executable bit. Write Unix mode bits explicitly.
        with zipfile.ZipFile(archive, "w") as z:
            for path in sorted(app.rglob("*")):
                if path.is_file():
                    info = zipfile.ZipInfo.from_file(path, path.relative_to(tmp).as_posix())
                    info.create_system = 3
                    info.external_attr = (stat.S_IFREG | (0o755 if path == exe else 0o644)) << 16
                    z.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(archive) as z:
            executable = z.getinfo("Stalkxr.app/Contents/MacOS/stalkxr")
            if z.testzip() or (executable.external_attr >> 16) & 0o111 != 0o111:
                raise RuntimeError("Damaged archive or missing launch permissions")
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(archive, output)
    print(output, hashlib.sha256(output.read_bytes()).hexdigest())


def check_signature(image, offset, contents):
    """Verify the ad-hoc CodeDirectory. There is no Developer ID CMS certificate."""
    magic, length, count = struct.unpack_from(">3I", image, offset)
    if magic != 0xFADE0CC0 or offset + length > len(image):
        raise RuntimeError("Invalid embedded signature")
    slots = dict(struct.unpack_from(">II", image, offset + 12 + i * 8) for i in range(count))
    start = offset + slots[0]
    magic, _, _, flags, hashes, ident, special, pages, limit, width, algorithm, _, shift = (
        struct.unpack_from(">9I4B", image, start)
    )
    if (magic, flags & 2, limit, width, algorithm) != (0xFADE0C02, 2, offset, 32, 2):
        raise RuntimeError("Expected an ad-hoc SHA-256 code directory")
    if image[start + ident:].split(b"\0", 1)[0].decode() != CONFIG["identifier"]:
        raise RuntimeError("Incorrect bundle identifier")
    page = 1 << shift
    if pages != (limit + page - 1) // page or special < 3:
        raise RuntimeError("Incomplete signature coverage")

    def check(index, payload):
        at = start + hashes + index * width
        if hashlib.sha256(payload).digest() != image[at:at + width]:
            raise RuntimeError(f"Signature mismatch at slot {index}")

    for i in range(pages):
        check(i, image[i * page:min((i + 1) * page, limit)])
    check(-1, (contents / "Info.plist").read_bytes())
    req = offset + slots[2]
    check(-2, image[req:req + struct.unpack_from(">I", image, req + 4)[0]])
    resources = (contents / "_CodeSignature/CodeResources").read_bytes()
    check(-3, resources)
    icon = (contents / "Resources/icon.icns").read_bytes()
    if plistlib.loads(resources)["files2"]["Resources/icon.icns"]["hash2"] != hashlib.sha256(icon).digest():
        raise RuntimeError("Icon hash mismatch")


def verify_architectures(data, contents):
    if struct.unpack_from(">II", data) != (0xCAFEBABE, 2):
        raise RuntimeError("Expected a universal Mach-O with two slices")
    cpus = set()
    for i in range(2):
        cpu, _, offset, size, align = struct.unpack_from(">5I", data, 8 + i * 20)
        magic, inner_cpu, _, kind, count = struct.unpack_from("<5I", data, offset)
        if (magic, inner_cpu, kind) != (0xFEEDFACF, cpu, 2) or offset + size > len(data) or offset % (1 << align):
            raise RuntimeError("Invalid Mach-O slice")
        commands = set()
        pos = offset + 32
        for _ in range(count):
            cmd, length = struct.unpack_from("<II", data, pos)
            commands.add(cmd)
            if cmd == 0x1D:
                check_signature(data[offset:offset + size], struct.unpack_from("<I", data, pos + 8)[0], contents)
            if cmd == 0x32:
                platform, minimum = struct.unpack_from("<II", data, pos + 8)
                if platform != 1 or f"{minimum >> 16}.{minimum >> 8 & 255}" != MINIMUM:
                    raise RuntimeError("Incorrect macOS deployment target")
            pos += length
        if not {0x32, 0x1D, 0x80000028} <= commands:
            raise RuntimeError("Missing version, code signature or entry point")
        cpus.add(cpu)
    if cpus != {0x01000007, 0x0100000C}:
        raise RuntimeError("Expected Intel and Apple silicon")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work", type=Path, default=TARGET / "mac-cross")
    parser.add_argument("--output", type=Path, default=TARGET / f"Stalkxr-{VERSION}-macOS-universal.zip")
    parser.add_argument("--desktop-client", type=Path, help="Optional publisher Desktop OAuth JSON")
    args = parser.parse_args()
    work = args.work.resolve()
    if os.name != "nt" or " " in str(work):
        parser.error("Use Windows x64 and a --work path without spaces.")
    work.mkdir(parents=True, exist_ok=True)
    run("rustup", "target", "add", *ARCHES)
    run("npm.cmd", "run", "build")
    signer = prepare_signer(work)
    env = prepare_build(work)
    if args.desktop_client:
        client = json.loads(args.desktop_client.read_text(encoding="utf-8"))["installed"]
        keys = {k: client[k] for k in ("client_id", "client_secret")}
        env["STALKXR_DESKTOP_OAUTH"] = json.dumps({"installed": keys}, separators=(",", ":"))
    run("cargo", "build", "--manifest-path", TAURI / "Cargo.toml", "--release", "--locked",
        "--features", "tauri/custom-protocol", "--target", ARCHES[0], "--target", ARCHES[1], env=env)
    package(work, signer, args.output.resolve())


if __name__ == "__main__":
    main()
