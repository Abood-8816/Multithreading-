import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from uuid import uuid4

from datasets.generate import SEED, SIZES, generate

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("SEARCH_ENGINE_DATA", ROOT / ".data")).expanduser().resolve()
DATA.mkdir(parents=True, exist_ok=True)
DATASET_ID = r"(?:demo-(?:100|1000|10000|50000)|custom-[0-9a-f]{32})"
MAX_FILE = 2 * 1024 * 1024
MAX_BATCH = 64 * 1024 * 1024
MAX_FILES = 1000
MAX_COLLECTIONS = 20


def generated_metadata(count):
    return {"id": f"demo-{count}", "label": f"{count:,} documents", "count": count, "kind": "generated", "seed": SEED}


def custom_metadata(dataset):
    if not re.fullmatch(DATASET_ID, dataset) or not dataset.startswith("custom-"):
        raise FileNotFoundError("Dataset not found")
    directory = DATA / dataset
    metadata = directory / "metadata.json"
    if directory.is_symlink() or metadata.is_symlink():
        raise FileNotFoundError("Dataset not found")
    return json.loads(metadata.read_text(encoding="utf-8"))


def datasets():
    return [generated_metadata(count) for count in SIZES] + [
        custom_metadata(path.name) for path in sorted(DATA.glob("custom-*"))
        if re.fullmatch(DATASET_ID, path.name) and not path.is_symlink() and (path / "metadata.json").is_file()
    ]


def snapshot(dataset):
    if not re.fullmatch(DATASET_ID, dataset):
        raise FileNotFoundError("Dataset not found")
    directory = DATA / dataset
    if dataset.startswith("demo-"):
        meta = generated_metadata(int(dataset.split("-")[1]))
        if not directory.exists():
            with TemporaryDirectory(dir=DATA) as staging:
                temporary = Path(staging) / "documents"
                generate(meta["count"], temporary)
                temporary.rename(directory)
    else:
        meta = custom_metadata(dataset)
    if directory.is_symlink():
        raise FileNotFoundError("Dataset not found")
    paths = sorted(directory.glob("*.txt"), key=lambda path: path.name.encode("utf-8"))
    if len(paths) != meta["count"] or any(
        not path.is_file() or path.is_symlink() or "\n" in str(path) or "\r" in str(path) for path in paths
    ):
        raise ValueError("The dataset on disk has changed. Import it again or regenerate it.")
    return meta, paths


def validate_name(name):
    if (
        not name or len(name.encode("utf-8")) > 200 or not name.casefold().endswith(".txt")
        or name.startswith(".") or any(character in name for character in '/\\:<>"|?*')
        or any(ord(character) < 32 for character in name)
        or name.split(".")[0].upper() in {
            "CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))
        }
    ):
        raise ValueError("Select UTF-8 .txt files with simple file names.")
    # Normalize only the extension so discovery works on case-sensitive file systems.
    return name[:-4] + ".txt"


def store_upload(label, files):
    if len(datasets()) - len(SIZES) >= MAX_COLLECTIONS:
        raise ValueError(f"The local library already has {MAX_COLLECTIONS} custom datasets.")
    dataset = f"custom-{uuid4().hex}"
    seen = set()
    total = 0
    with TemporaryDirectory(dir=DATA) as staging:
        directory = Path(staging) / "documents"
        directory.mkdir()
        for upload in files:
            name = validate_name(upload.filename)
            folded = name.casefold()
            if folded in seen:
                raise ValueError(f"Duplicate document name: {name}")
            seen.add(folded)
            contents = upload.file.read(MAX_FILE + 1)
            total += len(contents)
            if len(contents) > MAX_FILE or total > MAX_BATCH:
                raise ValueError("Limit: 2 MiB per document and 64 MiB per dataset.")
            try:
                contents.decode("utf-8")
            except UnicodeDecodeError:
                raise ValueError(f"{name} is not valid UTF-8.") from None
            (directory / name).write_bytes(contents)
        meta = {"id": dataset, "label": label, "count": len(files), "kind": "custom"}
        (directory / "metadata.json").write_text(json.dumps(meta), encoding="utf-8")
        directory.rename(DATA / dataset)
    return meta
