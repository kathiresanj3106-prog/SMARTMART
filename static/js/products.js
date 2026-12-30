/* Products & inventory page: list, search/filter, add/edit modal, delete. */
(function () {
    "use strict";

    document.addEventListener("DOMContentLoaded", () => {
        const S = window.SmartMart;
        const { $, api, money, formatNumber, escapeHtml, icon, toast, confirmAction } = S;

        const state = { products: [], categories: [] };
        const els = {
            body: $("#products-body"),
            search: $("#product-search"),
            category: $("#category-filter"),
            stock: $("#stock-filter"),
            clear: $("#clear-filters-btn"),
            count: $("#products-count"),
            addButton: $("#add-product-btn"),
            dialog: $("#product-dialog"),
            form: $("#product-form"),
            formError: $("#product-form-error"),
            submit: $("#product-submit"),
            modalTitle: $("#product-modal-title"),
            modalEyebrow: $("#product-modal-eyebrow"),
            categoryList: $("#category-options")
        };

        bindEvents();
        loadProducts();

        function bindEvents() {
            els.addButton.addEventListener("click", () => openModal(null));
            els.search.addEventListener("input", renderTable);
            els.category.addEventListener("change", renderTable);
            els.stock.addEventListener("change", renderTable);
            els.clear.addEventListener("click", () => {
                els.search.value = "";
                els.category.value = "all";
                els.stock.value = "all";
                renderTable();
            });

            els.body.addEventListener("click", (event) => {
                const button = event.target.closest("[data-action]");
                if (!button) return;
                const product = state.products.find((item) => item.id === Number(button.dataset.id));
                if (!product) return;
                if (button.dataset.action === "edit") openModal(product);
                if (button.dataset.action === "delete") deleteProduct(product, button);
            });

            els.form.addEventListener("submit", submitForm);
        }

        async function loadProducts() {
            try {
                const data = await api("/api/products");
                state.products = data.products;
                state.categories = data.categories;
                renderSummary(data.summary);
                renderCategoryOptions();
                renderTable();
                S.refreshAlertBadge();
            } catch (error) {
                els.body.innerHTML = `<tr><td colspan="7" class="table-message">Could not load products. Refresh the page to try again.</td></tr>`;
                els.count.textContent = "Unavailable";
                toast(error.message, "error");
            }
        }

        function renderSummary(summary) {
            $("#summary-total").textContent = formatNumber(summary.total);
            $("#summary-low").textContent = formatNumber(summary.low_stock);
            $("#summary-out").textContent = formatNumber(summary.out_of_stock);
            $("#summary-value").textContent = money(summary.stock_value);
        }

        function renderCategoryOptions() {
            const current = els.category.value || "all";
            els.category.innerHTML = `<option value="all">All categories</option>` +
                state.categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("");
            els.category.value = state.categories.includes(current) ? current : "all";
            els.categoryList.innerHTML = state.categories.map((category) => `<option value="${escapeHtml(category)}"></option>`).join("");
        }

        function getFilteredProducts() {
            const query = els.search.value.trim().toLowerCase();
            const category = els.category.value;
            const stock = els.stock.value;
            return state.products.filter((product) => {
                const matchesQuery = !query || [product.name, product.sku, product.category]
                    .some((value) => String(value).toLowerCase().includes(query));
                const matchesCategory = category === "all" || product.category === category;
                const matchesStock = stock === "all" || product.stock_status === stock;
                return matchesQuery && matchesCategory && matchesStock;
            });
        }

        function statusMeta(status) {
            if (status === "out") return { label: "Out of stock", className: "badge-out" };
            if (status === "low") return { label: "Low stock", className: "badge-low" };
            return { label: "In stock", className: "badge-ok" };
        }

        function renderTable() {
            const filtered = getFilteredProducts();
            const hasFilters = Boolean(els.search.value.trim()) || els.category.value !== "all" || els.stock.value !== "all";
            els.clear.hidden = !hasFilters;

            if (!filtered.length) {
                const message = state.products.length
                    ? "No products match these filters. Try a different search or clear the filters."
                    : "No products yet. Add your first product to start billing.";
                els.body.innerHTML = `<tr><td colspan="7" class="table-message">${message}</td></tr>`;
            } else {
                els.body.innerHTML = filtered.map((product) => {
                    const meta = statusMeta(product.stock_status);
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
                        <td class="text-right">${money(product.price)}</td>
                        <td class="text-right">${money(product.cost)}</td>
                        <td>
                            <div class="stock-cell">
                                <strong>${formatNumber(product.stock)}<small>${escapeHtml(product.unit)}</small></strong>
                                <span>Alert at ${formatNumber(product.low_stock_threshold)}</span>
                            </div>
                        </td>
                        <td><span class="badge ${meta.className}">${meta.label}</span></td>
                        <td class="text-right">
                            <div class="action-group">
                                <button type="button" class="icon-btn action-edit" data-action="edit" data-id="${product.id}" title="Edit ${escapeHtml(product.name)}" aria-label="Edit ${escapeHtml(product.name)}">${icon("edit")}</button>
                                <button type="button" class="icon-btn action-delete" data-action="delete" data-id="${product.id}" title="Delete ${escapeHtml(product.name)}" aria-label="Delete ${escapeHtml(product.name)}">${icon("trash")}</button>
                            </div>
                        </td>
                    </tr>`;
                }).join("");
            }

            els.count.textContent = hasFilters
                ? `Showing ${filtered.length} of ${state.products.length} ${state.products.length === 1 ? "product" : "products"}`
                : `${state.products.length} ${state.products.length === 1 ? "product" : "products"} in catalog`;
        }

        /* ----- Add / edit modal --------------------------------------------- */

        function openModal(product) {
            els.form.reset();
            els.formError.hidden = true;
            els.formError.textContent = "";
            $("#product-id").value = product ? product.id : "";

            if (product) {
                els.modalEyebrow.textContent = "Edit product";
                els.modalTitle.textContent = product.name;
                $("#product-name").value = product.name;
                $("#product-sku").value = product.sku;
                $("#product-category").value = product.category;
                $("#product-unit").value = product.unit;
                $("#product-price").value = product.price;
                $("#product-cost").value = product.cost;
                $("#product-stock").value = product.stock;
                $("#product-threshold").value = product.low_stock_threshold;
                els.submit.textContent = "Save changes";
            } else {
                els.modalEyebrow.textContent = "Inventory";
                els.modalTitle.textContent = "Add product";
                $("#product-unit").value = "pcs";
                $("#product-cost").value = "0";
                $("#product-threshold").value = "10";
                els.submit.textContent = "Add product";
            }

            els.dialog.showModal();
            window.requestAnimationFrame(() => $("#product-name").focus());
        }

        function showFormError(message) {
            els.formError.textContent = message;
            els.formError.hidden = false;
        }

        function readForm() {
            return {
                name: $("#product-name").value.trim(),
                sku: $("#product-sku").value.trim().toUpperCase(),
                category: $("#product-category").value.trim() || "General",
                unit: $("#product-unit").value.trim() || "pcs",
                price: $("#product-price").value,
                cost: $("#product-cost").value || "0",
                stock: $("#product-stock").value,
                low_stock_threshold: $("#product-threshold").value
            };
        }

        async function submitForm(event) {
            event.preventDefault();
            els.formError.hidden = true;
            const payload = readForm();
            const editingId = $("#product-id").value;

            if (!els.form.reportValidity()) return;

            if (!payload.name || !payload.sku) {
                showFormError("Product name and SKU are required.");
                return;
            }
            for (const field of ["price", "cost", "stock", "low_stock_threshold"]) {
                if (payload[field] === "" || !Number.isFinite(Number(payload[field])) || Number(payload[field]) < 0) {
                    showFormError("Prices, stock and threshold must be zero or more.");
                    return;
                }
            }
            if (![payload.stock, payload.low_stock_threshold].every((value) => Number.isInteger(Number(value)))) {
                showFormError("Stock quantity and low-stock threshold must be whole numbers.");
                return;
            }

            const normalized = {
                ...payload,
                price: Number(payload.price),
                cost: Number(payload.cost),
                stock: Number(payload.stock),
                low_stock_threshold: Number(payload.low_stock_threshold)
            };

            const originalLabel = els.submit.textContent;
            els.submit.disabled = true;
            els.submit.classList.add("is-loading");
            els.submit.textContent = editingId ? "Saving…" : "Adding…";

            try {
                const data = editingId
                    ? await api(`/api/products/${editingId}`, { method: "PUT", body: normalized })
                    : await api("/api/products", { method: "POST", body: normalized });
                els.dialog.close();
                toast(data.message || "Product saved.", "success");
                await loadProducts();
            } catch (error) {
                showFormError(error.message);
            } finally {
                els.submit.disabled = false;
                els.submit.classList.remove("is-loading");
                els.submit.textContent = originalLabel;
            }
        }

        async function deleteProduct(product, button) {
            const confirmed = await confirmAction({
                title: "Delete this product?",
                message: `"${product.name}" will be removed from your catalog. Past bills will keep their own record of this item.`,
                confirmText: "Delete product"
            });
            if (!confirmed) return;

            button.disabled = true;
            try {
                const data = await api(`/api/products/${product.id}`, { method: "DELETE" });
                toast(data.message || "Product deleted.", "success");
                await loadProducts();
            } catch (error) {
                button.disabled = false;
                toast(error.message, "error");
            }
        }
    });
})();
