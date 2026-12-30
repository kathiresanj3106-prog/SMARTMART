"""SmartMart - local shop billing and stock alert system.

Single Flask application containing page routes and JSON APIs. Business logic
is intentionally kept small and close to the routes; database helpers live in
``db.py`` and the schema in ``schema.sql``.
"""

import hmac
import math
import os
import secrets
import socket
import sqlite3
from datetime import datetime, timedelta
from functools import wraps
from pathlib import Path

from flask import (
    Flask,
    flash,
    g,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

from db import (
    DEFAULT_ADMIN_NAME,
    DEFAULT_ADMIN_SECURITY_ANSWER,
    DEFAULT_ADMIN_SECURITY_QUESTION,
    DEFAULT_ADMIN_USERNAME,
    close_db,
    get_db,
    init_db,
    normalize_security_answer,
)

BASE_DIR = Path(__file__).resolve().parent
PAYMENT_METHODS = ("Cash", "UPI", "Debit Card", "Credit Card")
BILLING_MODES = ("cash", "qr")
BILLING_MODE_LABELS = {"cash": "Counter", "qr": "QR Code"}
PASSWORD_MIN_LENGTH = 8
SHOP = {
    "name": "SmartMart",
    "tagline": "Daily Needs & Provisions",
    "address": "12, Market Road, Coimbatore - 641001",
    "phone": "+91 98765 43210",
    "gstin": "33ABCDE1234F1Z5",
    "upi_id": os.environ.get("SMARTMART_UPI_ID") or "smartmart@upi",
}


class ApiError(Exception):
    """An expected error that should be shown to the user as JSON."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


# ---------------------------------------------------------------------------
# Authentication and CSRF helpers
# ---------------------------------------------------------------------------


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.user is None:
            if request.path.startswith("/api/"):
                return jsonify(error="Please sign in to continue."), 401
            return redirect(url_for("login", next=request.full_path.rstrip("?")))
        return view(*args, **kwargs)

    return wrapped


def csrf_protect(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if request.method not in ("GET", "HEAD", "OPTIONS", "TRACE"):
            sent = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token")
            expected = session.get("_csrf_token", "")
            if not sent or not expected or not hmac.compare_digest(str(sent), str(expected)):
                raise ApiError("Your session token is invalid or expired. Refresh the page and try again.")
        return view(*args, **kwargs)

    return wrapped


def get_csrf_token() -> str:
    if "_csrf_token" not in session:
        session["_csrf_token"] = secrets.token_urlsafe(32)
    return session["_csrf_token"]


def safe_next(target: str | None) -> str | None:
    """Only allow relative in-app redirects (never open redirects)."""
    if target and target.startswith("/") and not target.startswith("//") and "\\" not in target:
        return target
    return None


def _valid_csrf_token(sent: str | None) -> bool:
    expected = session.get("_csrf_token", "")
    return bool(sent and expected and hmac.compare_digest(str(sent), str(expected)))


def _validate_new_password(password: str) -> str | None:
    """Return an error message when a new password is too weak, else None."""
    if len(password) < PASSWORD_MIN_LENGTH:
        return f"New password must be at least {PASSWORD_MIN_LENGTH} characters long."
    if not any(char.isalpha() for char in password) or not any(char.isdigit() for char in password):
        return "New password must include at least one letter and one number."
    return None


# ---------------------------------------------------------------------------
# Request / value helpers
# ---------------------------------------------------------------------------


def _timestamp() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _json_body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Send a valid JSON request body.")
    return data


def _clean_text(value, label: str, max_length: int) -> str:
    if not isinstance(value, str):
        raise ApiError(f"{label} is required.")
    cleaned = " ".join(value.split())
    if not cleaned:
        raise ApiError(f"{label} is required.")
    if len(cleaned) > max_length:
        raise ApiError(f"{label} must be {max_length} characters or fewer.")
    return cleaned


def _parse_number(value, label: str, *, integer: bool = False, minimum=0, maximum=1_000_000):
    if isinstance(value, bool) or value is None or value == "":
        raise ApiError(f"{label} is required.")
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ApiError(f"{label} must be a valid number.") from None
    if not math.isfinite(number):
        raise ApiError(f"{label} must be a valid number.")
    if integer:
        if number != int(number):
            raise ApiError(f"{label} must be a whole number.")
        number = int(number)
    else:
        number = round(number, 2)
    if number < minimum:
        raise ApiError(f"{label} must be at least {minimum}.")
    if number > maximum:
        raise ApiError(f"{label} is too large.")
    return number


# ---------------------------------------------------------------------------
# Serializers
# ---------------------------------------------------------------------------


def serialize_product(row: sqlite3.Row) -> dict:
    stock = row["stock"]
    threshold = row["low_stock_threshold"]
    if stock <= 0:
        status = "out"
    elif stock <= threshold:
        status = "low"
    else:
        status = "ok"

    shortage = max(threshold - stock, 0)
    reorder_target = max(threshold * 2, stock + 1)
    return {
        "id": row["id"],
        "name": row["name"],
        "sku": row["sku"],
        "category": row["category"],
        "unit": row["unit"],
        "price": row["price"],
        "cost": row["cost"],
        "stock": stock,
        "low_stock_threshold": threshold,
        "stock_status": status,
        "shortage": shortage,
        "reorder_target": reorder_target,
        "reorder_quantity": reorder_target - stock,
        "stock_value": round(row["cost"] * stock, 2),
        "updated_at": row["updated_at"],
    }


def serialize_sale(row: sqlite3.Row) -> dict:
    data = {
        "id": row["id"],
        "invoice_no": row["invoice_no"],
        "customer_name": row["customer_name"],
        "payment_method": row["payment_method"],
        "billing_mode": row["billing_mode"],
        "billing_mode_label": BILLING_MODE_LABELS.get(row["billing_mode"], row["billing_mode"]),
        "subtotal": row["subtotal"],
        "discount": row["discount"],
        "total": row["total"],
        "created_at": row["created_at"],
    }
    keys = row.keys()
    if "item_count" in keys:
        data["item_count"] = row["item_count"]
    if "line_count" in keys:
        data["line_count"] = row["line_count"]
    if "created_by_name" in keys:
        data["created_by_name"] = row["created_by_name"]
    return data


# ---------------------------------------------------------------------------
# Inventory queries shared by pages and APIs
# ---------------------------------------------------------------------------


def _fetch_products(db: sqlite3.Connection, where: str = "", params: tuple = ()) -> list[dict]:
    rows = db.execute(
        f"""SELECT * FROM products {where}
            ORDER BY CASE WHEN stock <= low_stock_threshold THEN 0 ELSE 1 END,
                     name COLLATE NOCASE""",
        params,
    ).fetchall()
    return [serialize_product(row) for row in rows]


def _inventory_summary(products: list[dict]) -> dict:
    low_stock = sum(1 for p in products if p["stock_status"] == "low")
    out_of_stock = sum(1 for p in products if p["stock_status"] == "out")
    return {
        "total": len(products),
        "low_stock": low_stock,
        "out_of_stock": out_of_stock,
        "alerts": low_stock + out_of_stock,
        "healthy": len(products) - low_stock - out_of_stock,
        "stock_value": round(sum(p["stock_value"] for p in products), 2),
        "retail_value": round(sum(p["price"] * p["stock"] for p in products), 2),
    }


def _alerts(db: sqlite3.Connection) -> list[dict]:
    return _fetch_products(db, "WHERE stock <= low_stock_threshold")


def _alert_message(product: dict) -> str:
    """Human-readable stock alert used by notifications and toasts."""
    if product["stock_status"] == "out":
        return f"{product['name']} is out of stock — reorder now."
    unit = product["unit"]
    plural = "" if product["stock"] == 1 else "s"
    return (
        f"{product['name']} is running low: only {product['stock']} {unit}{plural} left "
        f"(alert at {product['low_stock_threshold']})."
    )


def _alert_messages(alerts: list[dict]) -> list[str]:
    return [_alert_message(product) for product in alerts]


def _get_product(db: sqlite3.Connection, product_id: int) -> sqlite3.Row:
    row = db.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if row is None:
        raise ApiError("Product not found.", 404)
    return row


def _clean_product_payload(data: dict) -> dict:
    sku = _clean_text(data.get("sku"), "SKU", 40).upper().replace(" ", "-")
    category = _clean_text(data.get("category") or "General", "Category", 50)
    unit = _clean_text(data.get("unit") or "pcs", "Unit", 20)
    return {
        "name": _clean_text(data.get("name"), "Product name", 100),
        "sku": sku,
        "category": category,
        "unit": unit,
        "price": _parse_number(data.get("price"), "Selling price", minimum=0, maximum=1_000_000),
        "cost": _parse_number(data.get("cost", 0), "Cost price", minimum=0, maximum=1_000_000),
        "stock": _parse_number(
            data.get("stock"), "Stock quantity", integer=True, minimum=0, maximum=1_000_000
        ),
        "low_stock_threshold": _parse_number(
            data.get("low_stock_threshold", 10),
            "Low-stock threshold",
            integer=True,
            minimum=0,
            maximum=1_000_000,
        ),
    }


def _sale_detail(db: sqlite3.Connection, sale_id: int) -> dict:
    row = db.execute(
        """SELECT s.*, u.full_name AS created_by_name
           FROM sales s LEFT JOIN users u ON u.id = s.created_by
           WHERE s.id = ?""",
        (sale_id,),
    ).fetchone()
    if row is None:
        raise ApiError("Bill not found.", 404)
    items = db.execute(
        "SELECT id, product_id, product_name, quantity, unit_price, line_total FROM sale_items WHERE sale_id = ? ORDER BY id",
        (sale_id,),
    ).fetchall()
    sale = serialize_sale(row)
    sale["items"] = [dict(item) for item in items]
    return sale


# ---------------------------------------------------------------------------
# Application factory
# ---------------------------------------------------------------------------


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_mapping(
        DATABASE=os.environ.get("SMARTMART_DB") or str(Path(app.instance_path) / "smartmart.db"),
        MAX_CONTENT_LENGTH=1024 * 1024,
        PERMANENT_SESSION_LIFETIME=timedelta(days=7),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        ADMIN_USERNAME=os.environ.get("SMARTMART_ADMIN_USERNAME") or DEFAULT_ADMIN_USERNAME,
        ADMIN_PASSWORD=os.environ.get("SMARTMART_ADMIN_PASSWORD") or "",
        ADMIN_NAME=os.environ.get("SMARTMART_ADMIN_NAME") or DEFAULT_ADMIN_NAME,
        ADMIN_SECURITY_QUESTION=(
            os.environ.get("SMARTMART_ADMIN_SECURITY_QUESTION") or DEFAULT_ADMIN_SECURITY_QUESTION
        ),
        ADMIN_SECURITY_ANSWER=os.environ.get("SMARTMART_ADMIN_SECURITY_ANSWER") or DEFAULT_ADMIN_SECURITY_ANSWER,
        SHOP=SHOP,
        PAYMENT_METHODS=list(PAYMENT_METHODS),
        BILLING_MODES=list(BILLING_MODES),
    )
    if test_config:
        app.config.update(test_config)

    Path(app.instance_path).mkdir(parents=True, exist_ok=True)
    db_dir = Path(app.config["DATABASE"]).expanduser().resolve().parent
    db_dir.mkdir(parents=True, exist_ok=True)

    if not app.config.get("SECRET_KEY"):
        env_secret = os.environ.get("SMARTMART_SECRET_KEY")
        key_file = Path(app.instance_path) / "secret.key"
        if env_secret:
            app.config["SECRET_KEY"] = env_secret
        else:
            if not key_file.exists():
                key_file.write_text(secrets.token_hex(32), encoding="utf-8")
            app.config["SECRET_KEY"] = key_file.read_text(encoding="utf-8").strip()

    app.jinja_env.trim_blocks = True
    app.jinja_env.lstrip_blocks = True

    app.teardown_appcontext(close_db)
    register_request_hooks(app)
    register_error_handlers(app)
    register_page_routes(app)
    register_api_routes(app)

    with app.app_context():
        init_db()

    return app


def register_request_hooks(app: Flask) -> None:
    @app.before_request
    def load_user():
        g.user = None
        user_id = session.get("user_id")
        if user_id is not None:
            g.user = get_db().execute(
                "SELECT id, username, full_name, role FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            if g.user is None:
                session.clear()

    @app.context_processor
    def inject_template_globals():
        return {
            "current_user": g.get("user"),
            "csrf_token": get_csrf_token,
            "shop": app.config["SHOP"],
            "current_year": datetime.now().year,
        }

    @app.after_request
    def add_response_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        if response.mimetype == "text/html" or request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response


def register_error_handlers(app: Flask) -> None:
    @app.errorhandler(ApiError)
    def handle_api_error(error: ApiError):
        return jsonify(error=error.message), error.status

    @app.errorhandler(HTTPException)
    def handle_http_error(error: HTTPException):
        if request.path.startswith("/api/"):
            messages = {
                400: "The request could not be understood.",
                401: "Please sign in to continue.",
                404: "Resource not found.",
                405: "That action is not allowed here.",
                413: "The request is too large.",
            }
            return jsonify(error=messages.get(error.code, error.description)), error.code
        return error.get_response()


# ---------------------------------------------------------------------------
# Page routes
# ---------------------------------------------------------------------------


def register_page_routes(app: Flask) -> None:
    @app.get("/")
    def index():
        return redirect(url_for("dashboard") if g.user else url_for("login"))

    @app.route("/login", methods=["GET", "POST"])
    def login():
        if g.user is not None and request.method == "GET":
            return redirect(url_for("dashboard"))

        error = None
        username = ""
        next_url = request.values.get("next", "")

        if request.method == "POST":
            username = (request.form.get("username") or "").strip()
            password = request.form.get("password") or ""

            if not _valid_csrf_token(request.form.get("csrf_token")):
                error = "Your session expired. Please try signing in again."
            elif not username or not password:
                error = "Enter both your username and password."
            else:
                user = get_db().execute(
                    "SELECT * FROM users WHERE username = ? COLLATE NOCASE", (username,)
                ).fetchone()
                if user is not None and check_password_hash(user["password_hash"], password):
                    session.clear()
                    session["user_id"] = user["id"]
                    session["_csrf_token"] = secrets.token_urlsafe(32)
                    target = safe_next(next_url) or url_for("dashboard")
                    return redirect(target)
                error = "Incorrect username or password. Please try again."

        status = 401 if request.method == "POST" and error else 200
        return (
            render_template("login.html", error=error, username=username, next_url=next_url),
            status,
        )

    @app.route("/forgot-password", methods=["GET", "POST"])
    def forgot_password():
        if g.user is not None and request.method == "GET":
            return redirect(url_for("dashboard"))

        step = "lookup"
        username = ""
        question = ""
        error = None

        if request.method == "POST":
            action = request.form.get("action", "lookup")
            username = (request.form.get("username") or "").strip()

            if not _valid_csrf_token(request.form.get("csrf_token")):
                error = "Your session expired. Please try again."
            elif action == "reset":
                step = "verify"
                user = (
                    get_db()
                    .execute("SELECT * FROM users WHERE username = ? COLLATE NOCASE", (username,))
                    .fetchone()
                    if username
                    else None
                )
                if user is None:
                    step = "lookup"
                    error = "We couldn't find that username. Check the spelling and try again."
                else:
                    question = user["security_question"]
                    answer = normalize_security_answer(request.form.get("answer") or "")
                    new_password = request.form.get("new_password") or ""
                    confirm_password = request.form.get("confirm_password") or ""

                    if not answer:
                        error = "Enter the answer to your security question."
                    elif (
                        not question
                        or not user["security_answer_hash"]
                        or not check_password_hash(user["security_answer_hash"], answer)
                    ):
                        error = "That answer doesn't match our records. Please try again."
                    else:
                        error = _validate_new_password(new_password)
                        if error is None and new_password != confirm_password:
                            error = "The two passwords don't match. Type them again."
                        if error is None:
                            db = get_db()
                            db.execute(
                                "UPDATE users SET password_hash = ? WHERE id = ?",
                                (generate_password_hash(new_password), user["id"]),
                            )
                            db.commit()
                            session.clear()
                            flash("Password reset. Sign in with your new password.", "success")
                            return redirect(url_for("login"))
            else:
                step = "lookup"
                if not username:
                    error = "Enter your username to find your account."
                else:
                    user = get_db().execute(
                        "SELECT id, security_question, security_answer_hash FROM users WHERE username = ? COLLATE NOCASE",
                        (username,),
                    ).fetchone()
                    if user is None:
                        error = "We couldn't find that username. Check the spelling and try again."
                    elif not user["security_question"] or not user["security_answer_hash"]:
                        error = "This account has no recovery question set. Ask the shop owner to reset it."
                    else:
                        step = "verify"
                        question = user["security_question"]

        return render_template(
            "forgot-password.html", step=step, username=username, question=question, error=error
        )

    @app.post("/logout")
    @login_required
    @csrf_protect
    def logout():
        session.clear()
        flash("You have been signed out securely.", "success")
        return redirect(url_for("login"))

    @app.get("/admin")
    @app.get("/admin/dashboard")
    @login_required
    def dashboard():
        return render_template(
            "dashboard.html", active_page="dashboard", page_title="Dashboard", page_script="dashboard.js"
        )

    @app.get("/admin/products")
    @login_required
    def products_page():
        return render_template(
            "products.html",
            active_page="products",
            page_title="Products & Inventory",
            page_script="products.js",
        )

    @app.get("/admin/billing")
    @login_required
    def billing_page():
        return render_template(
            "billing.html",
            active_page="billing",
            page_title="New Bill",
            page_script="billing.js",
        )

    @app.get("/admin/alerts")
    @login_required
    def alerts_page():
        return render_template(
            "alerts.html",
            active_page="alerts",
            page_title="Stock Alerts",
            page_script="alerts.js",
        )

    @app.get("/admin/sales")
    @login_required
    def sales_page():
        return render_template(
            "sales.html",
            active_page="sales",
            page_title="Sales History",
            page_script="sales.js",
        )


# ---------------------------------------------------------------------------
# JSON API routes
# ---------------------------------------------------------------------------


def register_api_routes(app: Flask) -> None:
    # ----- Dashboard ------------------------------------------------------

    @app.get("/api/dashboard")
    @login_required
    def api_dashboard():
        db = get_db()
        now = datetime.now()
        today = now.date()

        products = _fetch_products(db)
        inventory = _inventory_summary(products)

        chart_days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
        week_start = f"{chart_days[0]:%Y-%m-%d} 00:00:00"
        daily = {f"{day:%Y-%m-%d}": {"revenue": 0.0, "bills": 0} for day in chart_days}
        for row in db.execute(
            "SELECT created_at, total FROM sales WHERE created_at >= ?", (week_start,)
        ).fetchall():
            day_key = row["created_at"][:10]
            if day_key in daily:
                daily[day_key]["revenue"] = round(daily[day_key]["revenue"] + row["total"], 2)
                daily[day_key]["bills"] += 1

        today_key = f"{today:%Y-%m-%d}"
        yesterday_key = f"{today - timedelta(days=1):%Y-%m-%d}"
        today_data = daily[today_key]
        yesterday_data = daily.get(yesterday_key, {"revenue": 0.0, "bills": 0})
        change_pct = None
        if yesterday_data["revenue"] > 0:
            change_pct = round(
                (today_data["revenue"] - yesterday_data["revenue"]) / yesterday_data["revenue"] * 100, 1
            )

        month_key = f"{today:%Y-%m}"
        month_row = db.execute(
            "SELECT COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS bills FROM sales WHERE substr(created_at, 1, 7) = ?",
            (month_key,),
        ).fetchone()

        chart = [
            {
                "date": key,
                "label": "Today" if key == today_key else datetime.strptime(key, "%Y-%m-%d").strftime("%a"),
                "revenue": values["revenue"],
                "bills": values["bills"],
                "is_today": key == today_key,
            }
            for key, values in daily.items()
        ]
        week_revenue = round(sum(day["revenue"] for day in chart), 2)
        week_bills = sum(day["bills"] for day in chart)

        recent_sales = []
        for row in db.execute(
            """SELECT s.*,
                      (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id) AS line_count
               FROM sales s
               ORDER BY s.created_at DESC, s.id DESC
               LIMIT 6"""
        ).fetchall():
            sale = serialize_sale(row)
            sale["item_count"] = sale.get("line_count", 0)
            recent_sales.append(sale)

        cutoff = f"{today - timedelta(days=30):%Y-%m-%d} 00:00:00"
        top_products = [
            dict(row)
            for row in db.execute(
                """SELECT si.product_name AS name, SUM(si.quantity) AS units, ROUND(SUM(si.line_total), 2) AS revenue
                   FROM sale_items si JOIN sales s ON s.id = si.sale_id
                   WHERE s.created_at >= ?
                   GROUP BY si.product_name
                   ORDER BY units DESC, revenue DESC
                   LIMIT 5""",
                (cutoff,),
            ).fetchall()
        ]

        payment_rows = db.execute(
            """SELECT payment_method AS method, COUNT(*) AS bills, ROUND(SUM(total), 2) AS revenue
               FROM sales
               WHERE created_at >= ?
               GROUP BY payment_method
               ORDER BY revenue DESC, payment_method""",
            (cutoff,),
        ).fetchall()
        payment_total = round(sum((row["revenue"] or 0) for row in payment_rows), 2)
        payment_mix = [
            {
                "method": row["method"],
                "bills": row["bills"],
                "revenue": round(row["revenue"] or 0, 2),
                "share": round((row["revenue"] or 0) / payment_total * 100, 1) if payment_total else 0,
            }
            for row in payment_rows
        ]

        categories = [
            {
                "category": row["category"],
                "products": row["products"],
                "units": row["units"],
                "stock_value": round(row["stock_value"] or 0, 2),
                "alerts": row["alerts"],
            }
            for row in db.execute(
                """SELECT category,
                          COUNT(*) AS products,
                          COALESCE(SUM(stock), 0) AS units,
                          ROUND(SUM(cost * stock), 2) AS stock_value,
                          SUM(CASE WHEN stock <= low_stock_threshold THEN 1 ELSE 0 END) AS alerts
                   FROM products
                   GROUP BY category
                   ORDER BY category COLLATE NOCASE"""
            ).fetchall()
        ]

        return jsonify(
            {
                "generated_at": now.isoformat(timespec="seconds"),
                "sales": {
                    "today_revenue": today_data["revenue"],
                    "today_bills": today_data["bills"],
                    "yesterday_revenue": yesterday_data["revenue"],
                    "change_pct": change_pct,
                    "week_revenue": week_revenue,
                    "week_bills": week_bills,
                    "month_revenue": round(month_row["revenue"], 2),
                    "month_bills": month_row["bills"],
                    "avg_bill_today": round(today_data["revenue"] / today_data["bills"], 2)
                    if today_data["bills"]
                    else 0,
                },
                "inventory": inventory,
                "chart": chart,
                "alerts": _alerts(db)[:5],
                "recent_sales": recent_sales,
                "top_products": top_products,
                "payment_mix": payment_mix,
                "categories": categories,
            }
        )

    # ----- Products -------------------------------------------------------

    @app.get("/api/products")
    @login_required
    def api_products():
        db = get_db()
        products = _fetch_products(db)
        categories = sorted({product["category"] for product in products}, key=str.lower)
        return jsonify(
            {
                "products": products,
                "categories": categories,
                "summary": _inventory_summary(products),
            }
        )

    @app.post("/api/products")
    @login_required
    @csrf_protect
    def api_create_product():
        db = get_db()
        payload = _clean_product_payload(_json_body())
        now = _timestamp()
        try:
            cursor = db.execute(
                """INSERT INTO products
                   (name, sku, category, unit, price, cost, stock, low_stock_threshold, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    payload["name"],
                    payload["sku"],
                    payload["category"],
                    payload["unit"],
                    payload["price"],
                    payload["cost"],
                    payload["stock"],
                    payload["low_stock_threshold"],
                    now,
                    now,
                ),
            )
            db.commit()
        except sqlite3.IntegrityError:
            db.rollback()
            raise ApiError(f'SKU "{payload["sku"]}" is already used by another product.', 409) from None
        product = serialize_product(_get_product(db, cursor.lastrowid))
        return jsonify(product=product, message="Product added to inventory."), 201

    @app.put("/api/products/<int:product_id>")
    @login_required
    @csrf_protect
    def api_update_product(product_id: int):
        db = get_db()
        existing = dict(_get_product(db, product_id))
        data = _json_body()
        editable = ("name", "sku", "category", "unit", "price", "cost", "stock", "low_stock_threshold")
        for key in editable:
            if key in data:
                existing[key] = data[key]
        payload = _clean_product_payload(existing)
        try:
            db.execute(
                """UPDATE products
                   SET name = ?, sku = ?, category = ?, unit = ?, price = ?, cost = ?,
                       stock = ?, low_stock_threshold = ?, updated_at = ?
                   WHERE id = ?""",
                (
                    payload["name"],
                    payload["sku"],
                    payload["category"],
                    payload["unit"],
                    payload["price"],
                    payload["cost"],
                    payload["stock"],
                    payload["low_stock_threshold"],
                    _timestamp(),
                    product_id,
                ),
            )
            db.commit()
        except sqlite3.IntegrityError:
            db.rollback()
            raise ApiError(f'SKU "{payload["sku"]}" is already used by another product.', 409) from None
        product = serialize_product(_get_product(db, product_id))
        return jsonify(product=product, message="Product updated.")

    @app.delete("/api/products/<int:product_id>")
    @login_required
    @csrf_protect
    def api_delete_product(product_id: int):
        db = get_db()
        _get_product(db, product_id)
        db.execute("DELETE FROM products WHERE id = ?", (product_id,))
        db.commit()
        return jsonify(message="Product deleted.")

    @app.post("/api/products/<int:product_id>/restock")
    @login_required
    @csrf_protect
    def api_restock_product(product_id: int):
        db = get_db()
        _get_product(db, product_id)
        data = _json_body()
        quantity = _parse_number(
            data.get("quantity"), "Restock quantity", integer=True, minimum=1, maximum=1_000_000
        )
        db.execute(
            "UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?",
            (quantity, _timestamp(), product_id),
        )
        db.commit()
        product = serialize_product(_get_product(db, product_id))
        return jsonify(product=product, message=f"Added {quantity} {product['unit']} to {product['name']}.")

    # ----- Stock alerts ---------------------------------------------------

    @app.get("/api/alerts")
    @login_required
    def api_alerts():
        db = get_db()
        alerts = _alerts(db)
        summary = _inventory_summary(_fetch_products(db))
        return jsonify({"alerts": alerts, "summary": summary, "messages": _alert_messages(alerts)})

    # ----- Sales / billing ------------------------------------------------

    @app.get("/api/sales")
    @login_required
    def api_sales():
        db = get_db()
        try:
            limit = int(request.args.get("limit", 100))
        except (TypeError, ValueError):
            limit = 100
        limit = max(1, min(limit, 500))
        sales = [
            serialize_sale(row)
            for row in db.execute(
                """SELECT s.*, u.full_name AS created_by_name,
                          (SELECT COALESCE(SUM(quantity), 0) FROM sale_items WHERE sale_id = s.id) AS item_count,
                          (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id) AS line_count
                   FROM sales s LEFT JOIN users u ON u.id = s.created_by
                   ORDER BY s.created_at DESC, s.id DESC
                   LIMIT ?""",
                (limit,),
            ).fetchall()
        ]
        summary = db.execute(
            "SELECT COUNT(*) AS bills, COALESCE(SUM(total), 0) AS revenue, COALESCE(AVG(total), 0) AS avg_bill FROM sales"
        ).fetchone()
        return jsonify(
            {
                "sales": sales,
                "summary": {
                    "bills": summary["bills"],
                    "revenue": round(summary["revenue"], 2),
                    "avg_bill": round(summary["avg_bill"], 2),
                },
            }
        )

    @app.get("/api/sales/<int:sale_id>")
    @login_required
    def api_sale_detail(sale_id: int):
        return jsonify(sale=_sale_detail(get_db(), sale_id))

    @app.post("/api/sales")
    @login_required
    @csrf_protect
    def api_create_sale():
        db = get_db()
        data = _json_body()

        customer_name = data.get("customer_name") or "Walk-in Customer"
        if not isinstance(customer_name, str):
            raise ApiError("Customer name must be text.")
        customer_name = " ".join(customer_name.split()) or "Walk-in Customer"
        if len(customer_name) > 80:
            raise ApiError("Customer name must be 80 characters or fewer.")

        payment_method = data.get("payment_method") or "Cash"
        if payment_method not in app.config["PAYMENT_METHODS"]:
            raise ApiError("Choose a valid payment method (Cash, UPI, Debit Card or Credit Card).")

        # Billing mode is derived automatically from the payment method chosen
        # at the end of billing: UPI produces a QR receipt, all other methods
        # are counter payments. Clients never need to choose a mode up front.
        billing_mode = "qr" if payment_method == "UPI" else "cash"

        discount = _parse_number(data.get("discount", 0), "Discount", minimum=0, maximum=1_000_000)

        raw_items = data.get("items")
        if not isinstance(raw_items, list) or not raw_items:
            raise ApiError("Add at least one product to the bill.")
        if len(raw_items) > 100:
            raise ApiError("A single bill can contain at most 100 products.")

        merged: dict[int, int] = {}
        for item in raw_items:
            if not isinstance(item, dict):
                raise ApiError("Each bill item must include a product and quantity.")
            product_id = _parse_number(
                item.get("product_id"), "Product", integer=True, minimum=1, maximum=2_147_483_647
            )
            quantity = _parse_number(
                item.get("quantity"), "Quantity", integer=True, minimum=1, maximum=10_000
            )
            merged[product_id] = merged.get(product_id, 0) + quantity
            if merged[product_id] > 10_000:
                raise ApiError("Quantity is too large for a single bill.")

        now = datetime.now()
        stamp = now.strftime("%Y-%m-%d %H:%M:%S")
        try:
            db.execute("BEGIN IMMEDIATE")
            priced_items = []
            subtotal = 0.0
            for product_id, quantity in merged.items():
                product = db.execute(
                    "SELECT id, name, price, stock FROM products WHERE id = ?", (product_id,)
                ).fetchone()
                if product is None:
                    raise ApiError("One of the selected products no longer exists.", 404)
                if product["stock"] < quantity:
                    available = product["stock"]
                    if available <= 0:
                        raise ApiError(f"{product['name']} is out of stock.", 409)
                    raise ApiError(
                        f"Only {available} {('unit' if available == 1 else 'units')} of {product['name']} left in stock.",
                        409,
                    )
                line_total = round(product["price"] * quantity, 2)
                subtotal = round(subtotal + line_total, 2)
                priced_items.append((product, quantity, line_total))

            if discount > subtotal:
                raise ApiError("Discount cannot be more than the bill subtotal.")
            total = round(subtotal - discount, 2)

            next_id = db.execute("SELECT COALESCE(MAX(id), 0) + 1 FROM sales").fetchone()[0]
            invoice_no = f"INV-{now:%Y%m%d}-{next_id:04d}"
            cursor = db.execute(
                """INSERT INTO sales
                   (invoice_no, customer_name, payment_method, billing_mode, subtotal, discount, total, created_by, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    invoice_no,
                    customer_name,
                    payment_method,
                    billing_mode,
                    subtotal,
                    discount,
                    total,
                    g.user["id"],
                    stamp,
                ),
            )
            sale_id = cursor.lastrowid
            for product, quantity, line_total in priced_items:
                db.execute(
                    """INSERT INTO sale_items
                       (sale_id, product_id, product_name, quantity, unit_price, line_total)
                       VALUES (?, ?, ?, ?, ?, ?)""",
                    (sale_id, product["id"], product["name"], quantity, product["price"], line_total),
                )
                db.execute(
                    "UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?",
                    (quantity, stamp, product["id"]),
                )
            db.commit()
        except ApiError:
            db.rollback()
            raise
        except sqlite3.Error:
            db.rollback()
            raise

        sale = _sale_detail(db, sale_id)
        sold_ids = {product_id for product_id in merged}
        stock_alerts = _alert_messages([item for item in _alerts(db) if item["id"] in sold_ids])
        return (
            jsonify(sale=sale, message=f"Bill {sale['invoice_no']} completed.", stock_alerts=stock_alerts),
            201,
        )


app = create_app()


def _lan_urls(port: int) -> list[str]:
    """Best-effort URLs other devices on the same Wi-Fi/LAN can open."""
    addresses: list[str] = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            addresses.append(sock.getsockname()[0])
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and ip not in addresses:
                addresses.append(ip)
    except OSError:
        pass
    return [f"http://{ip}:{port}" for ip in addresses]


if __name__ == "__main__":
    host = os.environ.get("SMARTMART_HOST", "0.0.0.0")
    port = int(os.environ.get("SMARTMART_PORT", "5000"))
    debug = os.environ.get("SMARTMART_DEBUG", "0") == "1"
    print(f"SmartMart is running on this laptop: http://127.0.0.1:{port}", flush=True)
    if host in ("0.0.0.0", "::"):
        for url in _lan_urls(port):
            print(f"  Open on Android phone / other laptop (same Wi-Fi): {url}", flush=True)
    else:
        print(f"  Listening on {host}:{port}", flush=True)
    app.run(debug=debug, host=host, port=port)
