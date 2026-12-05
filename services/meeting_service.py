from services.database_service import query_db, execute_db
from services.audit_service import log_audit
import datetime

MEETINGS_PER_PERIOD = 8

def format_meeting_label(period_number, meeting_number, style="bracket"):

    try:
        p = int(period_number)
        m = int(meeting_number)
    except (TypeError, ValueError):
        return "-"

    if p <= 0 or m <= 0:
        return "-"

    if style == "bracket":
        if p == 1:
            return f"Pertemuan {m}"
        return f"Pertemuan {m} [{p}]"
    else:
        return f"Pertemuan {m} ({p})"

def calculate_period_and_meeting(total_valid_meetings, meetings_per_period=8):

    try:
        mpp = int(meetings_per_period) if meetings_per_period else 8
        if mpp <= 0:
            mpp = 8
    except (TypeError, ValueError):
        mpp = 8

    try:
        total = int(total_valid_meetings)
    except (TypeError, ValueError):
        total = 0

    if total <= 0:
        return 0, 0, "-"

    period_number = ((total - 1) // mpp) + 1
    meeting_number = ((total - 1) % mpp) + 1
    formatted = f"Pertemuan {meeting_number} ({period_number})"
    return period_number, meeting_number, formatted

def calculate_total_from_period_and_meeting(period_number, meeting_number, meetings_per_period=8):

    try:
        mpp = int(meetings_per_period) if meetings_per_period else 8
        if mpp <= 0:
            mpp = 8
    except (TypeError, ValueError):
        mpp = 8

    try:
        p = int(period_number)
        m = int(meeting_number)
    except (TypeError, ValueError):
        return 0

    if p <= 0 or m < 0:
        return 0
    if m == 0:
        return (p - 1) * mpp
    return ((p - 1) * mpp) + m

def get_student_program_meeting_stats(student_id, program_id, db_path=None):

    student = query_db(
        "SELECT id, full_name, initial_meeting_offset, initial_offset_notes, initial_offset_set_at FROM students WHERE id = ?",
        (student_id,),
        one=True,
        db_path=db_path
    )
    if not student:
        return None

    program = query_db(
        "SELECT id, name FROM programs WHERE id = ?",
        (program_id,),
        one=True,
        db_path=db_path
    )
    program_name = program["name"] if program else f"Program {program_id}"

    sp = query_db(
        """
        SELECT id, initial_periods_completed, initial_last_meeting, initial_offset_total,
               initial_offset_notes, initial_offset_set_at, initial_offset_set_by,
               meetings_per_period
        FROM student_programs
        WHERE student_id = ? AND program_id = ?
        """,
        (student_id, program_id),
        one=True,
        db_path=db_path
    )
    mpp = int(sp["meetings_per_period"]) if (sp and sp["meetings_per_period"]) else 8
    if mpp not in (4, 8, 12):
        mpp = 8

    if sp and (sp["initial_offset_total"] is not None and sp["initial_offset_total"] > 0):
        initial_offset = sp["initial_offset_total"]
        initial_period = sp["initial_periods_completed"] or 0
        initial_meeting = sp["initial_last_meeting"] or 0
        offset_notes = sp["initial_offset_notes"] or ""
        offset_set_at = sp["initial_offset_set_at"]
    elif sp and (sp["initial_periods_completed"] or sp["initial_last_meeting"]):
        initial_period = sp["initial_periods_completed"] or 0
        initial_meeting = sp["initial_last_meeting"] or 0
        initial_offset = calculate_total_from_period_and_meeting(initial_period, initial_meeting, mpp)
        offset_notes = sp["initial_offset_notes"] or ""
        offset_set_at = sp["initial_offset_set_at"]
    else:

        initial_offset = student["initial_meeting_offset"] or 0
        if initial_offset > 0:
            initial_period, initial_meeting, _ = calculate_period_and_meeting(initial_offset, mpp)
        else:
            initial_period, initial_meeting = 0, 0
        offset_notes = student["initial_offset_notes"] or ""
        offset_set_at = student["initial_offset_set_at"]

    att_row = query_db(
        """
        SELECT COUNT(a.id) as valid_count
        FROM attendance a
        JOIN schedules s ON a.schedule_id = s.id
        WHERE a.student_id = ? AND s.program_id = ? AND a.status = 'hadir'
          AND (a.session_status IS NULL OR a.session_status = 'terlaksana')
        """,
        (student_id, program_id),
        one=True,
        db_path=db_path
    )
    valid_count = att_row["valid_count"] if att_row else 0
    total_completed = initial_offset + valid_count

    if total_completed > 0:
        last_p, last_m, last_str = calculate_period_and_meeting(total_completed, mpp)
        last_bracket = format_meeting_label(last_p, last_m, style="bracket")
    else:
        last_p, last_m, last_str, last_bracket = 0, 0, "Belum ada", "Belum ada"

    next_p, next_m, next_str = calculate_period_and_meeting(total_completed + 1, mpp)
    next_bracket = format_meeting_label(next_p, next_m, style="bracket")

    return {
        "student_id": student["id"],
        "student_name": student["full_name"],
        "program_id": program_id,
        "program_name": program_name,
        "student_program_id": sp["id"] if sp else None,
        "meetings_per_period": mpp,
        "initial_offset": initial_offset,
        "initial_period": initial_period,
        "initial_meeting": initial_meeting,
        "valid_attendance_count": valid_count,
        "total_completed": total_completed,
        "total_meetings": total_completed,
        "last_period": last_p,
        "last_meeting": last_m,
        "last_meeting_str": last_str,
        "last_meeting_bracket": last_bracket,
        "next_period": next_p,
        "next_meeting": next_m,
        "next_meeting_str": next_str,
        "next_meeting_bracket": next_bracket,
        "offset_notes": offset_notes,
        "offset_set_at": offset_set_at
    }

def get_student_meeting_stats(student_id, program_id=None, db_path=None):

    if program_id is not None:
        return get_student_program_meeting_stats(student_id, program_id, db_path=db_path)

    student = query_db(
        "SELECT id, full_name, initial_meeting_offset, initial_offset_notes, initial_offset_set_at FROM students WHERE id = ?",
        (student_id,),
        one=True,
        db_path=db_path
    )
    if not student:
        return None

    active_progs = query_db(
        """
        SELECT sp.program_id, pr.name as program_name
        FROM student_programs sp
        JOIN programs pr ON sp.program_id = pr.id
        WHERE sp.student_id = ?
        ORDER BY sp.id ASC
        """,
        (student_id,),
        db_path=db_path
    )

    programs_stats = []
    total_completed_all = 0
    valid_count_all = 0
    initial_offset_all = 0

    if active_progs:
        for p in active_progs:
            p_stat = get_student_program_meeting_stats(student_id, p["program_id"], db_path=db_path)
            if p_stat:
                programs_stats.append(p_stat)
                total_completed_all += p_stat["total_completed"]
                valid_count_all += p_stat["valid_attendance_count"]
                initial_offset_all += p_stat["initial_offset"]

    if not programs_stats:
        initial_offset_all = student["initial_meeting_offset"] or 0
        att_all = query_db(
            "SELECT COUNT(*) as c FROM attendance WHERE student_id = ? AND status = 'hadir'",
            (student_id,),
            one=True,
            db_path=db_path
        )
        valid_count_all = att_all["c"] if att_all else 0
        total_completed_all = initial_offset_all + valid_count_all

    primary = programs_stats[0] if programs_stats else None
    if primary:
        last_p = primary["last_period"]
        last_m = primary["last_meeting"]
        last_str = primary["last_meeting_str"]
        last_bracket = primary["last_meeting_bracket"]
        next_p = primary["next_period"]
        next_m = primary["next_meeting"]
        next_str = primary["next_meeting_str"]
        next_bracket = primary["next_meeting_bracket"]
    else:
        if total_completed_all > 0:
            last_p, last_m, last_str = calculate_period_and_meeting(total_completed_all)
            last_bracket = format_meeting_label(last_p, last_m, style="bracket")
        else:
            last_p, last_m, last_str, last_bracket = 0, 0, "Belum ada", "Belum ada"
        next_p, next_m, next_str = calculate_period_and_meeting(total_completed_all + 1)
        next_bracket = format_meeting_label(next_p, next_m, style="bracket")

    return {
        "student_id": student["id"],
        "student_name": student["full_name"],
        "initial_offset": initial_offset_all,
        "valid_attendance_count": valid_count_all,
        "total_completed": total_completed_all,
        "total_meetings": total_completed_all,
        "last_period": last_p,
        "last_meeting": last_m,
        "last_meeting_str": last_str,
        "last_meeting_bracket": last_bracket,
        "next_period": next_p,
        "next_meeting": next_m,
        "next_meeting_str": next_str,
        "next_meeting_bracket": next_bracket,
        "offset_notes": student["initial_offset_notes"],
        "offset_set_at": student["initial_offset_set_at"],
        "programs_stats": programs_stats,
        "programs_count": len(programs_stats)
    }

def record_or_update_attendance(
    schedule_id, student_id, mentor_id, status="hadir",
    notes="", topics_covered="", progress_notes="",
    skills_mastered="", difficulties="", recommendations="",
    mentor_status=None, session_status=None,
    documentation_status="tidak_ada", documentation_photo=None,
    documentation_pending_reason=None, attendance_date=None,
    db_path=None
):

    sched = query_db(
        "SELECT program_id, schedule_date FROM schedules WHERE id = ?",
        (schedule_id,),
        one=True,
        db_path=db_path
    )
    program_id = sched["program_id"] if sched else None
    att_date = attendance_date or (sched["schedule_date"] if sched and sched["schedule_date"] else datetime.date.today().strftime("%Y-%m-%d"))

    if mentor_status is None:
        mentor_status = "hadir" if status == "hadir" else "hadir"
    if session_status is None:
        session_status = "terlaksana" if status == "hadir" else "siswa_berhalangan"

    is_session_conducted = (mentor_status == "hadir" and session_status == "terlaksana")

    if is_session_conducted:
        student_status = "hadir"
    elif session_status in ("siswa_berhalangan", "izin"):
        student_status = status if status in ("izin", "tidak_hadir") else "izin"
    else:
        student_status = "tidak_hadir"

    if is_session_conducted:
        if documentation_photo:
            doc_status = "lengkap"
        elif documentation_pending_reason:
            doc_status = "menunggu"
        else:
            doc_status = documentation_status or "tidak_ada"
    else:
        doc_status = "tidak_ada"
        documentation_photo = None
        documentation_pending_reason = None

    existing_ma = query_db(
        "SELECT id FROM mentor_attendance WHERE schedule_id = ? AND mentor_id = ? AND attendance_date = ?",
        (schedule_id, mentor_id, att_date),
        one=True,
        db_path=db_path
    )
    if existing_ma:
        execute_db(
            """
            UPDATE mentor_attendance
            SET status = ?, notes = ?, recorded_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (mentor_status, notes, existing_ma["id"]),
            db_path=db_path
        )
        mentor_att_id = existing_ma["id"]
    else:
        mentor_att_id = execute_db(
            """
            INSERT INTO mentor_attendance (schedule_id, mentor_id, status, attendance_date, notes)
            VALUES (?, ?, ?, ?, ?)
            """,
            (schedule_id, mentor_id, mentor_status, att_date, notes),
            db_path=db_path
        )

    stats = get_student_program_meeting_stats(student_id, program_id, db_path=db_path) if program_id else get_student_meeting_stats(student_id, db_path=db_path)
    if not stats:
        return {"success": False, "message": "Data siswa atau program tidak ditemukan."}

    mpp = stats.get("meetings_per_period", 8)

    existing = query_db(
        "SELECT * FROM attendance WHERE schedule_id = ?",
        (schedule_id,),
        one=True,
        db_path=db_path
    )

    if existing:

        existing_dict = dict(existing)
        old_conducted = (existing_dict.get("status") == "hadir" and (existing_dict.get("session_status") is None or existing_dict.get("session_status") == "terlaksana"))
        if is_session_conducted:
            if old_conducted and existing_dict.get("cumulative_meeting"):

                cum_num = existing_dict["cumulative_meeting"]
                p_num = existing_dict["period_number"]
                m_num = existing_dict["meeting_number"]
            else:

                cum_num = stats["total_completed"] + 1
                p_num, m_num, _ = calculate_period_and_meeting(cum_num, mpp)
        else:

            cum_num = None
            p_num = None
            m_num = None

        final_photo = documentation_photo if documentation_photo is not None else (existing_dict.get("documentation_photo") if is_session_conducted else None)
        if final_photo and doc_status == "tidak_ada" and is_session_conducted:
            doc_status = "lengkap"

        execute_db(
            """
            UPDATE attendance
            SET status = ?, mentor_status = ?, session_status = ?,
                documentation_status = ?, documentation_photo = ?, documentation_pending_reason = ?,
                mentor_attendance_id = ?, notes = ?, topics_covered = ?, progress_notes = ?,
                meeting_number = ?, period_number = ?, cumulative_meeting = ?,
                program_id = COALESCE(?, program_id),
                recorded_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (
                student_status, mentor_status, session_status,
                doc_status, final_photo, documentation_pending_reason,
                mentor_att_id, notes, topics_covered, progress_notes,
                m_num, p_num, cum_num, program_id, existing_dict["id"]
            ),
            db_path=db_path
        )
        att_id = existing_dict["id"]
        is_update = True
    else:

        if is_session_conducted:
            cum_num = stats["total_completed"] + 1
            p_num, m_num, _ = calculate_period_and_meeting(cum_num, mpp)
        else:
            cum_num = None
            p_num = None
            m_num = None

        att_id = execute_db(
            """
            INSERT INTO attendance (
                schedule_id, student_id, mentor_id, program_id, status,
                mentor_status, session_status, documentation_status, documentation_photo,
                documentation_pending_reason, mentor_attendance_id, notes,
                topics_covered, progress_notes, meeting_number, period_number, cumulative_meeting
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                schedule_id, student_id, mentor_id, program_id, student_status,
                mentor_status, session_status, doc_status, documentation_photo,
                documentation_pending_reason, mentor_att_id, notes,
                topics_covered, progress_notes, m_num, p_num, cum_num
            ),
            db_path=db_path
        )
        is_update = False

    if is_session_conducted:
        execute_db(
            "UPDATE schedules SET status = 'disetujui' WHERE id = ?",
            (schedule_id,),
            db_path=db_path
        )

    if is_session_conducted and sched and (topics_covered or progress_notes or skills_mastered):
        prog_id = sched["program_id"]
        s_date = sched["schedule_date"]
        existing_sp = query_db(
            "SELECT id FROM student_progress WHERE schedule_id = ?",
            (schedule_id,),
            one=True,
            db_path=db_path
        )
        if existing_sp:
            execute_db(
                """
                UPDATE student_progress
                SET topics_covered = ?, skills_mastered = ?, difficulties = ?,
                    recommendations = ?, additional_notes = ?, updated_at = CURRENT_TIMESTAMP
                WHERE schedule_id = ?
                """,
                (topics_covered, skills_mastered, difficulties, recommendations, progress_notes, schedule_id),
                db_path=db_path
            )
        else:
            execute_db(
                """
                INSERT INTO student_progress (
                    schedule_id, student_id, mentor_id, program_id, session_date,
                    topics_covered, skills_mastered, difficulties, recommendations, additional_notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (schedule_id, student_id, mentor_id, prog_id, s_date,
                 topics_covered, skills_mastered, difficulties, recommendations, progress_notes),
                db_path=db_path
            )

    meeting_label = f"Pertemuan {m_num} ({p_num})" if (is_session_conducted and m_num) else "-"
    meeting_label_bracket = format_meeting_label(p_num, m_num, style="bracket") if (is_session_conducted and m_num) else "-"

    return {
        "success": True,
        "is_update": is_update,
        "attendance_id": att_id,
        "mentor_attendance_id": mentor_att_id,
        "status": student_status,
        "mentor_status": mentor_status,
        "session_status": session_status,
        "documentation_status": doc_status,
        "documentation_photo": documentation_photo,
        "meeting_number": m_num,
        "period_number": p_num,
        "cumulative_meeting": cum_num,
        "meeting_label": meeting_label,
        "meeting_label_bracket": meeting_label_bracket
    }

def set_student_program_initial_history(student_id, program_id, last_period, last_meeting, notes="", admin_user_id=None, db_path=None):

    student = query_db("SELECT id, full_name FROM students WHERE id = ?", (student_id,), one=True, db_path=db_path)
    if not student:
        return {"success": False, "message": "Siswa tidak ditemukan."}

    program = query_db("SELECT id, name FROM programs WHERE id = ?", (program_id,), one=True, db_path=db_path)
    if not program:
        return {"success": False, "message": "Program les tidak ditemukan."}

    sp = query_db(
        "SELECT id, meetings_per_period FROM student_programs WHERE student_id = ? AND program_id = ?",
        (student_id, program_id),
        one=True,
        db_path=db_path
    )
    mpp = int(sp["meetings_per_period"]) if (sp and sp["meetings_per_period"]) else 8
    if mpp not in (4, 8, 12):
        mpp = 8

    try:
        p_val = max(1, int(last_period))
        m_val = max(0, min(mpp, int(last_meeting)))
    except (TypeError, ValueError):
        p_val = 1
        m_val = 0

    total_offset = calculate_total_from_period_and_meeting(p_val, m_val, mpp)

    if sp:
        execute_db(
            """
            UPDATE student_programs
            SET initial_periods_completed = ?,
                initial_last_meeting = ?,
                initial_offset_total = ?,
                initial_offset_notes = ?,
                initial_offset_set_at = CURRENT_TIMESTAMP,
                initial_offset_set_by = ?
            WHERE id = ?
            """,
            (p_val, m_val, total_offset, notes.strip(), admin_user_id, sp["id"]),
            db_path=db_path
        )
    else:
        execute_db(
            """
            INSERT INTO student_programs (
                student_id, program_id, status, initial_periods_completed,
                initial_last_meeting, initial_offset_total, initial_offset_notes,
                initial_offset_set_at, initial_offset_set_by
            ) VALUES (?, ?, 'aktif', ?, ?, ?, ?, CURRENT_TIMESTAMP, ?)
            """,
            (student_id, program_id, p_val, m_val, total_offset, notes.strip(), admin_user_id),
            db_path=db_path
        )

    resequence_student_program_attendances(student_id, program_id, db_path=db_path)

    new_stats = get_student_program_meeting_stats(student_id, program_id, db_path=db_path)

    if admin_user_id:
        user_row = query_db("SELECT username FROM users WHERE id = ?", (admin_user_id,), one=True, db_path=db_path)
        u_name = user_row["username"] if user_row else "admin"
        log_audit(
            admin_user_id,
            u_name,
            "ATUR_RIWAYAT_AWAL_PROGRAM",
            "student_programs",
            student_id,
            f"Mengatur riwayat awal program {program['name']} siswa {student['full_name']}: "
            f"Periode {p_val}, Pertemuan {m_val} (Offset: {total_offset}). "
            f"Pertemuan berikutnya: {new_stats['next_meeting_bracket']}.",
            module_name="Program Siswa"
        )

    return {
        "success": True,
        "student_name": student["full_name"],
        "program_name": program["name"],
        "period": p_val,
        "meeting": m_val,
        "total_offset": total_offset,
        "stats": new_stats
    }

def set_student_initial_history(student_id, initial_offset, notes="", admin_user_id=None, db_path=None):

    try:
        offset = max(0, int(initial_offset))
    except (TypeError, ValueError):
        offset = 0

    student = query_db("SELECT * FROM students WHERE id = ?", (student_id,), one=True, db_path=db_path)
    if not student:
        return {"success": False, "message": "Siswa tidak ditemukan."}

    old_offset = student["initial_meeting_offset"] or 0

    execute_db(
        """
        UPDATE students
        SET initial_meeting_offset = ?,
            initial_offset_notes = ?,
            initial_offset_set_at = CURRENT_TIMESTAMP,
            initial_offset_set_by = ?
        WHERE id = ?
        """,
        (offset, notes.strip(), admin_user_id, student_id),
        db_path=db_path
    )

    sp = query_db(
        "SELECT id, program_id FROM student_programs WHERE student_id = ? AND status = 'aktif' ORDER BY id ASC LIMIT 1",
        (student_id,),
        one=True,
        db_path=db_path
    )
    if sp:
        p_val = ((offset - 1) // MEETINGS_PER_PERIOD) + 1 if offset > 0 else 0
        m_val = ((offset - 1) % MEETINGS_PER_PERIOD) + 1 if offset > 0 else 0
        execute_db(
            """
            UPDATE student_programs
            SET initial_periods_completed = ?,
                initial_last_meeting = ?,
                initial_offset_total = ?,
                initial_offset_notes = ?,
                initial_offset_set_at = CURRENT_TIMESTAMP,
                initial_offset_set_by = ?
            WHERE id = ?
            """,
            (p_val, m_val, offset, notes.strip(), admin_user_id, sp["id"]),
            db_path=db_path
        )
        resequence_student_program_attendances(student_id, sp["program_id"], db_path=db_path)
    else:
        resequence_student_attendances(student_id, db_path=db_path)

    new_stats = get_student_meeting_stats(student_id, db_path=db_path)

    if admin_user_id:
        user_row = query_db("SELECT username FROM users WHERE id = ?", (admin_user_id,), one=True, db_path=db_path)
        u_name = user_row["username"] if user_row else "admin"
        log_audit(
            admin_user_id,
            u_name,
            "ATUR_RIWAYAT_AWAL_PERTEMUAN",
            "students",
            student_id,
            f"Mengubah baseline awal pertemuan siswa {student['full_name']} dari {old_offset} menjadi {offset}. Pertemuan berikutnya: {new_stats['next_meeting_str']}.",
            module_name="Siswa"
        )

    return {
        "success": True,
        "student_name": student["full_name"],
        "old_offset": old_offset,
        "new_offset": offset,
        "stats": new_stats
    }

def resequence_student_program_attendances(student_id, program_id, db_path=None):

    sp = query_db(
        "SELECT initial_offset_total, meetings_per_period FROM student_programs WHERE student_id = ? AND program_id = ?",
        (student_id, program_id),
        one=True,
        db_path=db_path
    )
    offset = (sp["initial_offset_total"] or 0) if sp else 0
    mpp = int(sp["meetings_per_period"]) if (sp and sp["meetings_per_period"]) else 8
    if mpp not in (4, 8, 12):
        mpp = 8

    records = query_db(
        """
        SELECT a.id
        FROM attendance a
        JOIN schedules s ON a.schedule_id = s.id
        WHERE a.student_id = ? AND s.program_id = ? AND a.status = 'hadir'
          AND (a.session_status IS NULL OR a.session_status = 'terlaksana')
        ORDER BY a.recorded_at ASC, a.id ASC
        """,
        (student_id, program_id),
        db_path=db_path
    )

    current_cum = offset
    for r in records:
        current_cum += 1
        p_num, m_num, _ = calculate_period_and_meeting(current_cum, mpp)
        execute_db(
            """
            UPDATE attendance
            SET cumulative_meeting = ?, period_number = ?, meeting_number = ?, program_id = ?
            WHERE id = ?
            """,
            (current_cum, p_num, m_num, program_id, r["id"]),
            db_path=db_path
        )

def resequence_student_attendances(student_id, db_path=None):

    student = query_db("SELECT initial_meeting_offset FROM students WHERE id = ?", (student_id,), one=True, db_path=db_path)
    if not student:
        return

    offset = student["initial_meeting_offset"] or 0

    records = query_db(
        """
        SELECT id
        FROM attendance
        WHERE student_id = ? AND status = 'hadir'
          AND (session_status IS NULL OR session_status = 'terlaksana')
        ORDER BY recorded_at ASC, id ASC
        """,
        (student_id,),
        db_path=db_path
    )

    current_cum = offset
    for r in records:
        current_cum += 1
        p_num, m_num, _ = calculate_period_and_meeting(current_cum)
        execute_db(
            """
            UPDATE attendance
            SET cumulative_meeting = ?, period_number = ?, meeting_number = ?
            WHERE id = ?
            """,
            (current_cum, p_num, m_num, r["id"]),
            db_path=db_path
        )

recalculate_cumulative_meetings_for_student_program = resequence_student_program_attendances
recalculate_cumulative_meetings = resequence_student_attendances
