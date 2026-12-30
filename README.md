# SmartMart

Local shop **billing & stock alert** system built with only Flask, HTML, CSS,
JavaScript, and SQLite. Sign in, manage products, bill customers at the counter,
get alerted before shelves run empty, and review sales history.

## Run it

```powershell
python -m pip install flask
python app.py
```

(On Windows you can also double-click `start_smartmart.bat` after installing Flask.)

Open <http://127.0.0.1:5000> on this laptop. The app listens on all network
interfaces (`0.0.0.0`), so an **Android phone or another laptop on the same Wi-Fi**
can open the LAN URL printed in the terminal (for example
`http://10.131.111.34:5000`). Allow Python through Windows Firewall if prompted.

**Demo admin:** `admin` / `SmartMart@123`. The built-in recovery question is
**"What was the name of your first pet?"** with answer **`Bruno`** (case-insensitive).
Both the admin and recovery details are only seeded into an empty database and can
be overridden with environment variables; see
[`docs/requirements.md`](docs/requirements.md).

The SQLite database (`instance/smartmart.db`) is created and seeded with 120 demo
products (20 in each of Groceries, Dairy, Beverages, Snacks, Household and
Personal Care) and 17 sample bills on first run. Delete that file and restart
for a clean demo again.

## What is inside

| Area | What it does |
| ---- | ------------ |
| Login | Shop-photo sign-in with only username and password, hashed password, CSRF protection, forgot-password reset via a security question, logout |
| Dashboard | Store overview with monthly snapshot, today's revenue/bills/average, 7-day sales chart, stock alerts, recent bills/history, top products, inventory by category and payment mix |
| Products | Search/filter inventory, add/edit/delete products, low-stock thresholds |
| New Bill | Opens straight to products and the bill: add items, totals calculate automatically, flat discount, then choose payment — **Cash**, **UPI** (Google Pay / PhonePe, with a UPI QR code on the receipt), **Debit Card** or **Credit Card** — complete bill, printable receipt, automatic stock deduction and Sales History entry |
| Stock Alerts | Low and out-of-stock items, reorder suggestions, quick restock, bell notifications and alert message toasts |
| Sales History | Every completed bill is added automatically; searchable/filterable by Cash, UPI, Debit Card and Credit Card with printable receipts |

## Tests

```powershell
python -m unittest discover -s tests -v
```

Tests use a temporary database and do not touch `instance/smartmart.db`.

## Documentation

- [`AGENTS.md`](AGENTS.md) — contributor / AI-agent guide, conventions and guardrails
- [`docs/requirements.md`](docs/requirements.md) — what you need, configuration, open decisions
- [`docs/architecture.md`](docs/architecture.md) — structure, data model, API, frontend design
- [`docs/coding-style.md`](docs/coding-style.md) — Python, SQL, Jinja, CSS and JS conventions
- [`docs/implementation.md`](docs/implementation.md) — how each feature works, manual test walkthrough, extension guide
- [`docs/plan.md`](docs/plan.md) — completed milestone and roadmap
