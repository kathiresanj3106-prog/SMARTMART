/* Auth pages: show/hide password toggles and submit feedback for sign-in, forgot and reset forms. */
(function () {
    "use strict";

    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
    const AUTH_FORMS = "form#login-form, form#forgot-form, form#reset-form";

    document.addEventListener("DOMContentLoaded", () => {
        $$(".password-toggle").forEach((toggle) => {
            const target = document.getElementById(toggle.dataset.target || "");
            if (!target) return;
            const eye = $("use", toggle);
            toggle.addEventListener("click", () => {
                const show = target.type === "password";
                target.type = show ? "text" : "password";
                toggle.setAttribute("aria-pressed", String(show));
                const baseLabel = show ? "Hide password" : "Show password";
                const custom = toggle.dataset.label;
                toggle.setAttribute("aria-label", custom ? `${baseLabel} (${custom})` : baseLabel);
                if (eye) eye.setAttribute("href", show ? "#i-eye-off" : "#i-eye");
                target.focus();
            });
        });

        $$(AUTH_FORMS).forEach((form) => {
            const submit = $("button[type=submit]", form);
            if (!submit) return;
            form.addEventListener("submit", () => {
                const label = $(".btn-label", submit);
                if (label && submit.dataset.loadingText) label.textContent = submit.dataset.loadingText;
                submit.classList.add("is-loading");
                submit.disabled = true;
            });
        });

        window.addEventListener("pageshow", (event) => {
            if (!event.persisted) return;
            $$(AUTH_FORMS).forEach((form) => {
                const submit = $("button[type=submit]", form);
                if (!submit) return;
                submit.disabled = false;
                submit.classList.remove("is-loading");
                const label = $(".btn-label", submit);
                if (label && !label.dataset.idleText) label.dataset.idleText = label.textContent;
                if (label && label.dataset.idleText) label.textContent = label.dataset.idleText;
            });
        });

        const hasError = Boolean($("#login-error") || $("#forgot-error"));
        const answer = $("#answer");
        const username = $("#username");
        const password = $("#password");
        if (answer) {
            answer.focus({ preventScroll: true });
        } else if (hasError && password) {
            password.focus({ preventScroll: true });
        } else if (username && !username.value) {
            username.focus({ preventScroll: true });
        }
    });
})();
