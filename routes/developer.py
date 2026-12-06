import io
import csv
import json
import secrets
import time
from datetime import datetime
from functools import wraps
from flask import (
    Blueprint, render_template, request, redirect,
    url_for, session, flash, jsonify, Response, abort
)
from werkzeug.security import check_password_hash
from config import Config
from services.database_service import query_db, get_direct_connection, is_postgres
from services.audit_service import (
    log_audit, get_audit_logs, get_student_change_logs,
    register_dev_subscriber, unregister_dev_subscriber
)
from services.site_settings_service import (
    get_site_settings,
    save_site_settings,
    get_owner_banks,
    save_owner_banks,
    get_landing_achievements,
    save_landing_achievements,
    get_landing_programs,
    save_landing_programs,
)
from routes.auth import validate_csrf

developer_bp = Blueprint("developer", __name__, url_prefix="/developer")

def _parse_limit(raw, default=50, cap=5000):

    try:
        val = int(raw)
        return max(1, min(val, cap))
    except (TypeError, ValueError):
        return default

def developer_required(f):

    @wraps(f)
    def decorated_function(*args, **kwargs):
        if not session.get("is_developer"):
            if request.path.startswith("/developer/api/"):
                return jsonify({"error": "Akses ditolak. Diperlukan sesi developer yang valid."}), 403
            flash("Silakan masuk dengan akun developer untuk mengakses dashboard pemantauan.", "warning")
            return redirect(url_for("developer.login", next=request.url))
        return f(*args, **kwargs)
    return decorated_function

