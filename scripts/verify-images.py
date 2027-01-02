"""Re-render the pinned synthetic corpus separately. No BQA source is imported."""
import hashlib
from io import BytesIO
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET

from PIL import Image
import resvg_py
import zxingcpp as zx

# Captured from the published v0.11.0 before implementing the new verifier.
# A reviewed change to the expected results must update the pins explicitly.
MANIFEST = "899e725e52d5491344d4af6c4ff75cb00976f0366afbc84b8c4bad3c22a53282"
FILES = "6e153afaf6fd54a8f9d1feb2e11e56231b4c2369a3f351c75228ef5cee4ff2b6"
DPMM = 8

FORMATS = {
    "CODE128": ("Code128", "]C0"), "GS1_128": ("Code128", "]C1"),
    "CODE39": ("Code39", "]A"), "EAN13": ("EAN13", "]E0"), "ITF14": ("ITF", "]I"),
    "QR": ("QRCode", "]Q"), "DATAMATRIX": ("DataMatrix", "]d1"),
    "GS1_DATAMATRIX": ("DataMatrix", "]d2"),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def main(folder):
    manifest = (folder / "all.json").read_bytes()
    require(hashlib.sha256(manifest).hexdigest() == MANIFEST, "Unexpected reference corpus")
    rows = json.loads(manifest)
    require(len(rows) == 311, "Unexpected corpus size")
    # Pin the bytes before parsing or rendering any SVG. Only the historical
    # test exports are permitted here. Detached user files go to verify-export.
    files, digest = {}, hashlib.sha256()
    for row in rows:
        if row["approved"]:
            for ext in (".svg", ".png"):
                name = row["id"] + ext
                files[name] = (folder / name).read_bytes()
                digest.update(hashlib.sha256(files[name]).digest())
    require(digest.hexdigest() == FILES, "Changed export bytes")
    require({p.name for p in folder.iterdir()} == set(files) | {"all.json"}, "Unexpected files")
    count = checks = 0
    for idx, row in enumerate(rows):
        tag = f"{idx:04d}"
        require(tag == row["id"], "Unexpected case ID")
        png, svg = folder / (tag + ".png"), folder / (tag + ".svg")
        if not row["approved"]:
            require(not png.exists() and not svg.exists(), tag + " rejected but printable")
            continue
        xml = files[svg.name].decode("utf8")
        root = ET.fromstring(xml)
        require(root.tag == "{http://www.w3.org/2000/svg}svg", tag + " XML")
        with Image.open(BytesIO(files[png.name])) as source:
            require(source.mode == "1" and source.size == (row["w"], row["h"]), tag + " image")
            require(all(abs(d - 25.4 * DPMM) < 0.001 for d in source.info["dpi"]), tag + " pitch")
            image = source.convert("L")
        # Use the image's physical size and printer density. Do not resize to
        # force agreement. Exclude only the separate human-readable text band.
        rendered = resvg_py.svg_to_bytes(svg_string=xml, dpi=25.4 * DPMM, skip_system_fonts=True)
        view = tuple(map(int, root.attrib["viewBox"].split()))
        with Image.open(BytesIO(rendered)) as raster:
            require(view[:2] == (0, 0) and raster.size == view[2:] and
                    raster.width == image.width and raster.height >= image.height, tag + " viewport")
            bars = raster.crop((0, 0, image.width, image.height)).convert("RGBA")
            require(bars.tobytes() == image.convert("RGBA").tobytes(), tag + " SVG pixel mismatch")
        dots = bytes(1 if v == 0 else 0 for v in image.tobytes())
        require(hashlib.sha256(dots).hexdigest() == row["sha256"], tag + " bitmap hash")
        kind = row["kind"]
        fmt = zx.Code39Std if kind == "CODE39" else zx.BarcodeFormat.AllReadable
        hits = zx.read_barcodes(bars.convert("L"), formats=fmt)
        require(len(hits) == 1 and hits[0].valid, tag + " expected one barcode")
        hit = hits[0]
        name, aim = FORMATS[kind]
        require(hit.format.name == name and hit.symbology_identifier.startswith(aim), tag + " format")
        expected = row["value"]
        if kind == "CODE39" and row["opts"].get("code39Mod43", True):
            alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%"
            expected += alphabet[sum(alphabet.index(c) for c in expected) % 43]
            checks += 1
        require(hit.bytes == expected.encode("utf8"), tag + " bytes")
        count += 1
    require(count == 296 and checks == 21, "Unexpected approval/check-digit counts")
    print(json.dumps({"images": count, "validXml": count, "renderedAndMatched": count,
                      "mod43": checks, "rejected": len(rows)-count, "physical": "unmeasured"}))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
