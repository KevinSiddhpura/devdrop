import path from "node:path";
import ms from "ms";

const PLACEHOLDER_TOKENS = new Set(["your_token_here", "your_secure_token", "your_token", "dev_token"]);
const SIZE_UNITS = { "": 1, B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };

export class ConfigError extends Error {
    name = "ConfigError";
}

export function loadConfig(source) {
    const warnings = [];
    const env = (name) => source[name]?.trim() || undefined;

    const integer = (name, fallback, min, max = Number.MAX_SAFE_INTEGER) => {
        const value = env(name) ?? String(fallback);
        const number = Number(value);
        if (!Number.isInteger(number) || number < min || number > max) {
            throw new ConfigError(`${name} must be a whole number ${max === Number.MAX_SAFE_INTEGER ? `of at least ${min}` : `from ${min} to ${max}`}, but it is "${value}".`);
        }
        return number;
    };

    const duration = (name, fallback) => {
        const value = env(name) ?? fallback;
        const parsed = ms(value);
        if (!(parsed > 0)) {
            throw new ConfigError(`${name} must be a duration such as 30s, 15m or 1h, but it is "${value}".`);
        }
        return parsed;
    };

    const size = (name, fallback) => {
        const value = env(name) ?? fallback;
        const match = /^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB)?$/i.exec(value);
        const bytes = match && Math.floor(Number(match[1]) * SIZE_UNITS[(match[2] ?? "").toUpperCase()]);
        if (!bytes) {
            throw new ConfigError(`${name} must be a size such as 50MB or 52428800, but it is "${value}".`);
        }
        return bytes;
    };

    const boolean = (name) => {
        const value = (env(name) ?? "false").toLowerCase();
        if (["true", "1", "yes"].includes(value)) return true;
        if (["false", "0", "no"].includes(value)) return false;
        throw new ConfigError(`${name} must be true or false, but it is "${value}".`);
    };

    const token = (name) => {
        const value = env(name);
        if (value && PLACEHOLDER_TOKENS.has(value.toLowerCase())) {
            throw new ConfigError(`${name} is still the example value. Run "npm run setup", or set your own random token.`);
        }
        if (value && value.length < 32) {
            warnings.push(`${name} is short. Use at least 32 random characters, for example from: openssl rand -hex 32`);
        }
        return value;
    };

    const port = integer(env("SERVER_PORT") ? "SERVER_PORT" : "PORT", 3000, 0, 65535);

    let domain = env("DOMAIN") ?? `http://localhost:${port}`;
    if (!/^https?:\/\//i.test(domain)) domain = `https://${domain}`;
    if (!URL.canParse(domain)) {
        throw new ConfigError(`DOMAIN must be a web address such as https://files.example.com, but it is "${env("DOMAIN")}".`);
    }
    domain = domain.replace(/\/+$/, "");
    if (domain === "https://your-domain.com") {
        warnings.push("DOMAIN is still the example value, so the links DevDrop returns will not work.");
    }

    // With "auto", DevDrop does HTTPS itself unless DOMAIN belongs to a web server in front of it, on another port.
    const auto = env("HTTPS")?.toLowerCase() === "auto";
    const secure = domain.toLowerCase().startsWith("https:");
    const ownHttps = auto ? secure && Number(new URL(domain).port || 443) === port : boolean("HTTPS");
    if (ownHttps && !secure) throw new ConfigError(`With HTTPS=true, DOMAIN must start with https://, but it is "${domain}".`);

    const authToken = token("AUTH_TOKEN");
    if (!authToken) {
        throw new ConfigError('AUTH_TOKEN is not set. Run "npm run setup" to create a .env file with a random token.');
    }
    const uploadToken = token("UPLOAD_TOKEN");
    if (uploadToken === authToken) {
        throw new ConfigError("UPLOAD_TOKEN must be different from AUTH_TOKEN.");
    }

    return {
        PORT: port,
        HOST: env("HOST") ?? "0.0.0.0",
        DOMAIN: domain,
        // True when DevDrop answers with HTTPS itself, using its own certificate
        HTTPS: ownHttps,
        AUTH_TOKEN: authToken,
        UPLOAD_TOKEN: uploadToken,
        UPLOAD_DIR: path.resolve(env("UPLOAD_DIR") ?? "./uploads"),
        LOG_DIR: path.resolve(env("LOG_DIR") ?? "./logs"),
        MAX_FILE_SIZE: size("MAX_FILE_SIZE", "50MB"),
        // 0 deletes for good right away
        TRASH_DAYS: integer("TRASH_DAYS", 30, 0, 3650),
        RANDOM_NAMES: boolean("RANDOM_NAMES"),

        // Number of reverse proxies in front of DevDrop (Nginx, Cloudflare, etc.)
        TRUST_PROXY: integer("TRUST_PROXY", auto && secure && !ownHttps ? 1 : 0, 0),

        RATE_LIMIT_WINDOW: duration("RATE_LIMIT_WINDOW", "15m"),
        RATE_LIMIT_MAX: integer("RATE_LIMIT_MAX", 100, 1),
        UPLOAD_LIMIT_WINDOW: duration("UPLOAD_LIMIT_WINDOW", "15m"),
        UPLOAD_LIMIT_MAX: integer("UPLOAD_LIMIT_MAX", 100, 1),
        AUTH_FAIL_MAX: integer("AUTH_FAIL_MAX", 10, 1),

        WARNINGS: warnings
    };
}

export const config = loadConfig(process.env);
