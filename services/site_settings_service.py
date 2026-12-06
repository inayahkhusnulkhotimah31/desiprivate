import json
import re
import time
import uuid
from urllib.parse import quote
from config import Config
from services.audit_service import log_audit
from services.database_service import query_db

_CACHE = {}
_CACHE_TTL = 5.0

_DEFAULT_SETTINGS = {
    "brand_name": "DESI PRIVATE",
    "whatsapp_number": "6285242009811",
    "instagram_handle": "@desi_private",
    "operational_hours": "Senin s.d. Sabtu, 08:00 - 17:00 WITA",
    "location_text": "Makassar, Sulawesi Selatan",
    "default_bill_amount": 800000,
    "app_version": "v1.1",
    "wa_tpl_landing": "Halo Admin DESI PRIVATE, saya ingin konsultasi dan menanyakan informasi program bimbingan privat.",
    "wa_tpl_forgot_password": "Halo Admin DESI PRIVATE, saya lupa kata sandi akun saya. Mohon bantuan untuk reset ulang kata sandi.",
    "wa_tpl_billing": "Halo Admin DESI PRIVATE, saya ingin konfirmasi pembayaran tagihan bimbingan privat.",
    "wa_tpl_mentor": "Halo Kak, saya dari DESI PRIVATE ingin berkoordinasi terkait jadwal mengajar.",
}
DEFAULT_SITE_SETTINGS = _DEFAULT_SETTINGS

def build_wa_direct_url(phone, text=""):
    wa_num = _normalize_wa_number(phone)
    base = f"https://wa.me/{wa_num}"
    msg = str(text or "").strip()
    return f"{base}?text={quote(msg)}" if msg else base

def _normalize_wa_number(raw):
    digits = re.sub(r"\D+", "", str(raw or ""))
    if not digits:
        return _DEFAULT_SETTINGS["whatsapp_number"]
    if digits.startswith("0"):
        digits = "62" + digits[1:]
    elif not digits.startswith("62"):
        digits = "62" + digits
    return digits[:16]

def _format_wa_display(wa_num):
    digits = re.sub(r"\D+", "", str(wa_num or ""))
    local = ("0" + digits[2:]) if digits.startswith("62") else digits
    if len(local) >= 11:
        return f"{local[:4]}-{local[4:8]}-{local[8:]}"
    return local or "0852-4200-9811"

def _normalize_ig_handle(raw):
    val = str(raw or "").strip()
    if not val:
        return _DEFAULT_SETTINGS["instagram_handle"]
    val = re.sub(r"^https?://(www\.)?instagram\.com/", "", val, flags=re.I).strip("/")
    if not val.startswith("@"):
        val = "@" + val
    return val[:60]

def invalidate_site_cache(key=None):
    if key is None:
        _CACHE.clear()
    else:
        _CACHE.pop(key, None)

def _get_cached_audit_json(cache_key, action_types):
    now = time.monotonic()
    hit = _CACHE.get(cache_key)
    if hit is not None and (now - hit[1]) < _CACHE_TTL:
        return hit[0]
    placeholders = ",".join("?" for _ in action_types)
    data = None
    try:
        row = query_db(
            f"SELECT action_type, details FROM audit_logs WHERE action_type IN ({placeholders}) ORDER BY id DESC LIMIT 1",
            tuple(action_types),
            one=True
        )
        if row and row["details"]:
            data = (row["action_type"], json.loads(row["details"]))
    except Exception:
        data = None
    _CACHE[cache_key] = (data, now)
    return data

