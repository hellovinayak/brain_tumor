"""Scan storage and the background worker that runs the model."""
from __future__ import annotations

import json
import logging
import queue
import shutil
import threading
import time
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Optional

import numpy as np

from . import analysis, config
from .inference import ScanError, load_sequences, normalise, segmenter, to_label_map

log = logging.getLogger("scans")

SCANS_DIR = config.DATA_DIR / "scans"
SCANS_DIR.mkdir(parents=True, exist_ok=True)

ACTIVE = {"queued", "preparing", "segmenting", "finishing"}


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def scan_dir(scan_id: str) -> Path:
    if not scan_id.isalnum() or len(scan_id) > 32:
        raise KeyError(scan_id)
    return SCANS_DIR / scan_id


class Store:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._meta: dict[str, dict] = {}
        self._cache: OrderedDict[str, dict] = OrderedDict()
        for meta_file in SCANS_DIR.glob("*/meta.json"):
            try:
                meta = json.loads(meta_file.read_text())
            except (OSError, json.JSONDecodeError):
                continue
            if meta.get("status") in ACTIVE:
                meta.update(status="failed", error="The server stopped while this scan was being analysed. Please upload it again.")
                meta_file.write_text(json.dumps(meta))
            self._meta[meta["id"]] = meta

    # Metadata
    def create(self, label: str, source: str, files: dict[str, str], owner: str = "") -> dict:
        scan_id = new_id()
        meta = {
            "id": scan_id,
            "label": label,
            "owner": owner,
            "source": source,
            "files": files,
            "status": "queued",
            "progress": 0.0,
            "created_at": time.time(),
            "finished_at": None,
            "error": None,
            "summary": None,
            "model": config.MODEL_NAME,
        }
        scan_dir(scan_id).mkdir(parents=True, exist_ok=True)
        self.save(meta)
        return meta

    def save(self, meta: dict) -> None:
        with self._lock:
            self._meta[meta["id"]] = meta
            path = scan_dir(meta["id"]) / "meta.json"
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(meta))
            tmp.replace(path)

    def update(self, scan_id: str, **fields) -> dict:
        with self._lock:
            meta = dict(self._meta[scan_id])
        meta.update(fields)
        self.save(meta)
        return meta

    def get(self, scan_id: str) -> Optional[dict]:
        return self._meta.get(scan_id)

    def list(self, owner: str) -> list[dict]:
        # Scans from before owners existed have no "owner" key and are listed to everyone
        mine = (m for m in self._meta.values() if m.get("owner", owner) == owner)
        return sorted(mine, key=lambda m: m["created_at"], reverse=True)

    def reassign(self, old_owner: str, new_owner: str) -> int:
        """Move a device's scans to an account when the user signs in on it."""
        if not old_owner:
            return 0
        moved = [m for m in list(self._meta.values()) if m.get("owner") == old_owner]
        for m in moved:
            self.update(m["id"], owner=new_owner)
        return len(moved)

    def delete_owned(self, owner: str) -> None:
        for m in [m for m in list(self._meta.values()) if m.get("owner") == owner]:
            self.delete(m["id"])

    def waiting(self) -> int:
        return sum(1 for m in self._meta.values() if m["status"] == "queued")

    def delete(self, scan_id: str) -> bool:
        with self._lock:
            meta = self._meta.pop(scan_id, None)
            self._cache.pop(scan_id, None)
        if meta is None:
            return False
        shutil.rmtree(scan_dir(scan_id), ignore_errors=True)
        return True

    def queue_position(self, scan_id: str) -> int:
        waiting = sorted((m for m in self._meta.values() if m["status"] == "queued"), key=lambda m: m["created_at"])
        for i, m in enumerate(waiting):
            if m["id"] == scan_id:
                return i + 1
        return 0

    # Result arrays (kept in memory for the few most recent scans)
    def arrays(self, scan_id: str) -> dict:
        with self._lock:
            if scan_id in self._cache:
                self._cache.move_to_end(scan_id)
                return self._cache[scan_id]
        with np.load(scan_dir(scan_id) / "display.npz") as data:
            arrays = {k: data[k] for k in data.files}
        with self._lock:
            self._cache[scan_id] = arrays
            while len(self._cache) > 4:
                self._cache.popitem(last=False)
        return arrays


store = Store()
_jobs: "queue.Queue[str]" = queue.Queue()


def enqueue(scan_id: str) -> None:
    _jobs.put(scan_id)


def _run(scan_id: str) -> None:
    meta = store.get(scan_id)
    if meta is None:
        return
    folder = scan_dir(scan_id)
    started = time.time()
    try:
        store.update(scan_id, status="preparing", progress=0.02)
        scan = load_sequences({role: str(folder / name) for role, name in meta["files"].items()}
                              if meta["source"] == "upload" else meta["files"])
        volume = normalise(scan.volume)

        store.update(scan_id, status="segmenting", progress=0.05)
        last = [0.0]

        def progress(fraction: float) -> None:
            value = round(0.05 + 0.85 * fraction, 3)
            if value - last[0] >= 0.02 or fraction >= 1:
                last[0] = value
                store.update(scan_id, progress=value)

        probs = segmenter.predict(volume, progress)
        seg = to_label_map(probs)

        store.update(scan_id, status="finishing", progress=0.93)
        analysis.save_label_nifti(seg, scan.affine, scan.header, folder / "mask.nii.gz")

        images = analysis.to_ras(analysis.window_uint8(scan.volume), scan.affine)
        seg_ras = analysis.to_ras(seg, scan.affine)
        prob_ras = analysis.to_ras((probs[1] * 255).astype(np.uint8), scan.affine)  # whole-tumour confidence
        brain = analysis.to_ras((scan.volume != 0).any(axis=0), scan.affine)
        np.savez_compressed(folder / "display.npz", images=images, seg=seg_ras, prob=prob_ras)

        summary = analysis.summarise(seg_ras, brain, scan.zooms)
        summary["seconds"] = round(time.time() - started, 1)
        summary["device"] = segmenter.device.type
        store.update(scan_id, status="done", progress=1.0, summary=summary, finished_at=time.time())
        log.info("Scan %s done in %.1fs", scan_id, summary["seconds"])
    except ScanError as err:
        store.update(scan_id, status="failed", error=str(err), finished_at=time.time())
    except Exception as err:  # noqa: BLE001 - report any failure to the user
        log.exception("Scan %s failed", scan_id)
        store.update(scan_id, status="failed", error=f"Analysis failed: {err}", finished_at=time.time())
    finally:
        if meta["source"] == "upload":
            for name in meta["files"].values():
                (folder / name).unlink(missing_ok=True)


def _worker() -> None:
    while True:
        scan_id = _jobs.get()
        try:
            _run(scan_id)
        finally:
            _jobs.task_done()


def start_worker() -> None:
    threading.Thread(target=_worker, name="segmenter", daemon=True).start()
