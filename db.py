"""SQLite helpers and demo data for SmartMart.

The project intentionally uses only Python's standard library ``sqlite3``
(no ORM, no migration tool). The schema lives in ``schema.sql``.
"""

import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

from flask import current_app, g
from werkzeug.security import generate_password_hash

DEFAULT_ADMIN_USERNAME = "admin"
DEFAULT_ADMIN_PASSWORD = "SmartMart@123"
DEFAULT_ADMIN_NAME = "Kathir"
DEFAULT_ADMIN_SECURITY_QUESTION = "What was the name of your first pet?"
DEFAULT_ADMIN_SECURITY_ANSWER = "Bruno"

# name, sku, category, unit, price, cost, stock, low_stock_threshold
# 20 items in each of the 6 grocery categories (120 products total).
DEMO_PRODUCTS = [
    # ----- Groceries (20) ------------------------------------------------
    ("Basmati Rice 5kg", "SM-RICE-5K", "Groceries", "bag", 520.00, 455.00, 42, 10),
    ("Aashirvaad Atta 5kg", "SM-ATTA-5K", "Groceries", "bag", 285.00, 248.00, 4, 10),
    ("Toor Dal 1kg", "SM-DAL-1K", "Groceries", "pack", 165.00, 142.00, 24, 8),
    ("Fortune Sunflower Oil 1L", "SM-OIL-1L", "Groceries", "bottle", 148.00, 128.00, 8, 10),
    ("Tata Salt 1kg", "SM-SALT-1K", "Groceries", "pack", 28.00, 22.00, 0, 12),
    ("Sugar 1kg", "SM-SUGR-1K", "Groceries", "pack", 46.00, 39.00, 35, 10),
    ("Sona Masoori Rice 5kg", "SM-RICE-SM5", "Groceries", "bag", 390.00, 340.00, 26, 8),
    ("Idli Rice 5kg", "SM-RICE-ID5", "Groceries", "bag", 310.00, 270.00, 22, 8),
    ("Moong Dal 1kg", "SM-DAL-MNG1", "Groceries", "pack", 132.00, 116.00, 28, 8),
    ("Chana Dal 1kg", "SM-DAL-CHN1", "Groceries", "pack", 98.00, 84.00, 32, 8),
    ("Urad Dal 1kg", "SM-DAL-URD1", "Groceries", "pack", 145.00, 126.00, 25, 8),
    ("Rajma 1kg", "SM-RAJ-1K", "Groceries", "pack", 160.00, 140.00, 20, 8),
    ("Chole 1kg", "SM-CHO-1K", "Groceries", "pack", 110.00, 95.00, 24, 8),
    ("Groundnut Oil 1L", "SM-OIL-GN1", "Groceries", "bottle", 210.00, 188.00, 18, 6),
    ("Mustard Oil 1L", "SM-OIL-MS1", "Groceries", "bottle", 175.00, 154.00, 17, 6),
    ("Tamarind 500g", "SM-TAM-500", "Groceries", "pack", 85.00, 72.00, 23, 8),
    ("Turmeric Powder 200g", "SM-TUR-200", "Groceries", "pack", 68.00, 56.00, 30, 10),
    ("Red Chilli Powder 200g", "SM-CHL-200", "Groceries", "pack", 92.00, 78.00, 27, 10),
    ("Coriander Powder 200g", "SM-COR-200", "Groceries", "pack", 55.00, 44.00, 29, 10),
    ("Cumin Seeds 100g", "SM-CUM-100", "Groceries", "pack", 78.00, 65.00, 21, 8),
    # ----- Dairy (20) ----------------------------------------------------
    ("Amul Taaza Milk 1L", "SM-MILK-1L", "Dairy", "packet", 56.00, 50.00, 6, 15),
    ("Amul Butter 100g", "SM-BTR-100", "Dairy", "pack", 62.00, 55.00, 18, 8),
    ("Amul Gold Milk 500ml", "SM-MILK-G500", "Dairy", "packet", 34.00, 30.00, 40, 15),
    ("Nandini Curd 400g", "SM-CURD-400", "Dairy", "cup", 42.00, 36.00, 30, 10),
    ("Amul Cheese Slices 200g", "SM-CHS-200", "Dairy", "pack", 135.00, 118.00, 16, 6),
    ("Britannia Cheese Block 200g", "SM-CHS-BR200", "Dairy", "pack", 145.00, 126.00, 14, 6),
    ("Amul Masti Dahi 400g", "SM-DAHI-400", "Dairy", "cup", 45.00, 38.00, 26, 10),
    ("Milma Paneer 200g", "SM-PAN-200", "Dairy", "pack", 110.00, 95.00, 15, 6),
    ("Amul Fresh Cream 200ml", "SM-CRM-200", "Dairy", "packet", 72.00, 62.00, 19, 8),
    ("Amul Lassi 200ml", "SM-LAS-200", "Dairy", "bottle", 25.00, 21.00, 36, 12),
    ("Amul Kool Badam 180ml", "SM-KOOL-180", "Dairy", "bottle", 22.00, 18.00, 42, 12),
    ("Nandini GoodLife Milk 500ml", "SM-MILK-GL500", "Dairy", "packet", 30.00, 26.00, 38, 15),
    ("Amul Butter Milk 200ml", "SM-BTM-200", "Dairy", "packet", 15.00, 12.00, 50, 15),
    ("Nestle Dahi 400g", "SM-DAHI-N400", "Dairy", "cup", 48.00, 40.00, 24, 10),
    ("Amul Malai Paneer 200g", "SM-PAN-AM200", "Dairy", "pack", 125.00, 108.00, 13, 6),
    ("Heritage Curd 500g", "SM-CURD-H500", "Dairy", "cup", 52.00, 44.00, 22, 10),
    ("Amul Ghee 500ml", "SM-GHEE-500", "Dairy", "jar", 315.00, 282.00, 17, 6),
    ("Nandini Ghee 500ml", "SM-GHEE-N500", "Dairy", "jar", 295.00, 265.00, 15, 6),
    ("Amul Processed Cheese 400g", "SM-CHS-400", "Dairy", "pack", 235.00, 208.00, 12, 5),
    ("Nestle Milkmaid 400g", "SM-MLKMD-400", "Dairy", "tin", 165.00, 146.00, 14, 6),
    # ----- Beverages (20) ------------------------------------------------
    ("Tata Tea Gold 250g", "SM-TEA-250", "Beverages", "pack", 145.00, 126.00, 18, 8),
    ("Nescafe Classic 50g", "SM-COF-50", "Beverages", "jar", 195.00, 170.00, 11, 6),
    ("Red Label Tea 250g", "SM-TEA-RL250", "Beverages", "pack", 125.00, 108.00, 24, 8),
    ("Taj Mahal Tea 250g", "SM-TEA-TM250", "Beverages", "pack", 165.00, 144.00, 16, 8),
    ("Bru Instant Coffee 50g", "SM-COF-BRU50", "Beverages", "jar", 155.00, 136.00, 18, 6),
    ("Bru Filter Coffee 200g", "SM-COF-FLT200", "Beverages", "pack", 185.00, 162.00, 15, 6),
    ("Boost Health Drink 500g", "SM-BST-500", "Beverages", "jar", 285.00, 252.00, 12, 5),
    ("Horlicks Classic 500g", "SM-HRL-500", "Beverages", "jar", 295.00, 260.00, 13, 5),
    ("Bournvita 500g", "SM-BRN-500", "Beverages", "jar", 275.00, 242.00, 11, 5),
    ("Glucon-D Orange 500g", "SM-GLU-500", "Beverages", "jar", 165.00, 146.00, 17, 6),
    ("Coca-Cola 750ml", "SM-COKE-750", "Beverages", "bottle", 45.00, 38.00, 30, 12),
    ("Thums Up 750ml", "SM-THUMPS-750", "Beverages", "bottle", 45.00, 38.00, 28, 12),
    ("Sprite 750ml", "SM-SPRITE-750", "Beverages", "bottle", 45.00, 38.00, 28, 12),
    ("Fanta Orange 750ml", "SM-FANTA-750", "Beverages", "bottle", 45.00, 38.00, 26, 12),
    ("Pepsi 750ml", "SM-PEPSI-750", "Beverages", "bottle", 45.00, 38.00, 27, 12),
    ("7Up 750ml", "SM-7UP-750", "Beverages", "bottle", 45.00, 38.00, 25, 12),
    ("Tropicana Orange 1L", "SM-TROP-1L", "Beverages", "pack", 115.00, 100.00, 18, 8),
    ("Real Mixed Fruit 1L", "SM-REAL-1L", "Beverages", "pack", 110.00, 96.00, 17, 8),
    ("Bisleri Water 1L", "SM-WAT-1L", "Beverages", "bottle", 20.00, 15.00, 60, 20),
    ("Paper Boat Aam Panna 250ml", "SM-PBR-250", "Beverages", "pack", 35.00, 29.00, 32, 12),
    # ----- Snacks (20) ---------------------------------------------------
    ("Parle-G Biscuits 250g", "SM-PG-250", "Snacks", "pack", 30.00, 24.00, 26, 10),
    ("Maggi Noodles 70g", "SM-MAG-70", "Snacks", "pack", 14.00, 11.50, 48, 12),
    ("Lays Classic Salted 52g", "SM-LAY-52", "Snacks", "pack", 20.00, 16.00, 9, 12),
    ("Britannia Good Day 200g", "SM-GD-200", "Snacks", "pack", 40.00, 34.00, 24, 10),
    ("Britannia Marie Gold 250g", "SM-MG-250", "Snacks", "pack", 35.00, 28.00, 28, 10),
    ("Parle Hide & Seek 200g", "SM-HS-200", "Snacks", "pack", 45.00, 38.00, 22, 10),
    ("Bourbon Cream Biscuits 150g", "SM-BRB-150", "Snacks", "pack", 35.00, 28.00, 25, 10),
    ("Oreo Biscuits 120g", "SM-OREO-120", "Snacks", "pack", 40.00, 34.00, 21, 10),
    ("Krackjack Biscuits 200g", "SM-KJ-200", "Snacks", "pack", 35.00, 28.00, 23, 10),
    ("Kurkure Masala Munch 90g", "SM-KUR-90", "Snacks", "pack", 20.00, 16.00, 30, 12),
    ("Bingo Mad Angles 92g", "SM-BNG-92", "Snacks", "pack", 20.00, 16.00, 27, 12),
    ("Lays Cream & Onion 52g", "SM-LAY-CO52", "Snacks", "pack", 20.00, 16.00, 26, 12),
    ("Lays Tomato Tangy 52g", "SM-LAY-TO52", "Snacks", "pack", 20.00, 16.00, 24, 12),
    ("Haldiram Aloo Bhujia 200g", "SM-HAL-200", "Snacks", "pack", 55.00, 46.00, 19, 8),
    ("Haldiram Khatta Meetha 200g", "SM-HAL-KM200", "Snacks", "pack", 55.00, 46.00, 18, 8),
    ("MTR Rava Idli Mix 500g", "SM-MTR-RAVA500", "Snacks", "pack", 110.00, 96.00, 15, 6),
    ("MTR Poha Mix 160g", "SM-MTR-POHA160", "Snacks", "pack", 55.00, 46.00, 20, 8),
    ("Top Ramen Masala 70g", "SM-TOPRAM-70", "Snacks", "pack", 15.00, 12.00, 44, 12),
    ("Yippee Magic Masala 70g", "SM-YIP-70", "Snacks", "pack", 15.00, 12.00, 42, 12),
    ("Good Day Cashew 200g", "SM-GD-C200", "Snacks", "pack", 45.00, 38.00, 22, 10),
    # ----- Household (20) ------------------------------------------------
    ("Surf Excel Easy Wash 1kg", "SM-SRF-1K", "Household", "pack", 135.00, 116.00, 14, 8),
    ("Ariel Matic Detergent 1kg", "SM-ARI-1K", "Household", "pack", 240.00, 212.00, 16, 6),
    ("Tide Plus Detergent 1kg", "SM-TIDE-1K", "Household", "pack", 125.00, 108.00, 20, 8),
    ("Rin Advanced 1kg", "SM-RIN-1K", "Household", "pack", 110.00, 95.00, 22, 8),
    ("Vim Dishwash Bar 300g", "SM-VIM-BAR300", "Household", "pack", 30.00, 24.00, 35, 12),
    ("Vim Dishwash Liquid 500ml", "SM-VIM-LIQ500", "Household", "bottle", 115.00, 100.00, 18, 6),
    ("Pril Dishwash Liquid 500ml", "SM-PRIL-500", "Household", "bottle", 105.00, 90.00, 16, 6),
    ("Colin Glass Cleaner 500ml", "SM-COLIN-500", "Household", "bottle", 95.00, 82.00, 17, 6),
    ("Harpic Toilet Cleaner 500ml", "SM-HARPIC-500", "Household", "bottle", 98.00, 84.00, 19, 6),
    ("Lizol Floor Cleaner 1L", "SM-LIZOL-1L", "Household", "bottle", 195.00, 172.00, 15, 5),
    ("Domex Toilet Cleaner 1L", "SM-DOMEX-1L", "Household", "bottle", 185.00, 162.00, 14, 5),
    ("Good Knight Refill 45ml", "SM-GK-45", "Household", "pack", 78.00, 66.00, 28, 10),
    ("All Out Refill 60ml", "SM-ALLOUT-60", "Household", "pack", 82.00, 70.00, 24, 10),
    ("Hit Cockroach Spray 400ml", "SM-HIT-400", "Household", "can", 225.00, 200.00, 12, 5),
    ("Odonil Room Freshener 50g", "SM-ODO-50", "Household", "pack", 65.00, 55.00, 26, 10),
    ("Garbage Bags 30 pcs", "SM-GBAG-30", "Household", "pack", 75.00, 63.00, 30, 10),
    ("Scotch Brite Scrub Pad 3 pcs", "SM-SCRUB-3", "Household", "pack", 48.00, 40.00, 32, 12),
    ("Mop Refill 1 pc", "SM-MOP-1", "Household", "pcs", 120.00, 102.00, 15, 6),
    ("Broom 1 pc", "SM-BROOM-1", "Household", "pcs", 150.00, 128.00, 12, 5),
    ("Camphor Pack 100g", "SM-CAMP-100", "Household", "pack", 60.00, 50.00, 25, 10),
    # ----- Personal Care (20) --------------------------------------------
    ("Colgate Strong Teeth 100g", "SM-COL-100", "Personal Care", "tube", 55.00, 46.00, 9, 5),
    ("Dettol Handwash 200ml", "SM-DET-200", "Personal Care", "bottle", 99.00, 82.00, 12, 6),
    ("Colgate MaxFresh 150g", "SM-COL-MF150", "Personal Care", "tube", 95.00, 82.00, 16, 6),
    ("Pepsodent Germi Check 100g", "SM-PEP-100", "Personal Care", "tube", 52.00, 44.00, 22, 8),
    ("Close Up Ever Fresh 80g", "SM-CLOSE-80", "Personal Care", "tube", 48.00, 40.00, 20, 8),
    ("Dabur Red Paste 100g", "SM-DABUR-100", "Personal Care", "tube", 50.00, 42.00, 21, 8),
    ("Dove Shampoo 180ml", "SM-DOVE-180", "Personal Care", "bottle", 185.00, 162.00, 14, 5),
    ("Clinic Plus Shampoo 175ml", "SM-CLINIC-175", "Personal Care", "bottle", 95.00, 82.00, 18, 6),
    ("Head & Shoulders 180ml", "SM-HS-180", "Personal Care", "bottle", 215.00, 188.00, 12, 5),
    ("Santoor Soap 75g", "SM-SANTOOR-75", "Personal Care", "bar", 42.00, 36.00, 36, 12),
    ("Mysore Sandal Soap 150g", "SM-MYSORE-150", "Personal Care", "bar", 68.00, 58.00, 24, 10),
    ("Dove Cream Bar 100g", "SM-DOVE-BAR100", "Personal Care", "bar", 65.00, 56.00, 22, 10),
    ("Lifebuoy Soap 125g", "SM-LIFE-125", "Personal Care", "bar", 38.00, 32.00, 40, 12),
    ("Nivea Body Lotion 200ml", "SM-NIVEA-200", "Personal Care", "bottle", 235.00, 208.00, 13, 5),
    ("Lakme Face Wash 100g", "SM-LAKME-100", "Personal Care", "tube", 165.00, 146.00, 16, 6),
    ("Gillette Mach3 Razor", "SM-GILL-1", "Personal Care", "pcs", 235.00, 208.00, 14, 5),
    ("Old Spice Deodorant 150ml", "SM-OS-150", "Personal Care", "can", 225.00, 200.00, 12, 5),
    ("Fogg Scent 120ml", "SM-FOGG-120", "Personal Care", "can", 245.00, 216.00, 11, 5),
    ("Whisper Ultra 7 pcs", "SM-WHIS-7", "Personal Care", "pack", 95.00, 82.00, 25, 8),
    ("Stayfree Advance 8 pcs", "SM-STAY-8", "Personal Care", "pack", 88.00, 76.00, 23, 8),
]

