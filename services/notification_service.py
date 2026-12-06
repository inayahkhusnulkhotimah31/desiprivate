import time
from services.database_service import execute_db, query_db

_UNREAD_CACHE = {}
_UNREAD_TTL_SECONDS = 5.0
_PATCH_SEEDED_KEYS = set()
_PATCH_OLD_TITLE = "Update Patch 1.1 Website DESI PRIVAT"
_PATCH_TITLE = "Update Patch 1.1 Website DESI PRIVATE"
_PATCH_MESSAGE = "Seluruh design sudah di update, update patch 1.1 website desi private. Developer UI/UX IG: @ghulamramadhan_"
_PATCH_IP_PREFIX = "patch:1.1:ip:"
_PATCH_DISMISSED_PREFIX = "patch:1.1:dismissed:"
_ARCHIVED_REF_PREFIX = "archived|"

def _current_client_ip():
    try:
        from flask import request
        xff = request.headers.get("X-Forwarded-For") or ""
        ip = xff.split(",")[0].strip() if xff else (request.remote_addr or "")
        return (ip or "local")[:45]
    except Exception:
        return "local"

def _patch_tags(client_ip):
    ip = client_ip or _current_client_ip()
    active = f"{_PATCH_IP_PREFIX}{ip}"
    archived = f"{_ARCHIVED_REF_PREFIX}{active}"
    dismissed = f"{_PATCH_DISMISSED_PREFIX}{ip}"
    return active, archived, dismissed

def ensure_release_notification(user_id, client_ip=None):
    if not user_id:
        return
    ip = client_ip or _current_client_ip()
    cache_key = (user_id, ip)
    if cache_key in _PATCH_SEEDED_KEYS:
        return
    active_tag, archived_tag, dismissed_tag = _patch_tags(ip)
    try:
        existing = query_db(
            "SELECT id, title, message, reference_url FROM notifications WHERE user_id = ? AND reference_url IN (?, ?, ?) LIMIT 1",
            (user_id, active_tag, archived_tag, dismissed_tag),
            one=True
        )
        if not existing:
            execute_db(
                "INSERT INTO notifications (user_id, title, message, type, is_read, reference_url) VALUES (?, ?, ?, ?, 0, ?)",
                (user_id, _PATCH_TITLE, _PATCH_MESSAGE, "info", active_tag)
            )
            invalidate_unread_cache(user_id)
        elif existing["reference_url"] in (active_tag, archived_tag) and (existing["title"] != _PATCH_TITLE or existing["message"] != _PATCH_MESSAGE):
            execute_db(
                "UPDATE notifications SET title = ?, message = ? WHERE id = ?",
                (_PATCH_TITLE, _PATCH_MESSAGE, existing["id"])
            )
            invalidate_unread_cache(user_id)
        _PATCH_SEEDED_KEYS.add(cache_key)
    except Exception:
        pass

def invalidate_unread_cache(user_id=None):
    if user_id is None:
        _UNREAD_CACHE.clear()
    else:
        for k in list(_UNREAD_CACHE.keys()):
            if k[0] == user_id:
                _UNREAD_CACHE.pop(k, None)

def create_notification(user_id, title, message, notif_type="info", reference_url=None):
    query = """
        INSERT INTO notifications (user_id, title, message, type, is_read, reference_url)
        VALUES (?, ?, ?, ?, 0, ?)
    """
    invalidate_unread_cache(user_id)
    return execute_db(query, (user_id, title, message, notif_type, reference_url))

def notify_admins(title, message, notif_type="info", reference_url=None):
    admins = query_db("SELECT id FROM users WHERE role = 'admin' AND is_active = 1")
    for adm in admins:
        create_notification(adm["id"], title, message, notif_type, reference_url)

def broadcast_notification(title, message, target_role="all", notif_type="info", reference_url=None):
    allowed = ("admin", "owner", "mentor", "parent")
    if target_role in allowed:
        users = query_db("SELECT id FROM users WHERE role = ? AND is_active = 1", (target_role,))
    else:
        users = query_db("SELECT id FROM users WHERE role IN ('admin', 'owner', 'mentor', 'parent') AND is_active = 1")
    count = 0
    for u in users:
        create_notification(u["id"], title, message, notif_type, reference_url)
        count += 1
    invalidate_unread_cache()
    return count

def get_user_notifications(user_id, limit=30, unread_only=False, client_ip=None, archived=False):
    ip = client_ip or _current_client_ip()
    ensure_release_notification(user_id, ip)
    active_tag, archived_tag, _ = _patch_tags(ip)
    if archived:
        query = """
            SELECT id, user_id, title, message, type, is_read, reference_url, created_at
            FROM notifications
            WHERE user_id = ?
              AND (reference_url = ? OR (reference_url LIKE 'archived|%' AND reference_url NOT LIKE 'archived|patch:%' AND title NOT IN (?, ?)))
            ORDER BY id DESC
            LIMIT ?
        """
        return query_db(query, (user_id, archived_tag, _PATCH_TITLE, _PATCH_OLD_TITLE, limit))

    visibility_clause = "(reference_url = ? OR ((reference_url IS NULL OR (reference_url NOT LIKE 'patch:%' AND reference_url NOT LIKE 'archived|%')) AND title NOT IN (?, ?)))"
    if unread_only:
        query = f"""
            SELECT id, user_id, title, message, type, is_read, reference_url, created_at
            FROM notifications
            WHERE user_id = ? AND is_read = 0 AND {visibility_clause}
            ORDER BY id DESC
            LIMIT ?
        """
    else:
        query = f"""
            SELECT id, user_id, title, message, type, is_read, reference_url, created_at
            FROM notifications
            WHERE user_id = ? AND {visibility_clause}
            ORDER BY id DESC
            LIMIT ?
        """
    return query_db(query, (user_id, active_tag, _PATCH_TITLE, _PATCH_OLD_TITLE, limit))

