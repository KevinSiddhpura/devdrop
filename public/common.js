export const session = { token: null };
export const $ = (id) => document.getElementById(id);

let statusTimer;

// File names are untrusted, so text only ever goes in through textContent.
export function element(tag, properties = {}, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
}

export function say(message) {
    $("status").textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => ($("status").textContent = ""), 4000 + message.length * 40);
}

export function formatBytes(bytes) {
    const units = ["bytes", "KB", "MB", "GB", "TB"];
    let unit = 0;
    while (bytes >= 1024 && unit < units.length - 1) {
        bytes /= 1024;
        unit++;
    }
    return `${unit && bytes < 10 ? bytes.toFixed(1) : Math.round(bytes)} ${units[unit]}`;
}

export async function api(path, { headers, ...options } = {}) {
    let response;
    try {
        response = await fetch(path, { ...options, headers: { ...headers, Authorization: `Bearer ${session.token}` } });
    } catch {
        throw new Error("Could not reach the server. Check your connection and try again.");
    }
    if (response.ok) return response;
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) {
        dispatchEvent(new CustomEvent("signed-out", { detail: "That token is not correct." }));
    }
    const error = new Error(body.error ?? `The server answered with error ${response.status}.`);
    error.needsReconnect = body.needsReconnect;
    throw error;
}

/** A button that acts on the second press. */
export function confirmButton(label, name, action) {
    const button = element("button", { type: "button", className: "danger" });
    let armed = false;
    let timer;

    const show = (next) => {
        armed = next;
        const text = armed ? `Confirm ${label.toLowerCase()}` : label;
        button.textContent = text;
        button.setAttribute("aria-label", `${text} ${name}`);
    };
    show(false);

    button.addEventListener("click", async () => {
        clearTimeout(timer);
        if (!armed) {
            show(true);
            timer = setTimeout(() => show(false), 4000);
            return;
        }
        button.disabled = true;
        try {
            await action();
        } catch (err) {
            say(err.message);
        }
        button.disabled = false;
        show(false);
    });
    return button;
}