# Historical bills used to make the dashboard meaningful on a fresh install.
# (days_ago, hour, minute, customer, payment, [(sku, quantity)], discount)
DEMO_SALES = [
    (6, 10, 15, "Walk-in Customer", "Cash", [("SM-RICE-5K", 1), ("SM-DAL-1K", 1), ("SM-SALT-1K", 2)], 0),
    (6, 18, 40, "Meena R.", "UPI", [("SM-MILK-1L", 2), ("SM-PG-250", 2), ("SM-TEA-250", 1)], 10),
    (5, 11, 5, "Walk-in Customer", "Cash", [("SM-MAG-70", 6), ("SM-LAY-52", 2)], 0),
    (5, 19, 20, "Suresh K.", "UPI", [("SM-OIL-1L", 2), ("SM-ATTA-5K", 1), ("SM-SUGR-1K", 1)], 15),
    (4, 9, 50, "Walk-in Customer", "Cash", [("SM-MILK-1L", 3), ("SM-BTR-100", 1)], 0),
    (4, 13, 30, "Lakshmi S.", "Credit Card", [("SM-RICE-5K", 2), ("SM-DAL-1K", 2), ("SM-SRF-1K", 1)], 50),
    (4, 20, 10, "Walk-in Customer", "UPI", [("SM-COF-50", 1), ("SM-TEA-250", 1), ("SM-PG-250", 3)], 0),
    (3, 17, 45, "Walk-in Customer", "Cash", [("SM-COL-100", 2), ("SM-DET-200", 1), ("SM-SALT-1K", 1)], 0),
    (3, 20, 5, "Ramesh V.", "UPI", [("SM-ATTA-5K", 1), ("SM-OIL-1L", 1), ("SM-MILK-1L", 2), ("SM-MAG-70", 4)], 20),
    (2, 10, 40, "Walk-in Customer", "Cash", [("SM-SUGR-1K", 2), ("SM-TEA-250", 1)], 0),
    (2, 16, 15, "Priya M.", "UPI", [("SM-RICE-5K", 1), ("SM-SRF-1K", 1), ("SM-DET-200", 1), ("SM-BTR-100", 2)], 0),
    (1, 9, 30, "Walk-in Customer", "Cash", [("SM-MILK-1L", 2), ("SM-PG-250", 1), ("SM-MAG-70", 3)], 0),
    (1, 12, 10, "Arun T.", "Debit Card", [("SM-OIL-1L", 1), ("SM-RICE-5K", 1), ("SM-COF-50", 1)], 25),
    (1, 19, 55, "Walk-in Customer", "UPI", [("SM-DAL-1K", 2), ("SM-COL-100", 1), ("SM-LAY-52", 2), ("SM-SUGR-1K", 1)], 0),
    (0, 9, 20, "Walk-in Customer", "Cash", [("SM-MILK-1L", 1), ("SM-PG-250", 2), ("SM-MAG-70", 2)], 0),
    (0, 11, 45, "Kavitha N.", "UPI", [("SM-RICE-5K", 1), ("SM-DAL-1K", 2), ("SM-OIL-1L", 1), ("SM-SALT-1K", 1)], 30),
    (0, 13, 5, "Walk-in Customer", "UPI", [("SM-TEA-250", 1), ("SM-BTR-100", 1), ("SM-DET-200", 1)], 0),
]


