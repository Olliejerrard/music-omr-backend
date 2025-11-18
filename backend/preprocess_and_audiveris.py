#!/usr/bin/env python3
import sys
import os
import subprocess
import uuid
from PIL import Image, ImageOps

"""
Usage:
    preprocess_and_audiveris.py <input_image> <output_dir>

Behaviour:
    - Loads the input image
    - Converts to grayscale
    - Upscales 2x (to simulate higher DPI)
    - Saves to a temp PNG
    - Runs Audiveris on the upscaled image
    - Prints the path to the generated MusicXML file (if any), or empty string
"""

def run_audiveris(image_path, output_dir):
    # Audiveris CLI command (assumes /usr/local/bin/audiveris in PATH)
    cmd = [
        "audiveris",
        "-batch",
        "-export",
        "-output",
        output_dir,
        image_path,
    ]

    print(f"[preprocess] Running Audiveris: {' '.join(cmd)}", file=sys.stderr)
    result = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    print("[preprocess] Audiveris stdout:", result.stdout, file=sys.stderr)
    print("[preprocess] Audiveris stderr:", result.stderr, file=sys.stderr)

    if result.returncode != 0:
        return ""

    # Look for any MusicXML-like file
    if not os.path.isdir(output_dir):
        return ""

    for name in os.listdir(output_dir):
        lower = name.lower()
        if lower.endswith(".xml") or lower.endswith(".mxl") or lower.endswith(".musicxml"):
            return os.path.join(output_dir, name)

    return ""


def preprocess_image(in_path, temp_dir):
    os.makedirs(temp_dir, exist_ok=True)

    # Load with Pillow
    img = Image.open(in_path)
    # Convert to grayscale
    img = ImageOps.grayscale(img)

    # Upscale 2x (you can try 3x if needed)
    w, h = img.size
    upscale_factor = 2
    img = img.resize((w * upscale_factor, h * upscale_factor), Image.BICUBIC)

    # Optional: slight contrast enhance / autocontrast
    img = ImageOps.autocontrast(img)

    out_path = os.path.join(temp_dir, "preprocessed.png")
    img.save(out_path, format="PNG")
    return out_path


def main():
    if len(sys.argv) < 3:
        print("Usage: preprocess_and_audiveris.py <input_image> <output_dir>", file=sys.stderr)
        sys.exit(1)

    input_image = sys.argv[1]
    output_dir = sys.argv[2]

    # Temp working directory for preprocessed image
    job_id = str(uuid.uuid4())
    temp_dir = os.path.join("/tmp", "preprocess", job_id)

    try:
        preprocessed_path = preprocess_image(input_image, temp_dir)
        xml_path = run_audiveris(preprocessed_path, output_dir)
        # Print xml_path (or empty string) to stdout for Node to read
        print(xml_path)
    except Exception as e:
        print(f"[preprocess] ERROR: {e}", file=sys.stderr)
        print("")  # empty path
    finally:
        # Best-effort cleanup
        try:
            if os.path.isdir(temp_dir):
                for root, dirs, files in os.walk(temp_dir, topdown=False):
                    for f in files:
                        try:
                            os.remove(os.path.join(root, f))
                        except Exception:
                            pass
                    for d in dirs:
                        try:
                            os.rmdir(os.path.join(root, d))
                        except Exception:
                            pass
                try:
                    os.rmdir(temp_dir)
                except Exception:
                    pass
        except Exception:
            pass


if __name__ == "__main__":
    main()

