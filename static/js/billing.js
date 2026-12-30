/* Counter billing page: add products, automatic totals, choose payment method, receipt. */
(function () {
    "use strict";

    document.addEventListener("DOMContentLoaded", () => {
        const S = window.SmartMart;
        const { $, $$, api, money, formatNumber, escapeHtml, icon, toast, confirmAction } = S;

        const state = {
            products: [],
            categories: [],
            cart: new Map(),
            category: "all",
            payment: "Cash",
            submitting: false,
            loaded: false
        };

        const els = {
            search: $("#bill-search"),
            categories: $("#billing-categories"),
            products: $("#billing-products"),
            cartItems: $("#cart-items"),
            customer: $("#bill-customer"),
            discount: $("#bill-discount"),
            subtotal: $("#cart-subtotal"),
            total: $("#cart-total"),
            itemCount: $("#cart-item-count"),
            clearButton: $("#clear-cart-btn"),
            completeButton: $("#complete-sale-btn"),
            completeLabel: $("#complete-sale-btn .btn-label"),
            paymentOptions: $("#payment-options"),
            qrNote: $("#qr-payment-note"),
            error: $("#billing-error")
        };

        bindEvents();
        loadProducts(false);

        function bindEvents() {
            els.search.addEventListener("input", renderProducts);
            els.customer.addEventListener("keydown", (event) => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    els.discount.focus();
                }
            });

            els.categories.addEventListener("click", (event) => {
                const chip = event.target.closest("[data-category]");
                if (!chip) return;
                state.category = chip.dataset.category;
                renderCategories();
                renderProducts();
            });

            els.products.addEventListener("click", (event) => {
                if (event.target.closest("[data-retry]")) {
                    loadProducts(false);
                    return;
                }
                const tile = event.target.closest("[data-product-id]");
                if (!tile || tile.disabled) return;
                addToCart(Number(tile.dataset.productId));
            });

            els.cartItems.addEventListener("click", (event) => {
                const button = event.target.closest("[data-cart-action]");
                const row = event.target.closest("[data-cart-id]");
                if (!button || !row) return;
                const productId = Number(row.dataset.cartId);
                const action = button.dataset.cartAction;
                if (action === "remove") removeFromCart(productId);
                if (action === "inc") changeQuantity(productId, 1);
                if (action === "dec") changeQuantity(productId, -1);
            });

            els.discount.addEventListener("input", renderTotals);
            els.discount.addEventListener("blur", () => {
                const subtotal = getSubtotal();
                let value = Number(els.discount.value);
                if (!Number.isFinite(value) || value < 0) value = 0;
                if (value > subtotal) value = subtotal;
                els.discount.value = value ? String(Math.round(value * 100) / 100) : "0";
                renderTotals();
            });

            els.paymentOptions.addEventListener("click", (event) => {
                const option = event.target.closest("[data-payment]");
                if (!option) return;
                state.payment = option.dataset.payment;
                hideBillingError();
                syncPaymentOptions();
                renderTotals();
            });

            els.clearButton.addEventListener("click", clearBill);
            els.completeButton.addEventListener("click", completeSale);
        }

        /* ----- Catalog ------------------------------------------------------ */

        async function loadProducts(showSkeleton = true) {
            if (showSkeleton) renderCatalogSkeleton();
            els.error.hidden = true;
            try {
                const data = await api("/api/products");
                state.products = data.products;
                state.categories = data.categories;
                state.loaded = true;
                reconcileCart();
                if (state.category !== "all" && !state.categories.includes(state.category)) state.category = "all";
                renderCategories();
                renderProducts();
                renderCart();
            } catch (error) {
                els.products.innerHTML = `<div class="catalog-empty">
                    <strong>Could not load products</strong>
                    <span>${escapeHtml(error.message)}</span>
                    <button type="button" class="btn btn-secondary btn-sm" data-retry>Try again</button>
                </div>`;
                toast(error.message, "error");
            }
        }

        function renderCatalogSkeleton() {
            els.products.innerHTML = Array.from({ length: 6 }, () => `<div class="product-tile tile-skeleton" aria-hidden="true"></div>`).join("");
        }

        function reconcileCart() {
            let adjusted = false;
            for (const [productId, quantity] of Array.from(state.cart.entries())) {
                const product = state.products.find((item) => item.id === productId);
                if (!product || product.stock <= 0) {
                    state.cart.delete(productId);
                    adjusted = true;
                } else if (quantity > product.stock) {
                    state.cart.set(productId, product.stock);
                    adjusted = true;
                }
            }
            if (adjusted) toast("Some quantities were adjusted to match available stock.", "info");
        }

        function renderCategories() {
            const categories = [{ value: "all", label: "All items" }, ...state.categories.map((category) => ({ value: category, label: category }))];
            els.categories.innerHTML = categories.map((category) => `<button type="button" class="category-chip${state.category === category.value ? " active" : ""}" data-category="${escapeHtml(category.value)}" aria-pressed="${state.category === category.value}">${escapeHtml(category.label)}</button>`).join("");
        }

        function renderProducts() {
            if (!state.loaded) return;
            const query = els.search.value.trim().toLowerCase();
            const visible = state.products.filter((product) => {
                const matchesCategory = state.category === "all" || product.category === state.category;
                const matchesQuery = !query || [product.name, product.sku, product.category]
                    .some((value) => String(value).toLowerCase().includes(query));
                return matchesCategory && matchesQuery;
            });

            if (!visible.length) {
                const hasAny = state.products.length > 0;
                els.products.innerHTML = `<div class="catalog-empty">
                    <strong>${hasAny ? "No products match your search" : "No products in inventory"}</strong>
                    <span>${hasAny ? "Try another search or pick a different category." : "Add products from the Products page before creating a bill."}</span>
                </div>`;
                return;
            }

            els.products.innerHTML = visible.map((product) => {
                const inCart = state.cart.get(product.id) || 0;
                const isOut = product.stock_status === "out";
                const stockLabel = isOut ? "Out of stock" : product.stock_status === "low" ? `${product.stock} left` : `${product.stock} in stock`;
                return `<button type="button" class="product-tile${inCart ? " in-cart" : ""}${isOut ? " is-out" : ""}" data-product-id="${product.id}" ${isOut ? "disabled" : ""} aria-label="Add ${escapeHtml(product.name)} to bill, ${money(product.price)} each">
                    <span class="tile-top">
                        <span class="tile-cat">${escapeHtml(product.category)}</span>
                        <span class="tile-stock ${product.stock_status}">${escapeHtml(stockLabel)}</span>
                    </span>
                    <span class="tile-name">${escapeHtml(product.name)}</span>
                    <span class="tile-sku">${escapeHtml(product.sku)}</span>
                    <span class="tile-bottom">
                        <span class="tile-price">${money(product.price)}</span>
                        <span class="tile-add">${icon("plus")}</span>
                    </span>
                    ${inCart ? `<span class="tile-qty" title="${inCart} in current bill">${inCart}</span>` : ""}
                </button>`;
            }).join("");
        }

        /* ----- Cart --------------------------------------------------------- */

        function getProduct(productId) {
            return state.products.find((item) => item.id === productId);
        }

        function addToCart(productId) {
            const product = getProduct(productId);
            if (!product) return false;
            const current = state.cart.get(productId) || 0;
            if (product.stock <= 0) {
                toast(`${product.name} is out of stock.`, "error");
                return false;
            }
            if (current + 1 > product.stock) {
                toast(`Only ${product.stock} ${product.stock === 1 ? "unit" : "units"} of ${product.name} available.`, "error");
                return false;
            }
            state.cart.set(productId, current + 1);
            hideBillingError();
            renderProducts();
            renderCart();
            return true;
        }

        function changeQuantity(productId, delta) {
            const product = getProduct(productId);
            const current = state.cart.get(productId);
            if (!product || current === undefined) return;
            const next = current + delta;
            if (next <= 0) {
                removeFromCart(productId);
                return;
            }
            if (next > product.stock) {
                toast(`Only ${product.stock} ${product.stock === 1 ? "unit" : "units"} of ${product.name} available.`, "error");
                return;
            }
            state.cart.set(productId, next);
            hideBillingError();
            renderProducts();
            renderCart();
        }

        function removeFromCart(productId) {
            state.cart.delete(productId);
            hideBillingError();
            renderProducts();
            renderCart();
        }

        function cartLines() {
            return Array.from(state.cart.entries()).map(([productId, quantity]) => {
                const product = getProduct(productId);
                return product ? { product, quantity, lineTotal: Math.round(product.price * quantity * 100) / 100 } : null;
            }).filter(Boolean);
        }

        function getSubtotal() {
            return Math.round(cartLines().reduce((sum, line) => sum + line.lineTotal, 0) * 100) / 100;
        }

        function getRawDiscount() {
            const value = Number(els.discount.value);
            return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0;
        }

        function renderCart() {
            const lines = cartLines();
            const totalUnits = lines.reduce((sum, line) => sum + line.quantity, 0);

            if (!lines.length) {
                els.cartItems.innerHTML = `<div class="cart-empty">
                    <span class="cart-empty-icon">${icon("cart")}</span>
                    <strong>Your bill is empty</strong>
                    <span>Tap products on the left to start adding items.</span>
                </div>`;
            } else {
                els.cartItems.innerHTML = lines.map(({ product, quantity, lineTotal }) => `<div class="cart-item" data-cart-id="${product.id}">
                    <div class="cart-item-top">
                        <div class="cart-item-info">
                            <strong>${escapeHtml(product.name)}</strong>
                            <span>${money(product.price)} / ${escapeHtml(product.unit)} · ${escapeHtml(product.sku)}</span>
                        </div>
                        <button type="button" class="cart-remove" data-cart-action="remove" aria-label="Remove ${escapeHtml(product.name)} from bill" title="Remove item">${icon("x")}</button>
                    </div>
                    <div class="cart-item-bottom">
                        <div class="qty-stepper">
                            <button type="button" class="qty-btn" data-cart-action="dec" aria-label="Decrease quantity of ${escapeHtml(product.name)}">${icon("minus")}</button>
                            <span class="qty-value" aria-live="polite">${quantity}</span>
                            <button type="button" class="qty-btn" data-cart-action="inc" aria-label="Increase quantity of ${escapeHtml(product.name)}" ${quantity >= product.stock ? "disabled" : ""}>${icon("plus")}</button>
                        </div>
                        <strong class="cart-item-total">${money(lineTotal)}</strong>
                    </div>
                </div>`).join("");
            }

            els.itemCount.textContent = totalUnits ? `(${formatNumber(totalUnits)} ${totalUnits === 1 ? "item" : "items"})` : "";
            renderTotals();
        }

        function renderTotals() {
            const subtotal = getSubtotal();
            const rawDiscount = getRawDiscount();
            const appliedDiscount = Math.min(rawDiscount, subtotal);
            const total = Math.max(0, Math.round((subtotal - appliedDiscount) * 100) / 100);

            els.subtotal.textContent = money(subtotal);
            els.total.textContent = money(total);
            els.clearButton.disabled = state.cart.size === 0 || state.submitting;
            els.completeButton.disabled = state.cart.size === 0 || state.submitting;
            els.completeButton.classList.toggle("is-loading", state.submitting);
            if (els.completeLabel) {
                els.completeLabel.textContent = state.submitting
                    ? "Completing bill…"
                    : (state.payment === "UPI" ? "Complete bill & show QR" : "Complete bill");
            }
        }

        function syncPaymentOptions() {
            if (els.qrNote) els.qrNote.hidden = state.payment !== "UPI";
            els.paymentOptions.querySelectorAll("[data-payment]").forEach((option) => {
                const active = option.dataset.payment === state.payment;
                option.classList.toggle("active", active);
                option.setAttribute("aria-checked", String(active));
            });
        }

        function showBillingError(message) {
            els.error.textContent = message;
            els.error.hidden = false;
        }

        function hideBillingError() {
            els.error.hidden = true;
            els.error.textContent = "";
        }

        /* ----- Clear & complete --------------------------------------------- */

        async function clearBill() {
            if (!state.cart.size || state.submitting) return;
            const confirmed = await confirmAction({
                title: "Clear this bill?",
                message: "All items, the discount and customer name will be removed from the current bill.",
                confirmText: "Clear bill",
                cancelText: "Keep items"
            });
            if (!confirmed) return;
            resetBill();
            renderProducts();
            renderCart();
        }

        function resetBill() {
            state.cart.clear();
            state.payment = "Cash";
            els.customer.value = "";
            els.discount.value = "0";
            hideBillingError();
            syncPaymentOptions();
        }

        async function completeSale() {
            if (!state.cart.size || state.submitting) return;
            hideBillingError();

            const subtotal = getSubtotal();
            const rawDiscount = getRawDiscount();
            if (rawDiscount > subtotal) {
                showBillingError("Discount cannot be more than the bill subtotal.");
                els.discount.focus();
                return;
            }

            const payload = {
                customer_name: els.customer.value.trim(),
                payment_method: state.payment,
                discount: rawDiscount,
                items: Array.from(state.cart.entries()).map(([productId, quantity]) => ({ product_id: productId, quantity }))
            };

            state.submitting = true;
            renderTotals();

            try {
                const data = await api("/api/sales", { method: "POST", body: payload });
                resetBill();
                renderTotals();
                S.showReceipt(data.sale);
                toast(data.message || "Sale completed.", "success");
                S.refreshAlertBadge();
                S.refreshNotifications();
                S.notifyStockAlerts(data.stock_alerts || []);
                await loadProducts(false);
            } catch (error) {
                showBillingError(error.message);
                toast(error.message, "error");
                if (error.status === 409 || error.status === 404) {
                    await loadProducts(false);
                }
            } finally {
                state.submitting = false;
                renderTotals();
            }
        }
    });
})();