def get_db() -> sqlite3.Connection:
    """Return one SQLite connection per request."""
    if "db" not in g:
        g.db = sqlite3.connect(current_app.config["DATABASE"])
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


def close_db(_error=None) -> None:
    db = g.pop("db", None)
    if db is not None:
        db.close()


def normalize_security_answer(value: str) -> str:
    """Security answers are compared ignoring case and extra whitespace."""
    return " ".join(str(value or "").strip().lower().split())


def _security_defaults() -> tuple[str, str]:
    question = (current_app.config.get("ADMIN_SECURITY_QUESTION") or DEFAULT_ADMIN_SECURITY_QUESTION).strip()
    answer = current_app.config.get("ADMIN_SECURITY_ANSWER") or DEFAULT_ADMIN_SECURITY_ANSWER
    return question, normalize_security_answer(answer)


def init_db() -> None:
    """Create tables if missing and seed demo data on an empty database."""
    db = get_db()
    schema_path = Path(current_app.root_path) / "schema.sql"
    db.executescript(schema_path.read_text(encoding="utf-8"))
    _ensure_schema_updates(db)
    _seed_admin(db)
    _seed_products_and_sales(db)
    db.commit()


def _ensure_schema_updates(db: sqlite3.Connection) -> None:
    """Add columns introduced after the first release to an existing database."""
    user_columns = {row["name"] for row in db.execute("PRAGMA table_info(users)").fetchall()}
    if "security_question" not in user_columns:
        db.execute("ALTER TABLE users ADD COLUMN security_question TEXT NOT NULL DEFAULT ''")
    if "security_answer_hash" not in user_columns:
        db.execute("ALTER TABLE users ADD COLUMN security_answer_hash TEXT NOT NULL DEFAULT ''")

    sale_columns = {row["name"] for row in db.execute("PRAGMA table_info(sales)").fetchall()}
    if "billing_mode" not in sale_columns:
        db.execute("ALTER TABLE sales ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'cash'")
    db.commit()
    _migrate_sales_billing_mode(db)

    # Split the old generic "Card" payment label into the current card options.
    db.execute("UPDATE sales SET payment_method = 'Credit Card' WHERE payment_method = 'Card'")

    # Keep existing installs on the current default owner name ("Kathir").
    configured_name = (current_app.config.get("ADMIN_NAME") or DEFAULT_ADMIN_NAME).strip() or DEFAULT_ADMIN_NAME
    db.execute(
        "UPDATE users SET full_name = ? WHERE full_name = ?",
        (configured_name, "Aarav Kumar"),
    )

    # Older databases have no recovery question; backfill the configured default
    # so the seeded admin can use the forgot-password flow right away.
    question, answer = _security_defaults()
    missing = db.execute(
        "SELECT id FROM users WHERE security_question = '' OR security_answer_hash = ''"
    ).fetchall()
    for row in missing:
        db.execute(
            "UPDATE users SET security_question = ?, security_answer_hash = ? WHERE id = ?",
            (question, generate_password_hash(answer), row["id"]),
        )


