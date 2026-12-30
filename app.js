/* SmartMart shared front-end helpers: API client, formatting, shell UI, dialogs, receipt. */
(function () {
    "use strict";

    const config = window.SMARTMART || { csrfToken: "", shop: {}, user: {} };
    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

    const currency = new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    const numberFormatter = new Intl.NumberFormat("en-IN");
    const dateFormatter = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
    });
    const timeFormatter = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

    function money(value) {
        return currency.format(Number(value) || 0);
    }

    function compactMoney(value) {
        const amount = Number(value) || 0;
        const abs = Math.abs(amount);
        if (abs >= 10000000) return `₹${(amount / 10000000).toFixed(1).replace(/\.0$/, "")}Cr`;
        if (abs >= 100000) return `₹${(amount / 100000).toFixed(1).replace(/\.0$/, "")}L`;
        if (abs >= 1000) return `₹${(amount / 1000).toFixed(1).replace(/\.0$/, "")}k`;
        return `₹${Math.round(amount)}`;
    }

    function formatNumber(value) {
        return numberFormatter.format(Number(value) || 0);
    }

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, (char) => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[char]);
    }

    function icon(name, className = "") {
        return `<svg class="icon${className ? ` ${className}` : ""}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
    }

    function parseDateTime(value) {
        if (!value) return null;
        const date = new Date(String(value).replace(" ", "T"));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function formatDate(value) {
        const date = value instanceof Date ? value : parseDateTime(value);
        return date ? dateFormatter.format(date) : "—";
    }

    function formatDateTime(value) {
        const date = value instanceof Date ? value : parseDateTime(value);
        return date ? dateTimeFormatter.format(date) : "—";
    }

    function formatShortDate(value) {
        const date = value instanceof Date ? value : parseDateTime(value);
        if (!date) return "—";
        return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short" }).format(date);
    }

    function formatTime(value) {
        const date = value instanceof Date ? value : parseDateTime(value);
        return date ? timeFormatter.format(date) : "—";
    }

    function longToday() {
        return new Intl.DateTimeFormat("en-IN", {
            weekday: "short",
            day: "2-digit",
            month: "short",
            year: "numeric"
        }).format(new Date());
    }

    function initials(name) {
        const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return "?";
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function paymentClass(method) {
        const slug = String(method || "cash")
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
        return `payment-${slug || "cash"}`;
    }

    function debounce(fn, wait = 180) {
        let timer;
        return (...args) => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => fn(...args), wait);
        };
    }

    async function api(path, options = {}) {
        const method = (options.method || "GET").toUpperCase();
        const opts = {
            method,
            credentials: "same-origin",
            headers: { Accept: "application/json", ...(options.headers || {}) }
        };
        if (options.body !== undefined && options.body !== null) {
            if (options.body instanceof FormData) {
                opts.body = options.body;
            } else {
                opts.headers["Content-Type"] = "application/json";
                opts.body = JSON.stringify(options.body);
            }
        }
        if (!["GET", "HEAD"].includes(method)) {
            opts.headers["X-CSRF-Token"] = config.csrfToken;
        }

        let response;
        try {
            response = await fetch(path, opts);
        } catch (networkError) {
            throw new Error("Could not reach the server. Check that SmartMart is running, then try again.");
        }

        let data = null;
        const text = await response.text();
        if (text) {
            try {
                data = JSON.parse(text);
            } catch (parseError) {
                data = null;
            }
        }

        if (response.status === 401) {
            window.location.href = "/login";
            throw new Error((data && data.error) || "Please sign in again.");
        }
        if (!response.ok) {
            const error = new Error((data && data.error) || `Request failed (${response.status}).`);
            error.status = response.status;
            throw error;
        }
        return data;
    }

    /* ----- Toasts --------------------------------------------------------- */

    function toast(message, type = "success", timeout = 3800) {
        const container = $("#toast-container");
        if (!container) return;
        const iconName = type === "error" ? "alert" : type === "alert" ? "bell" : type === "info" ? "info" : "check-circle";
        const element = document.createElement("div");
        element.className = `toast toast-${type}`;
        element.setAttribute("role", type === "error" ? "alert" : "status");
        element.innerHTML = `<span class="toast-icon">${icon(iconName)}</span><span class="toast-msg"></span>`;
        $(".toast-msg", element).textContent = message;
        container.appendChild(element);

        const dismiss = () => {
            if (element.classList.contains("is-leaving")) return;
            element.classList.add("is-leaving");
            window.setTimeout(() => element.remove(), 230);
        };
        element.addEventListener("click", dismiss);
        window.setTimeout(dismiss, timeout);
    }

    /* ----- Confirm dialog -------------------------------------------------- */

    let confirmResolver = null;

    function confirmAction({ title = "Are you sure?", message = "This action cannot be undone.", confirmText = "Delete", cancelText = "Cancel" } = {}) {
        const dialog = $("#confirm-dialog");
        if (!dialog || typeof dialog.showModal !== "function") {
            return Promise.resolve(window.confirm(`${title}\n\n${message}`));
        }
        $("#confirm-title").textContent = title;
        $("#confirm-message").textContent = message;
        $("#confirm-ok").textContent = confirmText;
        $("#confirm-cancel").textContent = cancelText;
        dialog.returnValue = "cancel";

        return new Promise((resolve) => {
            confirmResolver = resolve;
            dialog.showModal();
            $("#confirm-cancel").focus();
        });
    }

    /* ----- Receipt dialog -------------------------------------------------- */

    function buildUpiUri(sale, shop) {
        const upiId = shop.upi_id || "smartmart@upi";
        const params = [
            ["pa", upiId.replace(/%40/gi, "@")],
            ["pn", shop.name || "SmartMart"],
            ["am", (Number(sale.total) || 0).toFixed(2)],
            ["cu", "INR"],
            ["tn", `Bill ${sale.invoice_no || ""}`]
        ];
        return `upi://pay?${params.map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%40/g, "@")}`).join("&")}`;
    }

    function buildQrBlock(sale, shop) {
        const upiId = shop.upi_id || "smartmart@upi";
        const upiUri = buildUpiUri(sale, shop);
        let qrMarkup = "";
        if (typeof window.qrcode === "function") {
            try {
                const qr = window.qrcode(0, "M");
                qr.addData(upiUri);
                qr.make();
                qrMarkup = qr.createSvgTag({
                    cellSize: 4,
                    margin: 2,
                    scalable: true,
                    alt: { text: `UPI QR code for ${money(sale.total)}` }
                });
            } catch (error) {
                qrMarkup = "";
            }
        }
        const code = qrMarkup || `<span class="receipt-qr-fallback">QR code unavailable</span>`;
        return `
            <div class="receipt-qr" data-qr-uri="${escapeHtml(upiUri)}">
                <div class="receipt-qr-head">
                    <span class="receipt-qr-icon">${icon("qr")}</span>
                    <div>
                        <strong>Scan &amp; pay with UPI</strong>
                        <span>GPay · PhonePe · Paytm · any UPI app</span>
                    </div>
                </div>
                <div class="receipt-qr-body">
                    <div class="receipt-qr-code">${code}</div>
                    <div class="receipt-qr-info">
                        <span>Amount</span><strong>${money(sale.total)}</strong>
                        <span>UPI ID</span><strong class="receipt-qr-upi">${escapeHtml(upiId)}</strong>
                        <span>Bill no.</span><strong>${escapeHtml(sale.invoice_no)}</strong>
                    </div>
                </div>
            </div>`;
    }

    function showReceipt(sale) {
        const dialog = $("#receipt-dialog");
        const content = $("#receipt-content");
        if (!dialog || !content || !sale) return;
        const shop = config.shop || {};
        const items = Array.isArray(sale.items) ? sale.items : [];

        const itemRows = items.map((item) => `
            <tr>
                <td>${escapeHtml(item.product_name)}</td>
                <td>${escapeHtml(item.quantity)}</td>
                <td>${money(item.unit_price)}</td>
                <td>${money(item.line_total)}</td>
            </tr>`).join("");

        const discountRow = Number(sale.discount) > 0
            ? `<div class="receipt-total-row"><span>Discount</span><span>− ${money(sale.discount)}</span></div>`
            : "";
        const qrSection = sale.billing_mode === "qr"
            ? `<div class="receipt-rule"></div>${buildQrBlock(sale, shop)}`
            : "";

        content.innerHTML = `
            <div class="receipt-shop">
                <h3>${escapeHtml(shop.name || "SmartMart")}</h3>
                <p>${escapeHtml(shop.address || "")}</p>
                <p>Phone: ${escapeHtml(shop.phone || "")} · GSTIN: ${escapeHtml(shop.gstin || "")}</p>
            </div>
            <div class="receipt-rule"></div>
            <div class="receipt-meta">
                <span>Invoice</span><span>${escapeHtml(sale.invoice_no)}</span>
                <span>Date</span><span>${escapeHtml(formatDateTime(sale.created_at))}</span>
                <span>Customer</span><span>${escapeHtml(sale.customer_name)}</span>
                <span>Payment</span><span>${escapeHtml(sale.payment_method)}</span>
                ${sale.billing_mode ? `<span>Billing mode</span><span>${escapeHtml(sale.billing_mode_label || sale.billing_mode)}</span>` : ""}
                ${sale.created_by_name ? `<span>Billed by</span><span>${escapeHtml(sale.created_by_name)}</span>` : ""}
            </div>
            <div class="receipt-rule"></div>
            <table class="receipt-table">
                <thead>
                    <tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr>
                </thead>
                <tbody>${itemRows}</tbody>
            </table>
            <div class="receipt-rule"></div>
            <div class="receipt-totals">
                <div class="receipt-total-row"><span>Subtotal</span><span>${money(sale.subtotal)}</span></div>
                ${discountRow}
                <div class="receipt-total-row receipt-grand"><span>Grand total</span><span>${money(sale.total)}</span></div>
            </div>
            ${qrSection}
            <div class="receipt-rule"></div>
            <div class="receipt-thanks">
                <strong>Thank you for shopping local!</strong>
                <span>Please keep this receipt for exchanges within 7 days.</span>
            </div>`;

        if (typeof dialog.showModal === "function") {
            if (!dialog.open) dialog.showModal();
        } else {
            dialog.setAttribute("open", "");
        }
    }

    async function openReceiptById(saleId) {
        try {
            const data = await api(`/api/sales/${saleId}`);
            showReceipt(data.sale);
        } catch (error) {
            toast(error.message, "error");
        }
    }

    /* ----- Stock alert notifications -------------------------------------- */

    const ALERT_STORAGE_KEY = "smartmart-alert-notice";
    const notificationState = { alerts: [], summary: null, messages: [], signature: "" };

    function defaultAlertMessage(product) {
        if (product.stock_status === "out") return `${product.name} is out of stock — reorder now.`;
        const unit = product.unit || "unit";
        const plural = product.stock === 1 ? "" : "s";
        return `${product.name} is running low: only ${product.stock} ${unit}${plural} left (alert at ${product.low_stock_threshold}).`;
    }

    function alertCountLabel(summary) {
        const total = Number(summary && summary.alerts) || 0;
        if (!total) return "All shelves are stocked";
        const parts = [];
        if (summary.out_of_stock) parts.push(`${summary.out_of_stock} out of stock`);
        if (summary.low_stock) parts.push(`${summary.low_stock} running low`);
        return parts.join(" · ");
    }

    function setAlertBadge(count) {
        const total = Number(count) || 0;
        const text = total > 99 ? "99+" : String(total);
        ["#sidebar-alert-count", "#notif-badge"].forEach((selector) => {
            const badge = $(selector);
            if (!badge) return;
            badge.textContent = text;
            badge.hidden = total <= 0;
        });
    }

    function renderNotifications(data) {
        if (!data || !Array.isArray(data.alerts) || !data.summary) return;
        const { alerts, summary } = data;
        const messages = Array.isArray(data.messages) && data.messages.length === alerts.length
            ? data.messages
            : alerts.map(defaultAlertMessage);
        notificationState.alerts = alerts;
        notificationState.summary = summary;
        notificationState.messages = messages;
        notificationState.signature = `${alerts.map((product) => `${product.id}:${product.stock}`).join("|")}#${summary.alerts}`;
        setAlertBadge(summary.alerts);

        const subtitle = $("#notif-subtitle");
        if (subtitle) subtitle.textContent = alertCountLabel(summary);

        const list = $("#notif-list");
        if (!list) return;
        if (!alerts.length) {
            list.innerHTML = `<div class="notif-empty notif-empty-ok">
                <span class="notif-empty-icon">${icon("package-check")}</span>
                <strong>All stocked up</strong>
                <span>No products need restocking right now.</span>
            </div>`;
            return;
        }

        const visible = alerts.slice(0, 8);
        const rows = visible.map((product, index) => {
            const isOut = product.stock_status === "out";
            return `<a class="notif-item${isOut ? " is-out" : ""}" href="/admin/alerts" title="Review ${escapeHtml(product.name)}">
                <span class="notif-item-icon">${icon(isOut ? "x" : "alert")}</span>
                <span class="notif-item-copy">
                    <strong>${escapeHtml(product.name)}</strong>
                    <span>${escapeHtml(messages[index])}</span>
                </span>
                <span class="badge ${isOut ? "badge-out" : "badge-low"}">${isOut ? "Out" : "Low"}</span>
            </a>`;
        }).join("");
        const remaining = alerts.length - visible.length;
        const more = remaining > 0
            ? `<a class="notif-more" href="/admin/alerts">+ ${remaining} more ${remaining === 1 ? "alert" : "alerts"} — view all</a>`
            : "";
        list.innerHTML = rows + more;
    }

    function rememberAlertSignature() {
        if (!notificationState.signature) return;
        try {
            window.sessionStorage.setItem(ALERT_STORAGE_KEY, notificationState.signature);
        } catch (error) {
            /* Private mode or storage disabled: announcements simply repeat. */
        }
    }

    function announceAlerts() {
        const { alerts, summary, signature, messages } = notificationState;
        if (!summary || !alerts.length || !signature) return;
        let seen = null;
        try {
            seen = window.sessionStorage.getItem(ALERT_STORAGE_KEY);
        } catch (error) {
            seen = null;
        }
        if (seen === signature) return;
        rememberAlertSignature();
        const out = Number(summary.out_of_stock) || 0;
        const low = Number(summary.low_stock) || 0;
        const parts = [];
        if (out) parts.push(`${out} out of stock`);
        if (low) parts.push(`${low} running low`);
        const lead = `${alerts.length} stock ${alerts.length === 1 ? "alert" : "alerts"}: ${parts.join(", ")}.`;
        const first = messages[0];
        toast(first ? `${lead} ${first}` : lead, "alert", 7000);
    }

    async function refreshNotifications({ announce = false } = {}) {
        try {
            const data = await api("/api/alerts");
            renderNotifications(data);
            if (announce) announceAlerts();
            return data;
        } catch (error) {
            const subtitle = $("#notif-subtitle");
            if (subtitle) subtitle.textContent = "Could not load stock alerts";
            if (announce) toast(error.message, "error");
            return null;
        }
    }

    async function refreshAlertBadge() {
        const data = await refreshNotifications();
        rememberAlertSignature();
        return data;
    }

    function notifyStockAlerts(messages) {
        if (!Array.isArray(messages)) return;
        messages.slice(0, 2).forEach((message, index) => {
            window.setTimeout(() => toast(message, "alert", 6500), index * 250);
        });
    }

    function initNotifications() {
        const center = $("#notif-center");
        const toggle = $("#notif-toggle");
        const panel = $("#notif-panel");
        const close = $("#notif-close");
        if (!center || !toggle || !panel) return;

        const setOpen = (open) => {
            panel.hidden = !open;
            toggle.setAttribute("aria-expanded", String(open));
            center.classList.toggle("open", open);
            if (open) {
                const first = $(".notif-item, .notif-more, .notif-foot", panel);
                if (first) first.focus({ preventScroll: true });
            }
        };

        toggle.addEventListener("click", (event) => {
            event.stopPropagation();
            setOpen(panel.hidden);
        });
        if (close) {
            close.addEventListener("click", () => {
                setOpen(false);
                toggle.focus({ preventScroll: true });
            });
        }
        panel.addEventListener("click", (event) => {
            if (event.target.closest("a")) setOpen(false);
        });
        document.addEventListener("click", (event) => {
            if (!panel.hidden && !center.contains(event.target)) setOpen(false);
        });
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !panel.hidden) {
                setOpen(false);
                toggle.focus({ preventScroll: true });
            }
        });
    }

    /* ----- Shell helpers --------------------------------------------------- */

    function initShell() {
        const sidebar = $("#sidebar");
        const overlay = $("#sidebar-overlay");
        const menuToggle = $("#menu-toggle");

        const setSidebarOpen = (open) => {
            if (!sidebar || !overlay || !menuToggle) return;
            sidebar.classList.toggle("open", open);
            overlay.classList.toggle("show", open);
            document.body.classList.toggle("nav-open", open);
            menuToggle.setAttribute("aria-expanded", String(open));
        };

        if (menuToggle) menuToggle.addEventListener("click", () => setSidebarOpen(!sidebar.classList.contains("open")));
        if (overlay) overlay.addEventListener("click", () => setSidebarOpen(false));
        if (sidebar) {
            sidebar.addEventListener("click", (event) => {
                if (event.target.closest("a")) setSidebarOpen(false);
            });
        }
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") setSidebarOpen(false);
        });

        const dateChip = $("#topbar-date");
        if (dateChip) dateChip.textContent = longToday();

        const greeting = $("#dashboard-greeting");
        if (greeting && config.user && config.user.fullName) {
            const hour = new Date().getHours();
            const salutation = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
            greeting.textContent = `${salutation}, ${config.user.fullName.split(/\s+/)[0]}`;
        }

        initNotifications();
        refreshNotifications({ announce: true });
    }

    function initDialogs() {
        $$("[data-close-dialog]").forEach((button) => {
            button.addEventListener("click", () => {
                const dialog = button.closest("dialog");
                if (dialog) dialog.close();
            });
        });

        $$("dialog").forEach((dialog) => {
            dialog.addEventListener("mousedown", (event) => {
                if (event.target === dialog) dialog.close();
            });
        });

        const confirmDialog = $("#confirm-dialog");
        if (confirmDialog) {
            confirmDialog.addEventListener("close", () => {
                if (confirmResolver) {
                    const resolve = confirmResolver;
                    confirmResolver = null;
                    resolve(confirmDialog.returnValue === "confirm");
                }
            });
        }

        const printButton = $("#print-receipt-btn");
        if (printButton) printButton.addEventListener("click", () => window.print());
    }

    document.addEventListener("DOMContentLoaded", () => {
        initShell();
        initDialogs();
    });

    window.SmartMart = {
        config,
        $,
        $$,
        api,
        money,
        compactMoney,
        formatNumber,
        escapeHtml,
        icon,
        formatDate,
        formatDateTime,
        formatShortDate,
        formatTime,
        parseDateTime,
        initials,
        paymentClass,
        debounce,
        toast,
        confirmAction,
        showReceipt,
        openReceiptById,
        setAlertBadge,
        renderNotifications,
        refreshNotifications,
        refreshAlertBadge,
        notifyStockAlerts
    };
})();
