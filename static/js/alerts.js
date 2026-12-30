/* Stock alerts page: low/out-of-stock list and quick restock dialog. */
(function () {
    "use strict";

    document.addEventListener("DOMContentLoaded", () => {
        const S = window.SmartMart;
        const { $, api, formatNumber, escapeHtml, icon, toast } = S;

        const state = { alerts: [], summary: null, restockProduct: null };

        const els = {
            body: $("#alerts-body"),
            tableWrap: $("#alerts-table-wrap"),
            empty: $("#alerts-empty"),
            subtitle: $("#alerts-list-subtitle"),
            refresh: $("#refresh-alerts-btn"),
            dialog: $("#restock-dialog"),
            form: $("#restock-form"),
            formError: $("#restock-form-error"),
            quantity: $("#restock-quantity"),
            quick: $("#restock-quick-qty"),
            preview: $("#restock-preview-value"),
            hint: $("#restock-hint"),
            submit: $("#restock-submit")
        };

        bindEvents();
        loadAlerts();

        function bindEvents() {
            els.refresh.addEventListener("click", async () => {
                els.refresh.disabled = true;
                await loadAlerts();
                els.refresh.disabled = false;
            });

            els.body.addEventListener("click", (event) => {
                const button = event.target.closest("[data-restock]");
                if (!button) return;
                const product = state.alerts.find((item) => item.id === Number(button.dataset.restock));
                if (product) openRestock(product);
            });

            els.quantity.addEventListener("input", updatePreview);
            els.quick.addEventListener("click", (event) => {
                const button = event.target.closest("[data-qty]");
                if (!button) return;
                els.quantity.value = button.dataset.qty;
                updatePreview();
                els.quantity.focus();
            });
            els.form.addEventListener("submit", submitRestock);
        }

        async function loadAlerts() {
            try {
                const data = await api("/api/alerts");
                state.alerts = data.alerts;
                state.summary = data.summary;
                renderSummary();
                renderAlerts();
                S.renderNotifications(data);
            } catch (error) {
                els.subtitle.textContent = "Could not load stock alerts.";
                els.body.innerHTML = `<tr><td colspan="6" class="table-message">Refresh the page to try again.</td></tr>`;
                toast(error.message, "error");
            }
        }

        function renderSummary() {
            const summary = state.summary;
            $("#alerts-out-count").textContent = formatNumber(summary.out_of_stock);
            $("#alerts-low-count").textContent = formatNumber(summary.low_stock);
            $("#alerts-healthy-count").textContent = formatNumber(summary.healthy);
        }

        function renderAlerts() {
            const alerts = state.alerts;
            const summary = state.summary;
            if (!alerts.length) {
                els.tableWrap.hidden = true;
                els.empty.hidden = false;
                els.subtitle.textContent = "Everything is above its low-stock threshold.";
                return;
            }

            els.empty.hidden = true;
            els.tableWrap.hidden = false;
            els.subtitle.textContent = `${alerts.length} ${alerts.length === 1 ? "product needs" : "products need"} restocking · ${summary.out_of_stock} out of stock, ${summary.low_stock} running low`;

            els.body.innerHTML = alerts.map((product) => {
                const isOut = product.stock_status === "out";
                const pct = product.low_stock_threshold > 0
                    ? Math.min(100, Math.round((product.stock / product.low_stock_threshold) * 100))
                    : 0;
                const width = product.stock > 0 ? Math.max(8, pct) : 0;
                const target = product.reorder_target || Math.max(product.low_stock_threshold * 2, product.stock + 1);
                return `<tr>
                    <td>
                        <div class="product-cell">
                            <span class="product-avatar">${escapeHtml(S.initials(product.name).slice(0, 1))}</span>
                            <div class="product-info">
                                <strong title="${escapeHtml(product.name)}">${escapeHtml(product.name)}</strong>
                                <span>${escapeHtml(product.sku)}</span>
                            </div>
                        </div>
                    </td>
                    <td>${escapeHtml(product.category)}</td>
                    <td>
                        <div class="alert-stock">
                            <div class="alert-stock-head">
                                <strong>${formatNumber(product.stock)}</strong>
                                <span>${escapeHtml(product.unit)} left</span>
                            </div>
                            <div class="meter ${isOut ? "is-out" : "is-low"}" role="progressbar" aria-label="${escapeHtml(product.name)} stock level" aria-valuemin="0" aria-valuemax="${product.low_stock_threshold}" aria-valuenow="${product.stock}">
                                <i style="width:${width}%"></i>
                            </div>
                            <span class="alert-stock-note">${isOut ? "Sold out — reorder now" : `${formatNumber(product.shortage)} ${escapeHtml(product.unit)} below alert level`}</span>
                        </div>
                    </td>
                    <td><span class="muted-cell">${formatNumber(product.low_stock_threshold)} ${escapeHtml(product.unit)}</span></td>
                    <td>
                        <span class="reorder-pill">+${formatNumber(product.reorder_quantity)} ${escapeHtml(product.unit)} <span>→ ${formatNumber(target)}</span></span>
                    </td>
                    <td class="text-right">
                        <button type="button" class="btn btn-primary btn-sm" data-restock="${product.id}">
                            ${icon("plus")}
                            <span>Restock</span>
                        </button>
                    </td>
                </tr>`;
            }).join("");
        }

        /* ----- Restock dialog ----------------------------------------------- */

        function openRestock(product) {
            state.restockProduct = product;
            els.form.reset();
            els.formError.hidden = true;
            els.formError.textContent = "";

            $("#restock-product-id").value = product.id;
            $("#restock-avatar").textContent = S.initials(product.name).slice(0, 1);
            $("#restock-product-name").textContent = product.name;
            $("#restock-product-meta").textContent = `${product.sku} · ${product.category} · ${formatNumber(product.stock)} ${product.unit} in stock (alerts at ${product.low_stock_threshold})`;

            const statusBadge = $("#restock-product-status");
            const isOut = product.stock_status === "out";
            statusBadge.className = `badge ${isOut ? "badge-out" : "badge-low"}`;
            statusBadge.textContent = isOut ? "Out of stock" : "Low stock";

            const target = product.reorder_target || Math.max(product.low_stock_threshold * 2, product.stock + 1);
            els.hint.textContent = `Suggested: add ${formatNumber(product.reorder_quantity)} ${product.unit} to bring stock up to ${formatNumber(target)} ${product.unit}.`;

            const quickValues = Array.from(new Set([product.reorder_quantity, 5, 10, 20, 50].filter((value) => Number.isInteger(value) && value > 0)));
            els.quick.innerHTML = quickValues.map((value) => `<button type="button" class="quick-qty-btn" data-qty="${value}">+${formatNumber(value)} ${escapeHtml(product.unit)}</button>`).join("");

            els.quantity.value = product.reorder_quantity;
            els.dialog.showModal();
            updatePreview();
            window.requestAnimationFrame(() => {
                els.quantity.focus();
                els.quantity.select();
            });
        }

        function readQuantity() {
            const raw = Number(els.quantity.value);
            return Number.isInteger(raw) && raw > 0 ? raw : null;
        }

        function updatePreview() {
            const product = state.restockProduct;
            if (!product) return;
            const quantity = readQuantity();
            els.preview.textContent = quantity === null ? "—" : `${formatNumber(product.stock + quantity)} ${product.unit}`;
            els.quick.querySelectorAll("[data-qty]").forEach((button) => {
                button.classList.toggle("active", Number(button.dataset.qty) === quantity);
            });
        }

        function showFormError(message) {
            els.formError.textContent = message;
            els.formError.hidden = false;
        }

        async function submitRestock(event) {
            event.preventDefault();
            els.formError.hidden = true;
            const product = state.restockProduct;
            const quantity = readQuantity();
            if (!product) return;
            if (quantity === null) {
                showFormError("Enter a whole number greater than zero.");
                els.quantity.focus();
                return;
            }

            const originalLabel = els.submit.textContent;
            els.submit.disabled = true;
            els.submit.classList.add("is-loading");
            els.submit.textContent = "Adding…";

            try {
                const data = await api(`/api/products/${product.id}/restock`, { method: "POST", body: { quantity } });
                els.dialog.close();
                toast(data.message || "Stock updated.", "success");
                await loadAlerts();
            } catch (error) {
                showFormError(error.message);
            } finally {
                els.submit.disabled = false;
                els.submit.classList.remove("is-loading");
                els.submit.textContent = originalLabel;
            }
        }
    });
})();