def get_site_settings():
    info = dict(_DEFAULT_SETTINGS)
    entry = _get_cached_audit_json("site_settings", ("UPDATE_SITE_SETTINGS",))
    if entry and isinstance(entry[1], dict):
        parsed = entry[1]
        for k in (
            "brand_name", "whatsapp_number", "instagram_handle",
            "operational_hours", "location_text", "app_version",
            "wa_tpl_landing", "wa_tpl_forgot_password", "wa_tpl_billing", "wa_tpl_mentor",
        ):
            v = str(parsed.get(k) or "").strip()
            if v:
                info[k] = v
        try:
            amt = int(parsed.get("default_bill_amount"))
            if amt > 0:
                info["default_bill_amount"] = amt
        except Exception:
            pass

    wa_num = _normalize_wa_number(info["whatsapp_number"])
    ig_handle = _normalize_ig_handle(info["instagram_handle"])
    info["whatsapp_number"] = wa_num
    info["whatsapp_display"] = _format_wa_display(wa_num)
    info["whatsapp_url"] = f"https://wa.me/{wa_num}"
    info["whatsapp_landing_url"] = build_wa_direct_url(wa_num, info["wa_tpl_landing"])
    info["whatsapp_forgot_url"] = build_wa_direct_url(wa_num, info["wa_tpl_forgot_password"])
    info["whatsapp_billing_url"] = build_wa_direct_url(wa_num, info["wa_tpl_billing"])
    info["instagram_handle"] = ig_handle
    info["instagram_url"] = f"https://instagram.com/{ig_handle.lstrip('@')}"
    return info

def save_site_settings(payload, user_id, username, ip_address="127.0.0.1"):
    current = get_site_settings()
    brand_name = str(payload.get("brand_name") or current["brand_name"]).strip()[:80] or _DEFAULT_SETTINGS["brand_name"]
    wa_num = _normalize_wa_number(payload.get("whatsapp_number") or current["whatsapp_number"])
    ig_handle = _normalize_ig_handle(payload.get("instagram_handle") or current["instagram_handle"])
    hours = str(payload.get("operational_hours") or current["operational_hours"]).strip()[:120] or _DEFAULT_SETTINGS["operational_hours"]
    location = str(payload.get("location_text") or current["location_text"]).strip()[:120] or _DEFAULT_SETTINGS["location_text"]
    app_version = str(payload.get("app_version") or current["app_version"]).strip()[:20] or _DEFAULT_SETTINGS["app_version"]
    wa_tpl_landing = str(payload.get("wa_tpl_landing") or current["wa_tpl_landing"]).strip()[:400] or _DEFAULT_SETTINGS["wa_tpl_landing"]
    wa_tpl_forgot_password = str(payload.get("wa_tpl_forgot_password") or current["wa_tpl_forgot_password"]).strip()[:400] or _DEFAULT_SETTINGS["wa_tpl_forgot_password"]
    wa_tpl_billing = str(payload.get("wa_tpl_billing") or current["wa_tpl_billing"]).strip()[:400] or _DEFAULT_SETTINGS["wa_tpl_billing"]
    wa_tpl_mentor = str(payload.get("wa_tpl_mentor") or current["wa_tpl_mentor"]).strip()[:400] or _DEFAULT_SETTINGS["wa_tpl_mentor"]
    try:
        default_bill_amount = int(re.sub(r"\D+", "", str(payload.get("default_bill_amount") or current["default_bill_amount"])))
        if default_bill_amount <= 0:
            default_bill_amount = _DEFAULT_SETTINGS["default_bill_amount"]
    except Exception:
        default_bill_amount = _DEFAULT_SETTINGS["default_bill_amount"]

    clean = {
        "brand_name": brand_name,
        "whatsapp_number": wa_num,
        "instagram_handle": ig_handle,
        "operational_hours": hours,
        "location_text": location,
        "default_bill_amount": default_bill_amount,
        "app_version": app_version,
        "wa_tpl_landing": wa_tpl_landing,
        "wa_tpl_forgot_password": wa_tpl_forgot_password,
        "wa_tpl_billing": wa_tpl_billing,
        "wa_tpl_mentor": wa_tpl_mentor,
    }
    log_audit(
        user_id,
        username,
        "UPDATE_SITE_SETTINGS",
        "site_settings",
        1,
        json.dumps(clean, ensure_ascii=False),
        ip_address
    )
    invalidate_site_cache("site_settings")
    return get_site_settings()

def _default_bank_entry():
    return {
        "id": "bank_default",
        "bank_name": Config.OWNER_BANK_NAME,
        "channel": Config.OWNER_BANK_CHANNEL,
        "account_number": Config.OWNER_BANK_ACCOUNT_NUMBER,
        "account_name": Config.OWNER_BANK_ACCOUNT_NAME,
    }

