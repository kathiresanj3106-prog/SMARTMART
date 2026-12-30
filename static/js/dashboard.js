/* Admin dashboard: loads summary data and renders KPIs, chart, alerts, bills and top products. */
(function () {
    "use strict";

    document.addEventListener("DOMContentLoaded", () => {
        const S = window.SmartMart;
        const { $, api, money, compactMoney, formatNumber, escapeHtml, icon } = S;

        const chartState = { days: [], width: 0 };

        init();

        async function init() {
            bindChartResize();
            try {
                const data = await api("/api/dashboard");
                renderStats(data);
                renderHero(data);
                renderAlerts(data.alerts);
                renderRecentSales(data.recent_sales);
                renderTopProducts(data.top_products);
                renderCategories(data.categories || []);
                renderPaymentMix(data.payment_mix || []);
                S.setAlertBadge(data.inventory.alerts);
            } catch (error) {
                showLoadError(error);
            }
        }

        /* ----- KPI cards ---------------------------------------------------- */

        function renderStats(data) {
            const { sales, inventory, chart } = data;

            $("#stat-today-revenue").textContent = money(sales.today_revenue);
            $("#stat-today-bills").textContent = formatNumber(sales.today_bills);
            $("#stat-avg-bill").textContent = money(sales.avg_bill_today);
            $("#stat-total-products").textContent = formatNumber(inventory.total);
            $("#stat-stock-value").textContent = money(inventory.stock_value);

            const revenueFoot = $("#stat-revenue-foot");
            if (sales.change_pct === null) {
                const note = sales.today_revenue > 0 ? "First sale today" : "No sales recorded yet";
                revenueFoot.innerHTML = `<span class="trend-pill trend-neutral">${icon("trend")}New</span><span>${note}</span>`;
            } else if (sales.change_pct === 0) {
                revenueFoot.innerHTML = `<span class="trend-pill trend-neutral">${icon("trend")}0%</span><span>Same as yesterday</span>`;
            } else {
                const up = sales.change_pct > 0;
                revenueFoot.innerHTML = `<span class="trend-pill ${up ? "trend-up" : "trend-down"}">${icon("trend")}${Math.abs(sales.change_pct)}%</span><span>vs yesterday</span>`;
            }

            $("#stat-alert-count").textContent = formatNumber(inventory.alerts);
            const alertFoot = $("#stat-alert-foot");
            if (inventory.alerts === 0) {
                alertFoot.innerHTML = `<span class="trend-pill trend-up">${icon("check")}All good</span><span>Everything is well stocked</span>`;
            } else if (inventory.out_of_stock > 0) {
                alertFoot.innerHTML = `<span class="trend-pill trend-down">${inventory.out_of_stock} out of stock</span><span>${inventory.low_stock} running low</span>`;
            } else {
                alertFoot.innerHTML = `<span class="trend-pill trend-neutral">${inventory.low_stock} running low</span><span>Restock soon</span>`;
            }

            $("#chart-total").textContent = money(sales.week_revenue);
            $("#chart-foot-note").textContent = `${formatNumber(sales.week_bills)} ${sales.week_bills === 1 ? "bill" : "bills"} in the last 7 days`;
            chartState.days = Array.isArray(chart) ? chart : [];
            drawChart();
        }

        /* ----- Hero strip & insights ---------------------------------------- */

        function renderHero(data) {
            const { sales, inventory } = data;
            const set = (selector, text) => {
                const el = $(selector);
                if (el) el.textContent = text;
            };
            set("#hero-month-revenue", money(sales.month_revenue));
            set("#hero-month-bills", `${formatNumber(sales.month_bills)} ${sales.month_bills === 1 ? "bill" : "bills"} this month`);
            set("#hero-healthy", formatNumber(inventory.healthy));
            set("#hero-healthy-note", `of ${formatNumber(inventory.total)} products well stocked`);
            set("#hero-stock-value", money(inventory.stock_value));
            set("#hero-retail-value", `${money(inventory.retail_value)} at retail price`);
        }

        function renderCategories(categories) {
            const list = $("#category-insights");
            if (!list) return;
            if (!categories.length) {
                list.innerHTML = `<div class="empty-inline"><strong>No categories yet</strong><span>Add products to see category stock health.</span></div>`;
                return;
            }
            const maxValue = Math.max(...categories.map((cat) => Number(cat.stock_value) || 0), 1);
            list.innerHTML = categories.map((cat) => {
                const value = Number(cat.stock_value) || 0;
                const pct = Math.max(6, Math.round((value / maxValue) * 100));
                const alerts = Number(cat.alerts) || 0;
                return `<div class="insight-item">
                    <div class="insight-item-top">
                        <strong>${escapeHtml(cat.category)}</strong>
                        <span class="insight-chip${alerts ? " insight-chip-alert" : ""}">${cat.products} items${alerts ? ` · ${alerts} alert${alerts === 1 ? "" : "s"}` : ""}</span>
                    </div>
                    <div class="meter ${alerts ? "is-low" : ""}" aria-hidden="true"><i style="width:${pct}%"></i></div>
                    <div class="insight-item-foot">
                        <span>${formatNumber(cat.units)} units in stock</span>
                        <strong>${money(value)}</strong>
                    </div>
                </div>`;
            }).join("");
        }

        function renderPaymentMix(mix) {
            const list = $("#payment-mix");
            if (!list) return;
            if (!mix.length) {
                list.innerHTML = `<div class="empty-inline"><strong>No payments yet</strong><span>Payment method share will appear after your first bill.</span></div>`;
                return;
            }
            const tones = {
                Cash: "mix-cash",
                UPI: "mix-upi",
                "Debit Card": "mix-debit-card",
                "Credit Card": "mix-credit-card",
                Card: "mix-credit-card"
            };
            list.innerHTML = mix.map((item) => {
                const share = Math.max(2, Math.min(100, Number(item.share) || 0));
                const tone = tones[item.method] || "mix-cash";
                return `<div class="insight-item">
                    <div class="insight-item-top">
                        <span class="payment-badge ${S.paymentClass(item.method)}">${escapeHtml(item.method)}</span>
                        <strong class="insight-amount">${money(item.revenue)}</strong>
                    </div>
                    <div class="meter ${tone}" aria-hidden="true"><i style="width:${share}%"></i></div>
                    <div class="insight-item-foot">
                        <span>${formatNumber(item.bills)} ${item.bills === 1 ? "bill" : "bills"}</span>
                        <strong>${item.share}% of revenue</strong>
                    </div>
                </div>`;
            }).join("");
        }

        /* ----- Sales chart -------------------------------------------------- */

        function niceStep(raw) {
            const power = Math.pow(10, Math.floor(Math.log10(raw || 1)));
            const fraction = raw / power;
            let nice;
            if (fraction <= 1) nice = 1;
            else if (fraction <= 2) nice = 2;
            else if (fraction <= 2.5) nice = 2.5;
            else if (fraction <= 5) nice = 5;
            else nice = 10;
            return nice * power;
        }

        function bindChartResize() {
            const canvas = $("#sales-chart");
            if (!canvas || typeof ResizeObserver === "undefined") return;
            const observer = new ResizeObserver(S.debounce(() => {
                const width = Math.round(canvas.clientWidth);
                if (width > 0 && width !== chartState.width) drawChart();
            }, 120));
            observer.observe(canvas);
        }

        function drawChart() {
            const canvas = $("#sales-chart");
            const days = chartState.days;
            if (!canvas) return;
            if (!days.length) {
                canvas.innerHTML = `<div class="empty-inline">No sales data available yet.</div>`;
                return;
            }

            const width = Math.max(300, Math.round(canvas.clientWidth || 720));
            chartState.width = width;
            const compact = width < 560;
            const height = compact ? 236 : 282;
            const margin = { top: 20, right: 10, bottom: 36, left: compact ? 44 : 54 };
            const plotW = width - margin.left - margin.right;
            const plotH = height - margin.top - margin.bottom;
            const bottomY = margin.top + plotH;
            const values = days.map((day) => Number(day.revenue) || 0);
            const peak = Math.max(...values, 0);
            const total = values.reduce((sum, value) => sum + value, 0);

            const step = peak > 0 ? niceStep(peak / 4) : 250;
            const axisMax = peak > 0 ? Math.ceil(peak / step) * step : 1000;
            const ticks = [];
            for (let value = 0; value <= axisMax + step / 2; value += step) ticks.push(value);

            const slotW = plotW / days.length;
            const barW = Math.max(14, Math.min(44, slotW * 0.46));
            const parts = [];

            parts.push(`<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="presentation" focusable="false">`);
            parts.push(`<defs>
                <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#2f946e"/><stop offset="100%" stop-color="#17694a"/>
                </linearGradient>
                <linearGradient id="barGradientToday" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#f4a058"/><stop offset="100%" stop-color="#ed7c35"/>
                </linearGradient>
            </defs>`);

            ticks.forEach((tick) => {
                const y = bottomY - (tick / axisMax) * plotH;
                parts.push(`<line class="${tick === 0 ? "chart-baseline" : "chart-grid-line"}" x1="${margin.left}" y1="${y.toFixed(1)}" x2="${width - margin.right}" y2="${y.toFixed(1)}"></line>`);
                parts.push(`<text class="chart-axis-label" x="${margin.left - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end">${escapeHtml(compactMoney(tick))}</text>`);
            });

            days.forEach((day, index) => {
                const revenue = Number(day.revenue) || 0;
                const centerX = margin.left + slotW * index + slotW / 2;
                const barH = revenue > 0 ? Math.max(4, (revenue / axisMax) * plotH) : 0;
                const barY = bottomY - barH;
                const barX = centerX - barW / 2;
                const label = escapeHtml(day.label);
                const aria = `${day.label}: ${money(revenue)}, ${day.bills} ${day.bills === 1 ? "bill" : "bills"}`;

                parts.push(`<g class="chart-bar-group${day.is_today ? " is-today" : ""}" data-index="${index}" tabindex="0" role="button" aria-label="${escapeHtml(aria)}">`);
                if (barH > 0) {
                    const r = Math.min(7, barW / 2, barH);
                    parts.push(`<path class="chart-bar${day.is_today ? " chart-bar-today" : ""}" d="${roundedTopBar(barX, barY, barW, barH, r)}"></path>`);
                }
                parts.push(`<rect class="chart-hit" x="${(margin.left + slotW * index).toFixed(1)}" y="${margin.top}" width="${slotW.toFixed(1)}" height="${plotH}"></rect>`);
                parts.push(`</g>`);
                parts.push(`<text class="chart-x-label${day.is_today ? " is-today" : ""}" x="${centerX.toFixed(1)}" y="${bottomY + 23}" text-anchor="middle">${label}</text>`);
            });

            if (total <= 0) {
                parts.push(`<text class="chart-empty-note" x="${(margin.left + plotW / 2).toFixed(1)}" y="${(margin.top + plotH / 2).toFixed(1)}" text-anchor="middle">No sales in the last 7 days yet</text>`);
            }

            parts.push(`</svg>`);
            canvas.innerHTML = parts.join("");
            bindChartTooltip();
        }

        function roundedTopBar(x, y, w, h, r) {
            const radius = Math.max(0, Math.min(r, w / 2, h));
            return `M ${x} ${y + h} L ${x} ${y + radius} Q ${x} ${y} ${x + radius} ${y} L ${x + w - radius} ${y} Q ${x + w} ${y} ${x + w} ${y + radius} L ${x + w} ${y + h} Z`;
        }

        function bindChartTooltip() {
            const canvas = $("#sales-chart");
            const wrap = $("#chart-wrap");
            const tooltip = $("#chart-tooltip");
            if (!canvas || !wrap || !tooltip) return;
            const groups = Array.from(canvas.querySelectorAll(".chart-bar-group"));

            const dayHeading = (isoDate) => {
                const date = new Date(`${isoDate}T00:00:00`);
                return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "2-digit", month: "short" }).format(date);
            };

            const show = (group) => {
                const index = Number(group.dataset.index);
                const day = chartState.days[index];
                if (!day) return;
                groups.forEach((item) => {
                    item.classList.toggle("is-active", item === group);
                    item.classList.toggle("is-dimmed", item !== group);
                });

                tooltip.innerHTML = `<span class="tooltip-day">${escapeHtml(dayHeading(day.date))}</span><span class="tooltip-value">${money(day.revenue)}</span><span class="tooltip-meta">${day.bills} ${day.bills === 1 ? "bill" : "bills"} · ${escapeHtml(day.label)}</span>`;
                tooltip.hidden = false;

                const slot = group.querySelector(".chart-hit").getBoundingClientRect();
                const wrapRect = wrap.getBoundingClientRect();
                const bar = group.querySelector(".chart-bar");
                const barTop = bar ? bar.getBoundingClientRect().top : slot.bottom;
                const half = tooltip.offsetWidth / 2 + 6;
                let left = slot.left + slot.width / 2 - wrapRect.left;
                left = Math.max(half, Math.min(wrapRect.width - half, left));
                const top = Math.max(2, barTop - wrapRect.top + 2);
                tooltip.style.left = `${left}px`;
                tooltip.style.top = `${top}px`;
            };

            const hide = () => {
                tooltip.hidden = true;
                groups.forEach((item) => item.classList.remove("is-active", "is-dimmed"));
            };

            groups.forEach((group) => {
                group.addEventListener("mouseenter", () => show(group));
                group.addEventListener("mouseleave", hide);
                group.addEventListener("focus", () => show(group));
                group.addEventListener("blur", hide);
                group.addEventListener("click", (event) => {
                    event.stopPropagation();
                    show(group);
                });
                group.addEventListener("keydown", (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        show(group);
                    }
                });
            });

            canvas.addEventListener("mouseleave", hide);
        }

        /* ----- Stock alerts panel ------------------------------------------- */

        function renderAlerts(alerts) {
            const container = $("#dashboard-alerts");
            const badge = $("#dashboard-alert-badge");
            if (!container) return;

            if (!alerts || !alerts.length) {
                if (badge) badge.hidden = true;
                container.innerHTML = `<div class="empty-inline">
                    <span class="empty-icon empty-icon-green">${icon("package-check")}</span>
                    <strong>All stocked up</strong>
                    <span>No products need restocking right now.</span>
                </div>`;
                return;
            }

            if (badge) {
                badge.textContent = alerts.length;
                badge.hidden = false;
            }

            container.innerHTML = alerts.map((product) => {
                const isOut = product.stock_status === "out";
                const statusClass = isOut ? "is-out" : "is-low";
                const pct = product.low_stock_threshold > 0
                    ? Math.min(100, Math.round((product.stock / product.low_stock_threshold) * 100))
                    : 0;
                const width = product.stock > 0 ? Math.max(8, pct) : 0;
                return `<a class="alert-item" href="/admin/alerts" title="Review ${escapeHtml(product.name)}">
                    <span class="alert-item-icon ${statusClass}">${escapeHtml(S.initials(product.name).slice(0, 1))}</span>
                    <div class="alert-item-info">
                        <strong>${escapeHtml(product.name)}</strong>
                        <span>${product.stock} ${escapeHtml(product.unit)} left · alert at ${product.low_stock_threshold}</span>
                    </div>
                    <div class="alert-item-right">
                        <span class="badge ${isOut ? "badge-out" : "badge-low"}">${isOut ? "Out" : "Low"}</span>
                        <div class="meter ${statusClass}" aria-hidden="true"><i style="width:${width}%"></i></div>
                    </div>
                </a>`;
            }).join("");
        }

        /* ----- Recent bills -------------------------------------------------- */

        function renderRecentSales(sales) {
            const body = $("#recent-sales-body");
            if (!body) return;

            if (!sales || !sales.length) {
                body.innerHTML = `<tr><td colspan="7" class="table-message">No bills yet. Create your first bill from the New Bill page.</td></tr>`;
                return;
            }

            const now = new Date();
            body.innerHTML = sales.map((sale) => {
                const created = S.parseDateTime(sale.created_at);
                const isToday = created && created.toDateString() === now.toDateString();
                const when = created ? (isToday ? S.formatTime(created) : `${S.formatShortDate(created)}, ${S.formatTime(created)}`) : "—";
                const count = Number(sale.item_count) || 0;
                return `<tr data-sale-id="${sale.id}">
                    <td><span class="invoice-code">${escapeHtml(sale.invoice_no)}</span></td>
                    <td>
                        <div class="customer-cell">
                            <span class="avatar">${escapeHtml(S.initials(sale.customer_name))}</span>
                            <span>${escapeHtml(sale.customer_name)}</span>
                        </div>
                    </td>
                    <td class="muted-cell">${count} ${count === 1 ? "item" : "items"}</td>
                    <td><span class="payment-badge ${S.paymentClass(sale.payment_method)}">${escapeHtml(sale.payment_method)}</span></td>
                    <td class="text-right amount-cell">${money(sale.total)}</td>
                    <td class="muted-cell">${escapeHtml(when)}</td>
                    <td class="text-right">
                        <button type="button" class="row-link" data-view-sale="${sale.id}" title="View receipt ${escapeHtml(sale.invoice_no)}" aria-label="View receipt ${escapeHtml(sale.invoice_no)}">${icon("chevron-right")}</button>
                    </td>
                </tr>`;
            }).join("");

            body.addEventListener("click", (event) => {
                const target = event.target.closest("[data-view-sale]");
                if (target) S.openReceiptById(Number(target.dataset.viewSale));
            });
        }

        /* ----- Top products -------------------------------------------------- */

        function renderTopProducts(products) {
            const list = $("#top-products");
            if (!list) return;
            if (!products || !products.length) {
                list.innerHTML = `<li class="empty-inline">
                    <span class="empty-icon">${icon("box")}</span>
                    <strong>No sales yet</strong>
                    <span>Your best-selling products will appear here.</span>
                </li>`;
                return;
            }
            const maxUnits = Math.max(...products.map((product) => Number(product.units) || 0), 1);
            list.innerHTML = products.map((product, index) => {
                const units = Number(product.units) || 0;
                const pct = Math.max(6, Math.round((units / maxUnits) * 100));
                return `<li class="top-item">
                    <span class="top-rank">${index + 1}</span>
                    <div class="top-info">
                        <strong>${escapeHtml(product.name)}</strong>
                        <div class="meter" aria-hidden="true"><i style="width:${pct}%"></i></div>
                        <span>${formatNumber(units)} ${units === 1 ? "unit" : "units"} sold</span>
                    </div>
                    <strong class="top-revenue">${money(product.revenue)}</strong>
                </li>`;
            }).join("");
        }

        function showLoadError(error) {
            const body = $("#recent-sales-body");
            if (body) {
                body.innerHTML = `<tr><td colspan="7" class="table-message">Could not load dashboard data. Refresh the page to try again.</td></tr>`;
            }
            const alerts = $("#dashboard-alerts");
            if (alerts) {
                alerts.innerHTML = `<div class="empty-inline"><span>Dashboard data is unavailable right now.</span></div>`;
            }
            S.toast(error.message || "Could not load dashboard data.", "error");
        }
    });
})();
