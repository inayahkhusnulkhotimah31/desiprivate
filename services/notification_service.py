import time
from services.database_service import execute_db, query_db

_UNREAD_CACHE = {}
_UNREAD_TTL_SECONDS = 5.0
_PATCH_SEEDED_USERS = set()
_PATCH_OLD_TITLE = "Update Patch 1.1 Website DESI PRIVAT"
_PATCH_TITLE = "Update Patch 1.1 Website DESI PRIVATE"
_PATCH_MESSAGE = "Seluruh design sudah di update, update patch 1.1 website desi private. Developer UI/UX IG: @ghulamramadhan_"
_PATCH_REF_TAG = "patch:1.1:r1"

def ensure_release_notification(user_id):
    if not user_id or user_id in _PATCH_SEEDED_USERS:
        return
    try:
        existing = query_db(
            "SELECT id, title, message, reference_url FROM notifications WHERE user_id = ? AND title IN (?, ?) LIMIT 1",
            (user_id, _PATCH_TITLE, _PATCH_OLD_TITLE),
            one=True
        )
        if not existing:
            execute_db(
                "INSERT INTO notifications (user_id, title, message, type, is_read, reference_url) VALUES (?, ?, ?, ?, 0, ?)",
                (user_id, _PATCH_TITLE, _PATCH_MESSAGE, "info", _PATCH_REF_TAG)
            )
            invalidate_unread_cache(user_id)
        elif existing["reference_url"] != _PATCH_REF_TAG or existing["title"] != _PATCH_TITLE or existing["message"] != _PATCH_MESSAGE:
            execute_db(
                "UPDATE notifications SET title = ?, message = ?, is_read = 0, reference_url = ? WHERE id = ?",
                (_PATCH_TITLE, _PATCH_MESSAGE, _PATCH_REF_TAG, existing["id"])
            )
            invalidate_unread_cache(user_id)
        _PATCH_SEEDED_USERS.add(user_id)
    except Exception:
        pass

def invalidate_unread_cache(user_id=None):
    if user_id is None:
        _UNREAD_CACHE.clear()
    else:
        _UNREAD_CACHE.pop(user_id, None)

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

def get_user_notifications(user_id, limit=30, unread_only=False):
    ensure_release_notification(user_id)
    if unread_only:
        query = """
            SELECT id, user_id, title, message, type, is_read, reference_url, created_at
            FROM notifications
            WHERE user_id = ? AND is_read = 0
            ORDER BY id DESC
            LIMIT ?
        """
    else:
        query = """
            SELECT id, user_id, title, message, type, is_read, reference_url, created_at
            FROM notifications
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT ?
        """
    return query_db(query, (user_id, limit))

def get_unread_count(user_id):
    ensure_release_notification(user_id)
    now = time.monotonic()
    cached = _UNREAD_CACHE.get(user_id)
    if cached is not None and (now - cached[1]) < _UNREAD_TTL_SECONDS:
        return cached[0]
    row = query_db(
        "SELECT COUNT(*) as unread_count FROM notifications WHERE user_id = ? AND is_read = 0",
        (user_id,),
        one=True
    )
    count = row["unread_count"] if row else 0
    _UNREAD_CACHE[user_id] = (count, now)
    return count

def mark_as_read(notification_id, user_id=None):
    invalidate_unread_cache(user_id)
    if user_id:
        query = "UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?"
        return execute_db(query, (notification_id, user_id))
    query = "UPDATE notifications SET is_read = 1 WHERE id = ?"
    return execute_db(query, (notification_id,))

def mark_all_as_read(user_id):
    invalidate_unread_cache(user_id)
    query = "UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0"
    return execute_db(query, (user_id,))

def delete_notification(notification_id, user_id):
    if not user_id:
        return None
    _PATCH_SEEDED_USERS.add(user_id)
    invalidate_unread_cache(user_id)
    return execute_db("DELETE FROM notifications WHERE id = ? AND user_id = ?", (notification_id, user_id))