@developer_bp.route("/login", methods=["GET", "POST"])
def login():

    if session.get("is_developer"):
        return redirect(url_for("developer.dashboard"))

    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "").strip()

        is_valid = False
        dev_identity = username

        cfg_user = getattr(Config, "DEVELOPER_USERNAME", "developer")
        cfg_pass = getattr(Config, "DEVELOPER_PASSWORD", "Developer*1")

        if secrets.compare_digest(username.lower(), cfg_user.lower()) and secrets.compare_digest(password, cfg_pass):
            is_valid = True
            dev_identity = cfg_user
        else:

            user = query_db(
                "SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND LOWER(username) IN ('devlop', 'developer') AND is_active = 1",
                (username,),
                one=True
            )
            if user and check_password_hash(user["password_hash"], password):
                is_valid = True
                dev_identity = user["username"]

        if is_valid:
            session.clear()
            session["is_developer"] = True
            session["developer_username"] = dev_identity
            session["developer_login_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

            log_audit(
                user_id=None,
                user_name=f"dev:{dev_identity}",
                action_type="DEVELOPER_LOGIN",
                target_entity="developer_session",
                target_id=dev_identity,
                details=f"Developer {dev_identity} berhasil login ke Developer Monitoring Dashboard.",
                ip_address=request.remote_addr,
                module_name="Developer"
            )
            flash("Selamat datang di Developer Real-Time Monitoring DESI PRIVAT.", "success")
            next_url = request.args.get("next")
            if next_url and next_url.startswith("/developer") and not next_url.startswith("//") and "\\" not in next_url:
                return redirect(next_url)
            return redirect(url_for("developer.dashboard"))

        flash("ID Pengguna atau Password Developer salah.", "danger")

    return render_template("developer/login.html")

@developer_bp.route("/logout")
def logout():

    dev_user = session.get("developer_username", "developer")
    if session.get("is_developer"):
        log_audit(
            user_id=None,
            user_name=f"dev:{dev_user}",
            action_type="DEVELOPER_LOGOUT",
            target_entity="developer_session",
            target_id=dev_user,
            details=f"Developer {dev_user} keluar dari Developer Monitoring Dashboard.",
            ip_address=request.remote_addr,
            module_name="Developer"
        )
    session.pop("is_developer", None)
    session.pop("developer_username", None)
    session.pop("developer_login_at", None)
    flash("Sesi developer telah diakhiri dengan aman.", "info")
    return redirect(url_for("developer.login"))

@developer_bp.route("/")
@developer_bp.route("/dashboard")
@developer_required
def dashboard():

    st_count = query_db("SELECT COUNT(*) as c FROM students", one=True)["c"]
    st_active = query_db("SELECT COUNT(*) as c FROM students WHERE status = 'aktif'", one=True)["c"]
    parent_count = query_db("SELECT COUNT(*) as c FROM parents", one=True)["c"]
    prog_count = query_db("SELECT COUNT(*) as c FROM programs WHERE status = 'aktif'", one=True)["c"]
    sp_count = query_db("SELECT COUNT(*) as c FROM student_programs WHERE status = 'aktif'", one=True)["c"]
    sched_count = query_db("SELECT COUNT(*) as c FROM schedules", one=True)["c"]
    att_count = query_db("SELECT COUNT(*) as c FROM attendance", one=True)["c"]
    audit_count = query_db("SELECT COUNT(*) as c FROM audit_logs", one=True)["c"]

    integrity_status = "ok"
    try:
        conn = get_direct_connection()
        integrity_status = conn.execute("PRAGMA integrity_check").fetchone()[0]
        conn.close()
    except Exception as e:
        integrity_status = str(e)

    db_engine = "Supabase PostgreSQL" if is_postgres() else "Dual-Engine SQLite + Cloud Sync"

    admins = query_db("SELECT DISTINCT user_name FROM audit_logs WHERE user_name IS NOT NULL AND user_name != '' ORDER BY user_name ASC")

    modules = query_db("SELECT DISTINCT module_name FROM audit_logs WHERE module_name IS NOT NULL ORDER BY module_name ASC")

    recent_activities = get_audit_logs(limit=50)

    student_diffs = get_student_change_logs(limit=25)

    system_metrics = {
        "students_total": st_count,
        "students_active": st_active,
        "parents_total": parent_count,
        "programs_active": prog_count,
        "student_programs_active": sp_count,
        "schedules_total": sched_count,
        "attendances_total": att_count,
        "audit_logs_total": audit_count,
        "db_engine": db_engine,
        "db_integrity": integrity_status,
        "server_time": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }

    return render_template(
        "developer/dashboard.html",
        metrics=system_metrics,
        admins=admins,
        modules=modules,
        activities=recent_activities,
        student_diffs=student_diffs,
        dev_user=session.get("developer_username", "developer"),
        login_time=session.get("developer_login_at", "-"),
        site_settings=get_site_settings(),
        owner_banks=get_owner_banks(),
        landing_achievements_json=json.dumps(get_landing_achievements(), ensure_ascii=False, indent=2),
        landing_programs_json=json.dumps(get_landing_programs(), ensure_ascii=False, indent=2),
    )

@developer_bp.route("/site-settings", methods=["POST"])
@developer_required
def update_site_settings():
    validate_csrf()
    payload = {
        "brand_name": request.form.get("brand_name", "").strip(),
        "app_version": request.form.get("app_version", "").strip(),
        "whatsapp_number": request.form.get("whatsapp_number", "").strip(),
        "instagram_handle": request.form.get("instagram_handle", "").strip(),
        "operational_hours": request.form.get("operational_hours", "").strip(),
        "location_text": request.form.get("location_text", "").strip(),
        "default_bill_amount": request.form.get("default_bill_amount", "400000").strip(),
    }
    save_site_settings(payload, user_id=None, user_name=f"dev:{session.get('developer_username', 'developer')}", ip_address=request.remote_addr)
    flash("Pengaturan global website berhasil diperbarui.", "success")
    return redirect(url_for("developer.dashboard"))

@developer_bp.route("/banks", methods=["POST"])
@developer_required
def update_banks():
    validate_csrf()
    action = (request.form.get("action") or "").strip().lower()
    banks = list(get_owner_banks())
    if action == "add":
        channel = request.form.get("channel", "").strip()
        account_number = request.form.get("account_number", "").strip()
        account_name = request.form.get("account_name", "").strip()
        if channel and account_number and account_name:
            banks.append({
                "id": f"bank_{secrets.token_hex(4)}",
                "channel": channel,
                "bank_name": channel,
                "account_number": account_number,
                "account_name": account_name,
            })
            save_owner_banks(banks, user_id=None, user_name=f"dev:{session.get('developer_username', 'developer')}", ip_address=request.remote_addr)
            flash("Rekening pembayaran baru ditambahkan.", "success")
    elif action == "delete":
        bank_id = request.form.get("bank_id", "").strip()
        remaining = [b for b in banks if str(b.get("id")) != bank_id]
        if remaining:
            save_owner_banks(remaining, user_id=None, user_name=f"dev:{session.get('developer_username', 'developer')}", ip_address=request.remote_addr)
            flash("Rekening pembayaran dihapus.", "success")
    return redirect(url_for("developer.dashboard"))

@developer_bp.route("/landing-content", methods=["POST"])
@developer_required
def update_landing_content():
    validate_csrf()
    dev_name = f"dev:{session.get('developer_username', 'developer')}"
    try:
        ach_raw = request.form.get("landing_achievements_json", "").strip()
        if ach_raw:
            ach_data = json.loads(ach_raw)
            if isinstance(ach_data, list):
                save_landing_achievements(ach_data, user_id=None, user_name=dev_name, ip_address=request.remote_addr)
        prog_raw = request.form.get("landing_programs_json", "").strip()
        if prog_raw:
            prog_data = json.loads(prog_raw)
            if isinstance(prog_data, dict):
                save_landing_programs(prog_data, user_id=None, user_name=dev_name, ip_address=request.remote_addr)
        flash("Konten Landing Page berhasil disimpan.", "success")
    except Exception as exc:
        flash(f"Format JSON tidak valid: {exc}", "danger")
    return redirect(url_for("developer.dashboard"))

@developer_bp.route("/api/live-feed")
@developer_required
def api_live_feed():

    def event_stream():
        q = register_dev_subscriber()
        try:

            yield f": connected\n\n"
            while True:
                try:

                    event = q.get(timeout=12)
                    data_json = json.dumps(event, ensure_ascii=False)
                    yield f"event: activity\ndata: {data_json}\n\n"
                except Exception:

                    yield f": heartbeat\n\n"
        finally:
            unregister_dev_subscriber(q)

    return Response(
        event_stream(),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive"
        }
    )

