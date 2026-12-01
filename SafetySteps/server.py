#!/usr/bin/env python3
"""SafetySteps multi-student backend server with SQLite persistence."""

from __future__ import annotations

import hashlib
import http.server
import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("DB_PATH", str(BASE_DIR / "safetysteps.db")))
HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8080"))

DEFAULT_STUDENT_CONTACTS = [
    ("Campus Security Dispatch", "24/7 Campus Patrol & Escort", "555-0199", "Campus", 1, "#e11d48"),
    ("National Emergency Services", "Police, Fire & Ambulance", "112 / 911", "Emergency", 1, "#dc2626"),
    ("Student Health & Medical Clinic", "On-Campus Triage & First Aid", "555-0142", "Medical", 0, "#0891b2"),
    ("Student Counseling & Crisis Line", "Confidential 24/7 Mental Health Support", "555-0188", "Support", 0, "#7c3aed"),
]


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    if salt is None:
        salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000).hex()
    return digest, salt


def seed_default_contacts(conn: sqlite3.Connection, student_db_id: int) -> None:
    now = utc_now()
    for name, role, phone, category, priority, color in DEFAULT_STUDENT_CONTACTS:
        conn.execute(
            """
            INSERT INTO contacts (student_id, name, role, phone, category, priority, color, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (student_db_id, name, role, phone, category, priority, color, now),
        )


def init_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS students (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                student_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS contacts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                role TEXT NOT NULL,
                phone TEXT NOT NULL,
                category TEXT NOT NULL,
                priority INTEGER NOT NULL DEFAULT 0,
                color TEXT NOT NULL DEFAULT '#2563eb',
                created_at TEXT NOT NULL,
                FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS tip_progress (
                student_id INTEGER NOT NULL,
                tip_id TEXT NOT NULL,
                reviewed_at TEXT NOT NULL,
                PRIMARY KEY (student_id, tip_id),
                FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS quiz_results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id INTEGER NOT NULL,
                score INTEGER NOT NULL,
                total INTEGER NOT NULL,
                percent INTEGER NOT NULL,
                rank TEXT NOT NULL,
                message TEXT NOT NULL,
                answers_json TEXT NOT NULL,
                taken_at TEXT NOT NULL,
                FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS location_checkins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id INTEGER NOT NULL,
                zone TEXT NOT NULL,
                lat TEXT NOT NULL,
                lng TEXT NOT NULL,
                checked_in_at TEXT NOT NULL,
                FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS sos_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id INTEGER NOT NULL,
                scenario TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
            );
            """
        )

        count = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]
        if count == 0:
            pw_hash, salt = hash_password("student123")
            cur = conn.execute(
                """
                INSERT INTO students (student_code, full_name, email, password_hash, salt, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                ("STU001", "Maya Lin (Demo)", "maya@campus.edu", pw_hash, salt, utc_now()),
            )
            seed_default_contacts(conn, cur.lastrowid)


def fetch_student_bundle(conn: sqlite3.Connection, student_row: sqlite3.Row) -> dict:
    sid = student_row["id"]
    contacts = [
        {
            "id": str(r["id"]),
            "name": r["name"],
            "role": r["role"],
            "phone": r["phone"],
            "category": r["category"],
            "priority": bool(r["priority"]),
            "color": r["color"],
        }
        for r in conn.execute(
            "SELECT id, name, role, phone, category, priority, color FROM contacts WHERE student_id = ? ORDER BY priority DESC, id DESC",
            (sid,),
        ).fetchall()
    ]

    reviewed_tips = [
        r["tip_id"]
        for r in conn.execute("SELECT tip_id FROM tip_progress WHERE student_id = ?", (sid,)).fetchall()
    ]

    quiz_row = conn.execute(
        "SELECT score, total, percent, rank, message, answers_json, taken_at FROM quiz_results WHERE student_id = ? ORDER BY id DESC LIMIT 1",
        (sid,),
    ).fetchone()
    quiz_result = None
    if quiz_row:
        quiz_result = {
            "score": quiz_row["score"],
            "total": quiz_row["total"],
            "percent": quiz_row["percent"],
            "rank": quiz_row["rank"],
            "message": quiz_row["message"],
            "answers": json.loads(quiz_row["answers_json"]),
            "takenAt": quiz_row["taken_at"],
        }

    loc_row = conn.execute(
        "SELECT zone, lat, lng, checked_in_at FROM location_checkins WHERE student_id = ? ORDER BY id DESC LIMIT 1",
        (sid,),
    ).fetchone()
    location_checkin = None
    if loc_row:
        location_checkin = {
            "zone": loc_row["zone"],
            "lat": loc_row["lat"],
            "lng": loc_row["lng"],
            "time": loc_row["checked_in_at"],
        }

    sos_logs = [
        {"scenario": r["scenario"], "createdAt": r["created_at"]}
        for r in conn.execute(
            "SELECT scenario, created_at FROM sos_logs WHERE student_id = ? ORDER BY id DESC LIMIT 5",
            (sid,),
        ).fetchall()
    ]

    return {
        "student": {
            "id": sid,
            "studentCode": student_row["student_code"],
            "fullName": student_row["full_name"],
            "email": student_row["email"],
        },
        "contacts": contacts,
        "reviewedTips": reviewed_tips,
        "quizResult": quiz_result,
        "locationCheckin": location_checkin,
        "sosLogs": sos_logs,
    }


class SafetyHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def read_json_body(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            return json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None

    def get_authenticated_student(self, conn: sqlite3.Connection) -> sqlite3.Row | None:
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return None
        token = auth[7:].strip()
        if not token:
            return None
        return conn.execute(
            """
            SELECT st.* FROM sessions se
            JOIN students st ON st.id = se.student_id
            WHERE se.token = ?
            """,
            (token,),
        ).fetchone()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/me":
            with get_db() as conn:
                student = self.get_authenticated_student(conn)
                if not student:
                    self.send_json(401, {"error": "Not signed in"})
                    return
                self.send_json(200, fetch_student_bundle(conn, student))
            return

        if parsed.path == "/api/health":
            with get_db() as conn:
                total_students = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]
            self.send_json(200, {"status": "ok", "studentsCount": total_students})
            return

        if parsed.path == "/":
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        body = self.read_json_body()
        if body is None:
            self.send_json(400, {"error": "Invalid JSON body"})
            return

        if parsed.path == "/api/register":
            student_code = str(body.get("studentCode", "")).strip()
            full_name = str(body.get("fullName", "")).strip()
            email = str(body.get("email", "")).strip()
            password = str(body.get("password", ""))
            if not student_code or not full_name or not email or len(password) < 4:
                self.send_json(400, {"error": "All fields are required (password min 4 characters)."})
                return

            pw_hash, salt = hash_password(password)
            now = utc_now()
            try:
                with get_db() as conn:
                    cur = conn.execute(
                        """
                        INSERT INTO students (student_code, full_name, email, password_hash, salt, created_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (student_code, full_name, email, pw_hash, salt, now),
                    )
                    sid = cur.lastrowid
                    seed_default_contacts(conn, sid)
                    token = secrets.token_urlsafe(32)
                    conn.execute("INSERT INTO sessions (token, student_id, created_at) VALUES (?, ?, ?)", (token, sid, now))
                    student = conn.execute("SELECT * FROM students WHERE id = ?", (sid,)).fetchone()
                    bundle = fetch_student_bundle(conn, student)
                    bundle["token"] = token
                self.send_json(201, bundle)
            except sqlite3.IntegrityError:
                self.send_json(409, {"error": "Student ID or email is already registered."})
            return

        if parsed.path == "/api/login":
            identifier = str(body.get("identifier", "")).strip()
            password = str(body.get("password", ""))
            if not identifier or not password:
                self.send_json(400, {"error": "Student ID / email and password are required."})
                return

            with get_db() as conn:
                student = conn.execute(
                    "SELECT * FROM students WHERE student_code = ? OR email = ?",
                    (identifier, identifier),
                ).fetchone()
                if not student:
                    self.send_json(401, {"error": "Invalid student ID/email or password."})
                    return
                candidate_hash, _ = hash_password(password, student["salt"])
                if not secrets.compare_digest(candidate_hash, student["password_hash"]):
                    self.send_json(401, {"error": "Invalid student ID/email or password."})
                    return
                token = secrets.token_urlsafe(32)
                conn.execute("INSERT INTO sessions (token, student_id, created_at) VALUES (?, ?, ?)", (token, student["id"], utc_now()))
                bundle = fetch_student_bundle(conn, student)
                bundle["token"] = token
                self.send_json(200, bundle)
            return

        if parsed.path == "/api/logout":
            auth = self.headers.get("Authorization", "")
            if auth.startswith("Bearer "):
                token = auth[7:].strip()
                with get_db() as conn:
                    conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
            self.send_json(200, {"ok": True})
            return

        # Authenticated per-student write endpoints
        with get_db() as conn:
            student = self.get_authenticated_student(conn)
            if not student:
                self.send_json(401, {"error": "Please sign in as a student first."})
                return
            sid = student["id"]

            if parsed.path == "/api/contacts":
                name = str(body.get("name", "")).strip()
                role = str(body.get("role", "")).strip()
                phone = str(body.get("phone", "")).strip()
                category = str(body.get("category", "Family")).strip() or "Family"
                priority = 1 if body.get("priority") else 0
                color = str(body.get("color", "#2563eb"))
                if not name or not role or not phone:
                    self.send_json(400, {"error": "Name, role, and phone are required."})
                    return
                conn.execute(
                    """
                    INSERT INTO contacts (student_id, name, role, phone, category, priority, color, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (sid, name, role, phone, category, priority, color, utc_now()),
                )
                self.send_json(201, fetch_student_bundle(conn, student))
                return

            if parsed.path == "/api/tips/toggle":
                tip_id = str(body.get("tipId", "")).strip()
                if not tip_id:
                    self.send_json(400, {"error": "tipId is required."})
                    return
                existing = conn.execute(
                    "SELECT 1 FROM tip_progress WHERE student_id = ? AND tip_id = ?",
                    (sid, tip_id),
                ).fetchone()
                if existing:
                    conn.execute("DELETE FROM tip_progress WHERE student_id = ? AND tip_id = ?", (sid, tip_id))
                else:
                    conn.execute(
                        "INSERT INTO tip_progress (student_id, tip_id, reviewed_at) VALUES (?, ?, ?)",
                        (sid, tip_id, utc_now()),
                    )
                self.send_json(200, fetch_student_bundle(conn, student))
                return

            if parsed.path == "/api/quiz":
                score = int(body.get("score", 0))
                total = int(body.get("total", 6))
                percent = int(body.get("percent", 0))
                rank = str(body.get("rank", "Student"))
                message = str(body.get("message", ""))
                answers = body.get("answers", [])
                conn.execute(
                    """
                    INSERT INTO quiz_results (student_id, score, total, percent, rank, message, answers_json, taken_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (sid, score, total, percent, rank, message, json.dumps(answers), utc_now()),
                )
                self.send_json(201, fetch_student_bundle(conn, student))
                return

            if parsed.path == "/api/location":
                zone = str(body.get("zone", "")).strip()
                lat = str(body.get("lat", "")).strip()
                lng = str(body.get("lng", "")).strip()
                if not zone or not lat or not lng:
                    self.send_json(400, {"error": "zone, lat, and lng are required."})
                    return
                conn.execute(
                    """
                    INSERT INTO location_checkins (student_id, zone, lat, lng, checked_in_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (sid, zone, lat, lng, utc_now()),
                )
                self.send_json(201, fetch_student_bundle(conn, student))
                return

            if parsed.path == "/api/sos":
                scenario = str(body.get("scenario", "Campus Threat")).strip()
                conn.execute(
                    "INSERT INTO sos_logs (student_id, scenario, created_at) VALUES (?, ?, ?)",
                    (sid, scenario, utc_now()),
                )
                self.send_json(201, fetch_student_bundle(conn, student))
                return

        self.send_json(404, {"error": "Unknown endpoint"})

    def do_PATCH(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/contacts/") and parsed.path.endswith("/toggle"):
            contact_id = parsed.path[len("/api/contacts/") : -len("/toggle")].strip("/")
            with get_db() as conn:
                student = self.get_authenticated_student(conn)
                if not student:
                    self.send_json(401, {"error": "Not signed in"})
                    return
                row = conn.execute(
                    "SELECT id, priority FROM contacts WHERE id = ? AND student_id = ?",
                    (contact_id, student["id"]),
                ).fetchone()
                if not row:
                    self.send_json(404, {"error": "Contact not found"})
                    return
                conn.execute(
                    "UPDATE contacts SET priority = ? WHERE id = ? AND student_id = ?",
                    (0 if row["priority"] else 1, contact_id, student["id"]),
                )
                self.send_json(200, fetch_student_bundle(conn, student))
            return
        self.send_json(404, {"error": "Unknown endpoint"})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/contacts/"):
            contact_id = parsed.path[len("/api/contacts/") :].strip("/")
            with get_db() as conn:
                student = self.get_authenticated_student(conn)
                if not student:
                    self.send_json(401, {"error": "Not signed in"})
                    return
                conn.execute("DELETE FROM contacts WHERE id = ? AND student_id = ?", (contact_id, student["id"]))
                self.send_json(200, fetch_student_bundle(conn, student))
            return
        self.send_json(404, {"error": "Unknown endpoint"})


if __name__ == "__main__":
    init_db()
    server = http.server.ThreadingHTTPServer((HOST, PORT), SafetyHandler)
    print(f"SafetySteps server running on http://localhost:{PORT} (DB: {DB_PATH})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
