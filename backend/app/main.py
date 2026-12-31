"""
NeuroSeg API: upload a patient's four MRI sequences, get a 3D tumour
segmentation back (Swin UNETR, BraTS 2021).

Research and education only: not a medical device.
"""
from __future__ import annotations

import hashlib
import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Body, Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from . import analysis, config
from .accounts import ROLES as PROFILE_ROLES, AccountError, accounts
from .inference import SEQUENCES, segmenter
from .scans import enqueue, scan_dir, start_worker, store

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("api")

ROLES = (*SEQUENCES, "stack")
SEQUENCE_NAMES = {"flair": "FLAIR", "t1ce": "T1 contrast (T1ce)", "t1": "T1", "t2": "T2", "stack": "4-sequence file"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    await run_in_threadpool(segmenter.load)
    start_worker()
    yield


app = FastAPI(title="NeuroSeg API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
)


_CLIENT = re.compile(r"^[A-Za-z0-9_-]{16,64}$")


def device_owner(client_id: Optional[str]) -> str:
    """Each browser sends a random X-Client-Id; without an account, scans belong to that browser."""
    if not client_id or not _CLIENT.match(client_id):
        return ""
    return hashlib.sha256(client_id.encode()).hexdigest()[:32]


def bearer(authorization: Optional[str]) -> Optional[str]:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip() or None
    return None


def current_user(authorization: Optional[str] = Header(None)) -> Optional[dict]:
    return accounts.user_for(bearer(authorization))


def require_user(user: Optional[dict] = Depends(current_user)) -> dict:
    if user is None:
        raise HTTPException(401, "Please log in again.")
    return user


def owner(user: Optional[dict] = Depends(current_user), x_client_id: Optional[str] = Header(None)) -> str:
    """Who scans belong to: the signed-in account, else (when allowed) this browser.
    Scan ids are random, so a scan's page can still be shared by link."""
    if user:
        return "user:" + user["id"]
    if config.REQUIRE_LOGIN:
        raise HTTPException(401, "Please log in to analyse and view your scans.")
    return device_owner(x_client_id)


def check_capacity() -> None:
    if not segmenter.ready:
        raise HTTPException(503, segmenter.error or "The model is not loaded.")
    if store.waiting() >= config.MAX_QUEUE:
        raise HTTPException(429, "The server is busy with other scans. Please try again in a few minutes.")


def public(meta: dict) -> dict:
    out = {k: v for k, v in meta.items() if k not in ("files", "owner")}
    out["sequences"] = sorted(meta["files"].keys())
    if meta["status"] == "queued":
        out["queue_position"] = store.queue_position(meta["id"])
    return out


def get_scan(scan_id: str) -> dict:
    try:
        scan_dir(scan_id)
    except KeyError:
        raise HTTPException(404, "Scan not found.")
    meta = store.get(scan_id)
    if meta is None:
        raise HTTPException(404, "Scan not found.")
    return meta


# ── Health ───────────────────────────────────────────────────────────────────


@app.get("/api/health")
def health():
    return {
        "status": "ok" if segmenter.ready else "model_missing",
        "model": config.MODEL_NAME,
        "model_loaded": segmenter.ready,
        "model_error": segmenter.error,
        "validation_dice": round(segmenter.best_dice, 4) if segmenter.best_dice else None,
        "device": segmenter.device.type,
        "sample_available": find_sample() is not None,
        "max_file_mb": config.MAX_FILE_MB,
    }


# ── Accounts ─────────────────────────────────────────────────────────────────


def _account_call(fn, *args):
    try:
        return fn(*args)
    except AccountError as e:
        raise HTTPException(e.status, str(e))


def _with_stats(user: dict) -> dict:
    mine = [m for m in store.list("user:" + user["id"]) if m.get("owner")]
    done = [m for m in mine if m["status"] == "done"]
    return {
        **user,
        "stats": {
            "scans": len(done),
            "tumours_found": sum(1 for m in done if (m.get("summary") or {}).get("detected")),
            "last_scan_at": max((m["created_at"] for m in mine), default=None),
        },
    }


@app.get("/api/auth/roles")
def profile_roles():
    return {"roles": list(PROFILE_ROLES)}


@app.post("/api/auth/signup")
def signup(
    name: str = Body(...),
    email: str = Body(...),
    password: str = Body(...),
    role: str = Body(""),
    organisation: str = Body(""),
    x_client_id: Optional[str] = Header(None),
):
    token, user = _account_call(accounts.signup, name, email, password, role, organisation)
    store.reassign(device_owner(x_client_id), "user:" + user["id"])
    return {"token": token, "user": _with_stats(user)}


@app.post("/api/auth/login")
def login(email: str = Body(...), password: str = Body(...), x_client_id: Optional[str] = Header(None)):
    token, user = _account_call(accounts.login, email, password)
    store.reassign(device_owner(x_client_id), "user:" + user["id"])
    return {"token": token, "user": _with_stats(user)}


@app.post("/api/auth/logout")
def logout(authorization: Optional[str] = Header(None)):
    token = bearer(authorization)
    if token:
        accounts.logout(token)
    return {"ok": True}


@app.get("/api/auth/me")
def me(user: dict = Depends(require_user)):
    return _with_stats(user)


@app.patch("/api/auth/me")
def update_me(
    name: str = Body(...),
    role: str = Body(""),
    organisation: str = Body(""),
    user: dict = Depends(require_user),
):
    return _with_stats(_account_call(accounts.update, user["id"], name, role, organisation))


@app.post("/api/auth/password")
def change_password(
    current: str = Body(...),
    new: str = Body(...),
    user: dict = Depends(require_user),
    authorization: Optional[str] = Header(None),
):
    _account_call(accounts.change_password, user["id"], current, new, bearer(authorization))
    return {"ok": True}


@app.delete("/api/auth/me")
def delete_me(password: str = Body(..., embed=True), user: dict = Depends(require_user)):
    _account_call(accounts.delete, user["id"], password)
    store.delete_owned("user:" + user["id"])
    return {"deleted": True}


# ── Uploads ──────────────────────────────────────────────────────────────────


def _nifti_ext(head: bytes) -> Optional[str]:
    if head[:2] == b"\x1f\x8b":
        return ".nii.gz"
    if len(head) >= 4 and (int.from_bytes(head[:4], "little") in (348, 540) or int.from_bytes(head[:4], "big") in (348, 540)):
        return ".nii"
    return None


async def _save_upload(upload: UploadFile, folder: Path, role: str) -> str:
    limit = config.MAX_FILE_MB * 1024 * 1024
    head = await upload.read(4)
    ext = _nifti_ext(head)
    if ext is None:
        raise HTTPException(400, f"{SEQUENCE_NAMES[role]}: “{upload.filename}” is not a NIfTI file (.nii or .nii.gz).")
    name = role + ext
    size = len(head)
    with open(folder / name, "wb") as out:
        out.write(head)
        while chunk := await upload.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                raise HTTPException(413, f"{SEQUENCE_NAMES[role]} is larger than {config.MAX_FILE_MB} MB.")
            out.write(chunk)
    return name


def _clean_label(label: str) -> str:
    label = " ".join((label or "").split())[:60]
    return label or "Untitled scan"


@app.post("/api/scans")
async def create_scan(
    label: str = Form(""),
    flair: Optional[UploadFile] = File(None),
    t1ce: Optional[UploadFile] = File(None),
    t1: Optional[UploadFile] = File(None),
    t2: Optional[UploadFile] = File(None),
    stack: Optional[UploadFile] = File(None),
    who: str = Depends(owner),
):
    """Upload FLAIR, T1ce, T1 and T2 as separate files, or one 4D file (FLAIR, T1, T1ce, T2)."""
    check_capacity()
    uploads = {"flair": flair, "t1ce": t1ce, "t1": t1, "t2": t2, "stack": stack}
    given = {role: f for role, f in uploads.items() if f is not None and f.filename}
    if "stack" in given:
        given = {"stack": given["stack"]}
    else:
        missing = [SEQUENCE_NAMES[s] for s in SEQUENCES if s not in given]
        if missing:
            raise HTTPException(400, "Please add all four sequences. Missing: " + ", ".join(missing) + ".")

    meta = store.create(_clean_label(label), "upload", {}, who)
    folder = scan_dir(meta["id"])
    try:
        files = {role: await _save_upload(f, folder, role) for role, f in given.items()}
    except HTTPException:
        store.delete(meta["id"])
        raise
    meta = store.update(meta["id"], files=files)
    enqueue(meta["id"])
    return public(meta)


def find_sample() -> Optional[tuple[dict, str]]:
    """A bundled demo case in samples/: a BraTS folder (…_flair.nii.gz etc.) or one 4D NIfTI."""
    root = config.SAMPLE_DIR
    if not root.exists():
        return None
    for flair in sorted(root.rglob("*_flair.nii*")):
        prefix = flair.name.split("_flair")[0]
        files = {}
        for s in SEQUENCES:
            match = sorted(flair.parent.glob(f"{prefix}_{s}.nii*"))
            if match:
                files[s] = str(match[0])
        if len(files) == 4:
            return files, prefix
    for path in sorted(root.rglob("*.nii.gz")):
        if "label" in str(path).lower() or "seg" in path.name.lower():
            continue
        return {"stack": str(path)}, path.name.split(".")[0]
    return None


@app.post("/api/scans/sample")
def create_sample_scan(who: str = Depends(owner)):
    check_capacity()
    sample = find_sample()
    if sample is None:
        raise HTTPException(404, "No sample case found. Run: python scripts/download_sample.py")
    files, name = sample
    meta = store.create(f"Sample case · {name}", "sample", files, who)
    enqueue(meta["id"])
    return public(meta)


# ── Results ──────────────────────────────────────────────────────────────────


@app.get("/api/scans")
def list_scans(who: str = Depends(owner)):
    return {"scans": [public(m) for m in store.list(who)]}


@app.get("/api/scans/{scan_id}")
def scan_detail(scan_id: str):
    return public(get_scan(scan_id))


@app.delete("/api/scans/{scan_id}")
def delete_scan(scan_id: str, who: str = Depends(owner)):
    meta = get_scan(scan_id)
    if meta.get("owner", "") != who:
        raise HTTPException(403, "Only the account that created this scan can delete it.")
    if meta["status"] in ("preparing", "segmenting", "finishing"):
        raise HTTPException(409, "This scan is being analysed. Delete it when it has finished.")
    store.delete(scan_id)
    return {"deleted": scan_id}


LAYERS = ("flair", "t1ce", "t1", "t2", "seg", "prob")


@app.get("/api/scans/{scan_id}/slice/{plane}/{index}.png")
def slice_png(
    scan_id: str,
    plane: str,
    index: int,
    layer: str = Query("flair"),
    labels: str = Query("1,2,4", description="Comma-separated BraTS labels to show (seg layer)"),
):
    meta = get_scan(scan_id)
    if meta["status"] != "done":
        raise HTTPException(409, "Results are not ready yet.")
    if plane not in analysis.PLANES or layer not in LAYERS:
        raise HTTPException(400, "Unknown plane or layer.")
    arrays = store.arrays(scan_id)
    shape = arrays["seg"].shape
    if not 0 <= index < analysis.plane_size(shape, plane):
        raise HTTPException(404, "Slice out of range.")

    if layer == "seg":
        show = {int(v) for v in labels.split(",") if v.strip() in ("1", "2", "4")}
        body = analysis.render_labels(analysis.take_slice(arrays["seg"], plane, index), show)
    elif layer == "prob":
        body = analysis.render_heat(analysis.take_slice(arrays["prob"], plane, index))
    else:
        channel = SEQUENCES.index(layer)
        body = analysis.render_gray(analysis.take_slice(arrays["images"][channel], plane, index))
    return Response(body, media_type="image/png", headers={"Cache-Control": "private, max-age=86400"})


@app.get("/api/scans/{scan_id}/mask.nii.gz")
def download_mask(scan_id: str):
    meta = get_scan(scan_id)
    path = scan_dir(scan_id) / "mask.nii.gz"
    if meta["status"] != "done" or not path.exists():
        raise HTTPException(409, "Results are not ready yet.")
    safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in meta["label"])[:40] or scan_id
    return FileResponse(path, media_type="application/gzip", filename=f"{safe}_segmentation.nii.gz")


# ── Frontend (single-server mode) ────────────────────────────────────────────
# After `npm run build`, the API also serves the app, so one address (and one
# port) runs everything: easier hosting, and HTTPS covers both.

_dist = config.FRONTEND_DIST
if (_dist / "index.html").exists():
    if (_dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Not found.")
        candidate = (_dist / path).resolve()
        if path and candidate.is_file() and candidate.is_relative_to(_dist.resolve()):
            headers = {"Cache-Control": "no-cache"} if candidate.name in ("sw.js", "manifest.webmanifest") else None
            return FileResponse(candidate, headers=headers)
        return FileResponse(_dist / "index.html", headers={"Cache-Control": "no-cache"})

    log.info("Serving the frontend from %s", _dist)