def get_owner_banks():
    entry = _get_cached_audit_json("owner_banks", ("UPDATE_OWNER_BANKS", "UPDATE_OWNER_BANK"))
    if entry:
        action_type, parsed = entry
        if action_type == "UPDATE_OWNER_BANKS" and isinstance(parsed, list) and parsed:
            cleaned = []
            for idx, item in enumerate(parsed):
                if not isinstance(item, dict):
                    continue
                ch = str(item.get("channel") or item.get("bank_name") or "").strip()
                num = str(item.get("account_number") or "").strip()
                holder = str(item.get("account_name") or "").strip()
                if ch and num and holder:
                    cleaned.append({
                        "id": str(item.get("id") or f"bank_{idx + 1}"),
                        "bank_name": str(item.get("bank_name") or ch).strip(),
                        "channel": ch,
                        "account_number": num,
                        "account_name": holder,
                    })
            if cleaned:
                return cleaned
        elif action_type == "UPDATE_OWNER_BANK" and isinstance(parsed, dict):
            base = _default_bank_entry()
            for k in ("bank_name", "channel", "account_number", "account_name"):
                v = str(parsed.get(k) or "").strip()
                if v:
                    base[k] = v
            return [base]
    return [_default_bank_entry()]

def save_owner_banks(banks_list, user_id, username, ip_address="127.0.0.1"):
    cleaned = []
    for item in banks_list:
        ch = str(item.get("channel") or item.get("bank_name") or "").strip()[:80]
        num = str(item.get("account_number") or "").strip()[:60]
        holder = str(item.get("account_name") or "").strip()[:120]
        if ch and num and holder:
            cleaned.append({
                "id": str(item.get("id") or f"bank_{uuid.uuid4().hex[:8]}"),
                "bank_name": ch,
                "channel": ch,
                "account_number": num,
                "account_name": holder,
            })
    if not cleaned:
        raise ValueError("Minimal harus ada satu rekening pembayaran resmi.")
    log_audit(
        user_id,
        username,
        "UPDATE_OWNER_BANKS",
        "owner_bank",
        1,
        json.dumps(cleaned, ensure_ascii=False),
        ip_address
    )
    invalidate_site_cache("owner_banks")
    return cleaned

def get_landing_achievements():
    entry = _get_cached_audit_json("landing_achievements", ("UPDATE_LANDING_ACHIEVEMENTS",))
    if entry and isinstance(entry[1], dict):
        custom = entry[1].get("custom")
        overrides = entry[1].get("overrides")
        order = entry[1].get("order")
        return {
            "custom": custom if isinstance(custom, list) else [],
            "overrides": overrides if isinstance(overrides, dict) else {},
            "order": order if isinstance(order, list) else [],
        }
    return {"custom": [], "overrides": {}, "order": []}

def save_landing_achievements(state, user_id, username, ip_address="127.0.0.1"):
    clean = {
        "custom": state.get("custom") if isinstance(state.get("custom"), list) else [],
        "overrides": state.get("overrides") if isinstance(state.get("overrides"), dict) else {},
        "order": state.get("order") if isinstance(state.get("order"), list) else [],
    }
    log_audit(
        user_id,
        username,
        "UPDATE_LANDING_ACHIEVEMENTS",
        "landing_achievements",
        1,
        json.dumps(clean, ensure_ascii=False),
        ip_address
    )
    invalidate_site_cache("landing_achievements")
    return clean

def get_landing_programs():
    entry = _get_cached_audit_json("landing_programs", ("UPDATE_LANDING_PROGRAMS",))
    if entry and isinstance(entry[1], dict):
        return entry[1]
    return {}

def save_landing_programs(overrides, user_id, username, ip_address="127.0.0.1"):
    clean = overrides if isinstance(overrides, dict) else {}
    log_audit(
        user_id,
        username,
        "UPDATE_LANDING_PROGRAMS",
        "landing_programs",
        1,
        json.dumps(clean, ensure_ascii=False),
        ip_address
    )
    invalidate_site_cache("landing_programs")
    return clean
