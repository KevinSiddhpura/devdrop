import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { decrypt, encrypt } from "./crypto.js";
import { CloudError } from "./errors.js";
import { google } from "./google.js";
import { onedrive } from "./onedrive.js";
import { allAccounts, saveAccounts } from "./state.js";

export const providers = { google, onedrive };

const RETRIES = 3;
const MAX_WAIT_MS = 10_000;

// Access tokens live for about an hour and are only kept in memory.
const accessTokens = new Map();
const refreshes = new Map();

const describe = ({ id, provider, label, needsReconnect, connected }) => ({
    id,
    provider,
    providerName: providers[provider].name,
    label,
    needsReconnect: Boolean(needsReconnect),
    connected
});

export const listAccounts = () => allAccounts().map(describe);

function findAccount(id) {
    const account = allAccounts().find((candidate) => candidate.id === id);
    if (!account) throw new CloudError(404, "That account is not connected.");
    return account;
}

const changeAccount = (id, change) =>
    saveAccounts(allAccounts().map((account) => (account.id === id ? { ...account, ...change } : account)));

/** Asks a provider for tokens, either for a sign-in code or for a refresh token. */
export async function requestTokens(provider, grant) {
    let response;
    try {
        response = await fetch(provider.tokenUrl(), {
            method: "POST",
            body: new URLSearchParams({ ...provider.client(), ...grant }),
            signal: AbortSignal.timeout(30_000)
        });
    } catch {
        throw new CloudError(502, `Could not reach ${provider.name}. Try again.`);
    }
    const body = await response.json().catch(() => ({}));
    if (response.ok && body.access_token) return body;

    // The description can hold account details, so it goes to the server's console only
    console.error(`${provider.name} refused a token request: ${body.error ?? response.status} ${body.error_description ?? ""}`);
    throw new CloudError(502, `${provider.name} refused the sign-in (${body.error ?? response.status}).`, { code: body.error });
}

const keepAccessToken = (id, tokens) =>
    accessTokens.set(id, { value: tokens.access_token, expires: Date.now() + (Number(tokens.expires_in) - 60) * 1000 });

/** Stores a new account, or renews it when the same one is connected again. */
export async function saveConnection(provider, tokens) {
    provider.checkGrant(tokens);
    if (!tokens.refresh_token) throw new CloudError(502, `${provider.name} did not allow lasting access. Try again.`);

    const { subject, label } = await provider.profile((url, options) =>
        send(provider, tokens.access_token, url, options).then((response) => checked(provider, response))
    );
    const existing = allAccounts().find((account) => account.provider === provider.id && account.subject === subject);
    const id = existing?.id ?? randomUUID();
    const account = {
        id,
        provider: provider.id,
        subject,
        label,
        refreshToken: encrypt(tokens.refresh_token, id),
        connected: existing?.connected ?? new Date().toISOString()
    };

    keepAccessToken(id, tokens);
    await saveAccounts(existing ? allAccounts().map((old) => (old.id === id ? account : old)) : [...allAccounts(), account]);
    return describe(account);
}

/** Forgets an account. Returns whether the provider was also told to end the access. */
export async function disconnect(id) {
    const account = findAccount(id);
    const provider = providers[account.provider];

    accessTokens.delete(id);
    await saveAccounts(allAccounts().filter((other) => other.id !== id));

    if (!provider.revoke) return false;
    try {
        await provider.revoke(decrypt(account.refreshToken, id));
        return true;
    } catch (err) {
        console.error(`Could not end ${provider.name} access:`, err.message);
        return false;
    }
}

async function refresh(id) {
    const account = findAccount(id);
    const provider = providers[account.provider];
    const mustReconnect = async () => {
        await changeAccount(id, { needsReconnect: true });
        return new CloudError(409, `${provider.name} no longer accepts the saved sign-in for ${account.label}. Connect it again.`, {
            needsReconnect: true
        });
    };

    let refreshToken;
    try {
        refreshToken = decrypt(account.refreshToken, id);
    } catch {
        // CLOUD_ENCRYPTION_KEY was changed
        throw await mustReconnect();
    }

    let tokens;
    try {
        tokens = await requestTokens(provider, { grant_type: "refresh_token", refresh_token: refreshToken });
    } catch (err) {
        throw err.details?.code === "invalid_grant" ? await mustReconnect() : err;
    }

    // Microsoft replaces the refresh token on every use
    const isCurrent = allAccounts().find((other) => other.id === id)?.refreshToken === account.refreshToken;
    if (isCurrent && tokens.refresh_token) await changeAccount(id, { refreshToken: encrypt(tokens.refresh_token, id) });
    keepAccessToken(id, tokens);
    return tokens.access_token;
}

async function accessToken(id) {
    const cached = accessTokens.get(id);
    if (cached && cached.expires > Date.now()) return cached.value;

    // Requests that arrive together share one refresh
    if (!refreshes.has(id)) refreshes.set(id, refresh(id).finally(() => refreshes.delete(id)));
    return refreshes.get(id);
}

async function send(provider, token, url, { headers, ...options } = {}) {
    // The limit covers the wait for an answer, not a long download that follows it
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 60_000);
    try {
        return await fetch(url, { ...options, headers: { ...headers, Authorization: `Bearer ${token}` }, signal: abort.signal });
    } catch {
        throw new CloudError(502, `Could not reach ${provider.name}. Try again.`);
    } finally {
        clearTimeout(timer);
    }
}

async function checked(provider, response) {
    if (response.ok) return response;
    const body = await response.json().catch(() => ({}));
    const reason = body.error?.message ?? `error ${response.status}`;
    const messages = {
        403: `${provider.name} does not allow this: ${reason}`,
        404: "That item no longer exists.",
        409: "An item with that name already exists there.",
        429: `${provider.name} is receiving too many requests. Try again in a minute.`,
        507: `${provider.name} is out of space.`
    };
    const status = response.status in messages ? response.status : response.status === 400 ? 400 : 502;
    throw new CloudError(status, messages[response.status] ?? `${provider.name} could not do this: ${reason}`);
}

const isRateLimit = async (response) => {
    if (response.status === 429 || response.status === 503) return true;
    // Google also reports its rate limits as 403
    if (response.status !== 403) return false;
    const body = await response.clone().json().catch(() => ({}));
    return body.error?.errors?.some(({ reason }) => /rateLimitExceeded/i.test(reason)) ?? false;
};

/** Returns the provider and a fetch that signs in as the account. */
export function connect(id) {
    const provider = providers[findAccount(id).provider];

    const request = async (url, options) => {
        let renewed = false;
        for (let attempt = 0; ; attempt++) {
            const response = await send(provider, await accessToken(id), url, options);
            if (response.status === 401 && !renewed) {
                await response.body?.cancel();
                accessTokens.delete(id);
                renewed = true;
                continue;
            }
            if (attempt < RETRIES && (await isRateLimit(response))) {
                await response.body?.cancel();
                const asked = Number(response.headers.get("retry-after")) * 1000;
                await sleep(Math.min(asked || 500 * 2 ** attempt, MAX_WAIT_MS));
                continue;
            }
            return checked(provider, response);
        }
    };
    return { provider, request };
}