@developer_bp.route("/api/activities")
@developer_required
def api_activities():

    since_id = request.args.get("since_id")
    module_name = request.args.get("module")
    user_name = request.args.get("admin")
    action_type = request.args.get("action_type")
    start_date = request.args.get("start_date")
    end_date = request.args.get("end_date")
    limit = _parse_limit(request.args.get("limit"), 50, 500)

    logs = get_audit_logs(
        limit=limit,
        action_type=action_type,
        module_name=module_name,
        user_name=user_name,
        start_date=start_date,
        end_date=end_date,
        since_id=since_id
    )

    activities = []
    for l in logs:
        activities.append(dict(l))

    return jsonify({"success": True, "activities": activities, "count": len(activities)})

@developer_bp.route("/api/student-diffs")
@developer_required
def api_student_diffs():

    student_id = request.args.get("student_id")
    limit = _parse_limit(request.args.get("limit"), 30, 500)
    diffs = get_student_change_logs(student_id=student_id, limit=limit)
    return jsonify({"success": True, "diffs": [dict(d) for d in diffs]})

@developer_bp.route("/api/system-health")
@developer_required
def api_system_health():

    try:
        conn = get_direct_connection()
        integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
        tbl_counts = {}
        for tbl in ["students", "parents", "programs", "student_programs", "schedules", "attendance", "audit_logs"]:
            c = conn.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0]
            tbl_counts[tbl] = c
        conn.close()
        db_ok = (integrity == "ok")
    except Exception as e:
        integrity = str(e)
        tbl_counts = {}
        db_ok = False

    return jsonify({
        "status": "healthy" if db_ok else "warning",
        "database_ok": db_ok,
        "integrity": integrity,
        "engine": "Supabase PostgreSQL" if is_postgres() else "SQLite + Supabase Cloud Sync",
        "table_counts": tbl_counts,
        "timestamp": datetime.now().isoformat()
    })

@developer_bp.route("/export")
@developer_required
def export_audit_logs():

    fmt = request.args.get("format", "csv").lower()
    limit = _parse_limit(request.args.get("limit"), 1000, 5000)
    logs = get_audit_logs(limit=limit)

    timestamp_str = datetime.now().strftime("%Y%m%d_%H%M%S")

    if fmt == "json":
        data = [dict(r) for r in logs]
        response = Response(
            json.dumps(data, indent=2, ensure_ascii=False),
            mimetype="application/json",
            headers={"Content-Disposition": f"attachment; filename=desi_privat_audit_logs_{timestamp_str}.json"}
        )
        return response

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "ID", "Waktu", "User / Admin", "Modul", "Jenis Aksi", "Target Entitas",
        "Target ID", "Detail Aktivitas", "Field Berubah", "Nilai Lama", "Nilai Baru", "IP Address"
    ])

    for r in logs:
        writer.writerow([
            r["id"],
            r["created_at"],
            r["user_name"] or "-",
            r["module_name"] or "-",
            r["action_type"] or "-",
            r["target_entity"] or "-",
            r["target_id"] or "-",
            r["details"] or "-",
            r["fields_changed"] or "-",
            r["old_values"] or "-",
            r["new_values"] or "-",
            r["ip_address"] or "-"
        ])

    response = Response(
        output.getvalue(),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename=desi_privat_audit_logs_{timestamp_str}.csv"}
    )
    return response

