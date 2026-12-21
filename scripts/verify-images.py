"""Optional independent PNG and XML check. Run on a freshly generated local corpus."""
import hashlib
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET

from PIL import Image
import zxingcpp as zx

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
    rows = json.loads((folder / "all.json").read_text(encoding="utf8"))
    require(len(rows) == 311, "Unexpected corpus size")
    count = checks = 0
    for idx, row in enumerate(rows):
        tag = f"{idx:04d}"
        require(tag == row["id"], "Unexpected case ID")
        png, svg = folder / (tag + ".png"), folder / (tag + ".svg")
        if not row["approved"]:
            require(not png.exists() and not svg.exists(), tag + " rejected but printable")
            continue
        require(ET.parse(svg).getroot().tag == "{http://www.w3.org/2000/svg}svg", tag + " XML")
        with Image.open(png) as source:
            require(source.mode == "1" and source.size == (row["w"], row["h"]), tag + " image")
            image = source.convert("L")
        dots = bytes(1 if v == 0 else 0 for v in image.tobytes())
        require(hashlib.sha256(dots).hexdigest() == row["sha256"], tag + " bitmap hash")
        kind = row["kind"]
        fmt = zx.Code39Std if kind == "CODE39" else zx.BarcodeFormat.AllReadable
        hits = zx.read_barcodes(image, formats=fmt)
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
    print(json.dumps({"images": count, "validXml": count, "mod43": checks, "rejected": len(rows)-count}))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
