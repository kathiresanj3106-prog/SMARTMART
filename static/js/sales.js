/* Sales history page: summary, searchable bill list and receipt viewer. */
(function () {
    "use strict";

    document.addEventListener("DOMContentLoaded", () => {
        const S = window.SmartMart;
        const { $, api, money, formatNumber, escapeHtml, icon, toast } = S;

        const state = { sales: [], summary: null };
        const els = {
            body: $("#sales-body"),
            tableWrap: $("#sales-table-wrap"),
            empty: $("#sales-empty"),
            emptyText: $("#sales-empty-text"),
            search: $("#sales-search"),
            payment: $("#payment-filter"),
            count: $("#sales-count")
        };

        bindEvents();
        loadSales();

        function bindEvents() {
            els.search.addEventListener("input", renderTable);
            els.payment.addEventListener("change", renderTable);
            els.body.addEventListener("click", (event) => {
                const button = event.target.closest("[data-view-sale]");
                if (button) S.openReceiptById(Number(button.dataset.viewSale));
            });
        }

        async function loadSales() {
            try {
                const data = await api("/api/sales");
                state.sales = data.sales;
                state.summary = data.summary;
                renderSummary();
                renderTable();
            } catch (error) {
                els.body.innerHTML = `<tr><td colspan="7" class="table-message">Could not load sales. Refresh the page to try again.</td></tr>`;
                els.count.textContent = "Unavailable";
                toast(error.message, "error");
            }
        }

        function renderSummary() {
            const summary = state.summary;
            $("#sales-total-bills").textContent = formatNumber(summary.bills);
            $("#sales-total-revenue").textContent = money(summary.revenue);
            $("#sales-avg-bill").textContent = money(summary.avg_bill);
        }

        function getFilteredSales() {
            const query = els.search.value.trim().toLowerCase();
            const payment = els.payment.value;
            return state.sales.filter((sale) => {
                const matchesQuery = !query || [sale.invoice_no, sale.customer_name]
                    .some((value) => String(value).toLowerCase().includes(query));
                const matchesPayment = payment === "all" || sale.payment_method === payment;
                return matchesQuery && matchesPayment;
            });
        }

        function renderTable() {
            const filtered = getFilteredSales();
            const hasFilters = Boolean(els.search.value.trim()) || els.payment.value !== "all";

            if (!filtered.length) {
                els.tableWrap.hidden = true;
                els.empty.hidden = false;
                els.emptyText.textContent = state.sales.length
                    ? "No bills match this search or payment filter. Try clearing the filters."
                    : "Bills created at the counter will appear here with their receipts.";
                els.count.textContent = state.sales.length ? `Showing 0 of ${state.sales.length} bills` : "No bills yet";
                return;
            }

            els.empty.hidden = true;
            els.tableWrap.hidden = false;
            els.body.innerHTML = filtered.map((sale) => {
                const count = Number(sale.line_count) || 0;
                return `<tr>
                    <td><span class="invoice-code">${escapeHtml(sale.invoice_no)}</span></td>
                    <td>
                        <div class="sale-when">
                            <strong>${escapeHtml(S.formatDate(sale.created_at))}</strong>
                            <span>${escapeHtml(S.formatTime(sale.created_at))}</span>
                        </div>
                    </td>
                    <td>
                        <div class="customer-cell">
                            <span class="avatar">${escapeHtml(S.initials(sale.customer_name))}</span>
                            <span>${escapeHtml(sale.customer_name)}</span>
                        </div>
                    </td>
                    <td class="muted-cell">${count} ${count === 1 ? "item" : "items"}</td>
                    <td><span class="payment-badge ${S.paymentClass(sale.payment_method)}">${escapeHtml(sale.payment_method)}</span></td>
                    <td class="text-right amount-cell">${money(sale.total)}</td>
                    <td class="text-right">
                        <button type="button" class="btn btn-secondary btn-sm" data-view-sale="${sale.id}">
                            ${icon("receipt")}
                            <span>View</span>
                        </button>
                    </td>
                </tr>`;
            }).join("");

            els.count.textContent = hasFilters
                ? `Showing ${filtered.length} of ${state.sales.length} loaded bills`
                : `${state.sales.length} ${state.sales.length === 1 ? "bill" : "bills"} loaded`;
        }
    });
})();