def _migrate_sales_billing_mode(db: sqlite3.Connection) -> None:
    """Rebuild older ``sales`` tables whose CHECK only allowed cash/scanner.

    SQLite cannot alter a CHECK constraint in place, so the table is copied
    into a new one with ``cash``/``qr`` allowed. Any legacy ``scanner`` rows are
    mapped to ``qr``. Foreign keys are disabled for the swap so ``sale_items``
    rows are never cascade-deleted.
    """
    row = db.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sales'"
    ).fetchone()
    if row is None:
        return
    table_sql = row["sql"] or ""
    if "scanner" not in table_sql and "'qr'" in table_sql:
        return

    db.commit()
    db.execute("PRAGMA foreign_keys = OFF")
    try:
        db.execute("BEGIN")
        db.execute(
            """CREATE TABLE sales_new (
                   id             INTEGER PRIMARY KEY AUTOINCREMENT,
                   invoice_no     TEXT NOT NULL UNIQUE,
                   customer_name  TEXT NOT NULL DEFAULT 'Walk-in Customer',
                   payment_method TEXT NOT NULL DEFAULT 'Cash',
                   billing_mode   TEXT NOT NULL DEFAULT 'cash' CHECK (billing_mode IN ('cash', 'qr')),
                   subtotal       REAL NOT NULL CHECK (subtotal >= 0),
                   discount       REAL NOT NULL DEFAULT 0 CHECK (discount >= 0),
                   total          REAL NOT NULL CHECK (total >= 0),
                   created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
                   created_at     TEXT NOT NULL
               )"""
        )
        db.execute(
            """INSERT INTO sales_new
               (id, invoice_no, customer_name, payment_method, billing_mode,
                subtotal, discount, total, created_by, created_at)
               SELECT id, invoice_no, customer_name, payment_method,
                      CASE WHEN billing_mode = 'scanner' THEN 'qr' ELSE billing_mode END,
                      subtotal, discount, total, created_by, created_at
               FROM sales"""
        )
        db.execute("DROP TABLE sales")
        db.execute("ALTER TABLE sales_new RENAME TO sales")
        db.execute("CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales (created_at)")
        db.commit()
    except sqlite3.Error:
        db.rollback()
        raise
    finally:
        db.execute("PRAGMA foreign_keys = ON")


