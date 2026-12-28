import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "../config/index.js";
import { providers, requestTokens, saveConnection } from "./accounts.js";
import { CloudError } from "./errors.js";

const LIFETIME_MS = 10 * 60 * 1000;
const MAX_PENDING = 100;
const pending = new Map();

const random = () => randomBytes(32).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest();

export const callbackUrl = (provider) => `${config.DOMAIN}/cloud/callback/${provider.id}`;

export function findProvider(id) {
    const provider = Object.hasOwn(providers, id) ? providers[id] : null;
    if (!provider) throw new CloudError(404, "Unknown cloud service.");
    if (!provider.enabled()) throw new CloudError(400, `${provider.name} is not set up on this server yet.`);
    return provider;
}

/**
 * Starts a sign-in. The secret goes into a cookie, so that only the browser that
 * started it can finish it. Otherwise a link could trick someone into connecting
 * their drive to another person's DevDrop.
 */
export function startSignIn(providerId) {
    const provider = findProvider(providerId);
    for (const [state, { expires }] of pending) if (expires < Date.now()) pending.delete(state);
    if (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);

    const state = random();
    const verifier = random();
    const secret = random();
    pending.set(state, { provider, verifier, secret: digest(secret), expires: Date.now() + LIFETIME_MS });

    const url = new URL(provider.authorizeUrl());
    url.search = new URLSearchParams({
        client_id: provider.client().client_id,
        redirect_uri: callbackUrl(provider),
        response_type: "code",
        scope: provider.scope(),
        state,
        code_challenge: digest(verifier).toString("base64url"),
        code_challenge_method: "S256",
        ...provider.authorizeParams
    });
    return { url: url.href, secret, lifetime: LIFETIME_MS };
}

export async function finishSignIn(providerId, { state, code, error }, secret) {
    const provider = findProvider(providerId);
    const attempt = typeof state === "string" ? pending.get(state) : undefined;
    const valid =
        attempt &&
        attempt.provider === provider &&
        attempt.expires > Date.now() &&
        secret &&
        timingSafeEqual(digest(secret), attempt.secret);
    if (!valid) throw new CloudError(400, "This sign-in has expired. Connect the account again.");
    pending.delete(state);

    if (error === "access_denied") throw new CloudError(400, `${provider.name} was not connected, because access was not allowed.`);
    if (error || typeof code !== "string") throw new CloudError(400, `${provider.name} could not complete the sign-in.`);

    const tokens = await requestTokens(provider, {
        grant_type: "authorization_code",
        code,
        code_verifier: attempt.verifier,
        redirect_uri: callbackUrl(provider)
    });
    return saveConnection(provider, tokens);
}
