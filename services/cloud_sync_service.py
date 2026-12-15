import os
import sqlite3
import sys
import time
from pathlib import Path
import requests
from flask import g, has_app_context
from config import Config

SUPABASE_URL = Config.SUPABASE_URL
SUPABASE_KEY = Config.SUPABASE_SECRET_KEY
BUCKET_NAME = "database_sync"
FILE_NAME = "desi_privat.db"

_last_synced_etag = None
_last_check_time = 0
_db_dirty = False
_SYNC_INTERVAL_SECONDS = 5.0
_http_session = requests.Session()


def _norm_etag(val):
    if not val:
        return None
    s = str(val).strip()
    if s.startswith("W/"):
        s = s[2:].strip()
    return s.strip('"') or None


def is_db_dirty():
    return _db_dirty

def _enabled():
    return not getattr(Config, "TESTING", False) and bool(SUPABASE_URL and SUPABASE_KEY)

def _storage_url(subpath, info=False):
    prefix = "storage/v1/object/info" if info else "storage/v1/object"
    return f"{SUPABASE_URL.rstrip('/')}/{prefix}/{BUCKET_NAME}/{subpath}"

def get_headers():
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
    }

def mark_db_dirty():
    global _db_dirty
    _db_dirty = True

def _cleanup_wal_files(target_path):
    for suffix in ("-wal", "-shm"):
        sidecar = Path(f"{target_path}{suffix}")
        if sidecar.exists():
            try:
                sidecar.unlink()
            except OSError:
                pass

def _checkpoint_sqlite_wal(target_path):
    try:
        if has_app_context():
            active_db = g.get("db")
            if active_db is not None and not g.get("is_pg"):
                active_db.commit()
                active_db.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                return
    except Exception as e:
        print(f"[CLOUD SYNC] Checkpoint warning: {e}", file=sys.stderr)

    try:
        conn = sqlite3.connect(str(target_path), timeout=5)
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
        conn.close()
    except Exception as e:
        print(f"[CLOUD SYNC] File checkpoint warning: {e}", file=sys.stderr)

def sync_from_cloud(force=False):
    global _last_synced_etag, _last_check_time
    if not _enabled() or (_db_dirty and not force):
        return False

    target_path = Path(Config.DATABASE_PATH)
    now = time.time()
    if not force and target_path.exists() and (now - _last_check_time) < _SYNC_INTERVAL_SECONDS:
        return False
    _last_check_time = now

    no_cache_headers = {
        **get_headers(),
        "Cache-Control": "no-cache, no-store, max-age=0",
        "Pragma": "no-cache",
    }

    try:
        r = _http_session.get(
            _storage_url(FILE_NAME, info=True),
            params={"t": f"{now:.3f}"},
            headers=no_cache_headers,
            timeout=3,
        )
        if r.status_code == 200:
            remote_etag = _norm_etag(r.json().get("etag"))
            if remote_etag and (remote_etag != _last_synced_etag or not target_path.exists()):
                res = _http_session.get(
                    _storage_url(FILE_NAME),
                    params={"v": remote_etag},
                    headers=no_cache_headers,
                    timeout=8,
                )
                if res.status_code == 200 and len(res.content) > 1000:
                    resp_etag = _norm_etag(res.headers.get("ETag") or res.headers.get("etag"))
                    os.makedirs(target_path.parent, exist_ok=True)
                    tmp_path = target_path.with_suffix(".db.tmp")
                    tmp_path.write_bytes(res.content)
                    try:
                        os.chmod(tmp_path, 0o666)
                    except OSError:
                        pass
                    _cleanup_wal_files(target_path)
                    os.replace(tmp_path, target_path)
                    _last_synced_etag = resp_etag or remote_etag
                    return True
        return False
    except Exception as e:
        print(f"[CLOUD SYNC] Pull note: {e}", file=sys.stderr)
        return False

def sync_to_cloud():
    global _db_dirty, _last_synced_etag, _last_check_time
    if not _enabled() or not _db_dirty:
        return False

    target_path = Path(Config.DATABASE_PATH)
    if not target_path.exists():
        return False

    try:
        _checkpoint_sqlite_wal(target_path)
        headers = {**get_headers(), "Content-Type": "application/x-sqlite3", "x-upsert": "true"}
        res = _http_session.post(_storage_url(FILE_NAME), headers=headers, data=target_path.read_bytes(), timeout=8)
        if res.status_code in (200, 201):
            _db_dirty = False
            _last_check_time = time.time()
            etag = _norm_etag(res.headers.get("ETag") or res.headers.get("etag"))
            if etag:
                _last_synced_etag = etag
            return True
        return False
    except Exception as e:
        print(f"[CLOUD SYNC] Push note: {e}", file=sys.stderr)
        return False

def upload_session_photo(file_bytes, filename, content_type="image/jpeg"):
    if not _enabled():
        return False
    try:
        headers = {**get_headers(), "Content-Type": content_type or "application/octet-stream", "x-upsert": "true"}
        res = _http_session.post(_storage_url(f"session_photos/{filename}"), headers=headers, data=file_bytes, timeout=8)
        return res.status_code in (200, 201)
    except Exception as e:
        print(f"[CLOUD SYNC] Photo upload failed: {e}", file=sys.stderr)
        return False

def download_session_photo(filename):
    if not _enabled():
        return None, None
    try:
        res = _http_session.get(_storage_url(f"session_photos/{filename}"), headers=get_headers(), timeout=8)
        if res.status_code == 200:
            return res.content, res.headers.get("Content-Type", "image/jpeg")
        return None, None
    except Exception as e:
        print(f"[CLOUD SYNC] Photo download failed: {e}", file=sys.stderr)
        return None, None