def get_unread_count(user_id, client_ip=None):
    ip = client_ip or _current_client_ip()
    ensure_release_notification(user_id, ip)
    active_tag, _, _ = _patch_tags(ip)
    cache_key = (user_id, ip)
    now = time.monotonic()
    cached = _UNREAD_CACHE.get(cache_key)
    if cached is not None and (now - cached[1]) < _UNREAD_TTL_SECONDS:
        return cached[0]
    row = query_db(
        """
        SELECT COUNT(*) as unread_count
        FROM notifications
        WHERE user_id = ? AND is_read = 0
          AND (reference_url = ? OR ((reference_url IS NULL OR (reference_url NOT LIKE 'patch:%' AND reference_url NOT LIKE 'archived|%')) AND title NOT IN (?, ?)))
        """,
        (user_id, active_tag, _PATCH_TITLE, _PATCH_OLD_TITLE),
        one=True
    )
    count = row["unread_count"] if row else 0
    _UNREAD_CACHE[cache_key] = (count, now)
    return count

def mark_as_read(notification_id, user_id=None):
    invalidate_unread_cache(user_id)
    if user_id:
        query = "UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?"
        return execute_db(query, (notification_id, user_id))
    query = "UPDATE notifications SET is_read = 1 WHERE id = ?"
    return execute_db(query, (notification_id,))

def mark_all_as_read(user_id, client_ip=None):
    ip = client_ip or _current_client_ip()
    active_tag, _, _ = _patch_tags(ip)
    invalidate_unread_cache(user_id)
    query = """
        UPDATE notifications
        SET is_read = 1
        WHERE user_id = ? AND is_read = 0
          AND (reference_url = ? OR ((reference_url IS NULL OR (reference_url NOT LIKE 'patch:%' AND reference_url NOT LIKE 'archived|%')) AND title NOT IN (?, ?)))
    """
    return execute_db(query, (user_id, active_tag, _PATCH_TITLE, _PATCH_OLD_TITLE))

def archive_notification(notification_id, user_id):
    if not user_id:
        return None
    invalidate_unread_cache(user_id)
    row = query_db(
        "SELECT id, reference_url FROM notifications WHERE id = ? AND user_id = ?",
        (notification_id, user_id),
        one=True
    )
    if not row:
        return None
    cur_ref = row["reference_url"] or ""
    new_ref = cur_ref if cur_ref.startswith(_ARCHIVED_REF_PREFIX) else f"{_ARCHIVED_REF_PREFIX}{cur_ref}"
    return execute_db(
        "UPDATE notifications SET reference_url = ?, is_read = 1 WHERE id = ? AND user_id = ?",
        (new_ref, notification_id, user_id)
    )

def unarchive_notification(notification_id, user_id):
    if not user_id:
        return None
    invalidate_unread_cache(user_id)
    row = query_db(
        "SELECT id, reference_url FROM notifications WHERE id = ? AND user_id = ?",
        (notification_id, user_id),
        one=True
    )
    if not row:
        return None
    cur_ref = row["reference_url"] or ""
    if cur_ref.startswith(_ARCHIVED_REF_PREFIX):
        restored = cur_ref[len(_ARCHIVED_REF_PREFIX):]
        new_ref = restored if restored else None
    else:
        new_ref = cur_ref or None
    return execute_db(
        "UPDATE notifications SET reference_url = ? WHERE id = ? AND user_id = ?",
        (new_ref, notification_id, user_id)
    )

def delete_notification(notification_id, user_id):
    if not user_id:
        return None
    invalidate_unread_cache(user_id)
    row = query_db(
        "SELECT id, reference_url FROM notifications WHERE id = ? AND user_id = ?",
        (notification_id, user_id),
        one=True
    )
    if not row:
        return None
    ref = row["reference_url"] or ""
    clean_ref = ref[len(_ARCHIVED_REF_PREFIX):] if ref.startswith(_ARCHIVED_REF_PREFIX) else ref
    if clean_ref.startswith(_PATCH_IP_PREFIX):
        dismissed_tag = _PATCH_DISMISSED_PREFIX + clean_ref[len(_PATCH_IP_PREFIX):]
        return execute_db(
            "UPDATE notifications SET reference_url = ?, is_read = 1 WHERE id = ? AND user_id = ?",
            (dismissed_tag, notification_id, user_id)
        )
    return execute_db("DELETE FROM notifications WHERE id = ? AND user_id = ?", (notification_id, user_id))