def _seed_admin(db: sqlite3.Connection) -> None:
    if db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
        return

    username = current_app.config.get("ADMIN_USERNAME") or DEFAULT_ADMIN_USERNAME
    password = current_app.config.get("ADMIN_PASSWORD") or DEFAULT_ADMIN_PASSWORD
    full_name = current_app.config.get("ADMIN_NAME") or DEFAULT_ADMIN_NAME
    question, answer = _security_defaults()

    db.execute(
        """INSERT INTO users
           (username, full_name, password_hash, security_question, security_answer_hash, role, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            username,
            full_name,
            generate_password_hash(password),
            question,
            generate_password_hash(answer),
            "admin",
            _timestamp(),
        ),
    )


def _seed_products_and_sales(db: sqlite3.Connection) -> None:
    fresh = not db.execute("SELECT 1 FROM products LIMIT 1").fetchone()
    now = datetime.now()
    stamp = now.strftime("%Y-%m-%d %H:%M:%S")
    # Fresh installs get the full demo catalogue; existing installs only get
    # demo SKUs they do not have yet (never overwriting shopkeeper edits).
    for name, sku, category, unit, price, cost, stock, threshold in DEMO_PRODUCTS:
        db.execute(
            """INSERT OR IGNORE INTO products
               (name, sku, category, unit, price, cost, stock, low_stock_threshold, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (name, sku, category, unit, price, cost, stock, threshold, stamp, stamp),
        )

    if not fresh:
        return

    product_rows = {
        row["sku"]: row
        for row in db.execute("SELECT id, sku, name, price FROM products").fetchall()
    }
    admin = db.execute("SELECT id FROM users ORDER BY id LIMIT 1").fetchone()
    next_id = (db.execute("SELECT COALESCE(MAX(id), 0) FROM sales").fetchone()[0]) + 1

    # Today's demo bills are placed a few minutes before "now" so they never
    # appear in the future and a newly created bill is always the latest one.
    elapsed_today = (now - now.replace(hour=0, minute=0, second=0, microsecond=0)).total_seconds()
    today_slot = 0
    today_bill_count = sum(1 for sale in DEMO_SALES if sale[0] == 0)

    for days_ago, hour, minute, customer, payment, lines, discount in DEMO_SALES:
        if days_ago == 0:
            if elapsed_today > 3600:
                created = now - timedelta(minutes=5 + 15 * (today_bill_count - 1 - today_slot))
            else:
                created = now - timedelta(seconds=3 * (today_bill_count - today_slot))
            today_slot += 1
        else:
            created = (now - timedelta(days=days_ago)).replace(
                hour=hour, minute=minute, second=0, microsecond=0
            )
        items = []
        subtotal = 0.0
        for sku, quantity in lines:
            product = product_rows[sku]
            line_total = round(product["price"] * quantity, 2)
            subtotal = round(subtotal + line_total, 2)
            items.append((product["id"], product["name"], quantity, product["price"], line_total))

        total = round(subtotal - min(discount, subtotal), 2)
        invoice_no = f"INV-{created:%Y%m%d}-{next_id:04d}"
        cursor = db.execute(
            """INSERT INTO sales
               (invoice_no, customer_name, payment_method, subtotal, discount, total, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                invoice_no,
                customer,
                payment,
                subtotal,
                min(discount, subtotal),
                total,
                admin["id"] if admin else None,
                created.strftime("%Y-%m-%d %H:%M:%S"),
            ),
        )
        sale_id = cursor.lastrowid
        db.executemany(
            """INSERT INTO sale_items
               (sale_id, product_id, product_name, quantity, unit_price, line_total)
               VALUES (?, ?, ?, ?, ?, ?)""",
            [(sale_id, *item) for item in items],
        )
        next_id += 1


def _timestamp() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
