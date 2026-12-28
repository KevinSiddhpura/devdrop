import fs from "node:fs";
import path from "node:path";
import { styleText } from "node:util";
import { config } from "../config/index.js";

// Control characters could forge log lines or run terminal escape sequences.
const printable = (value) => value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");

export function logger(req, res, next) {
    const start = Date.now();

    res.on("close", () => {
        const now = new Date();
        const status = res.writableFinished ? res.statusCode : "aborted";
        const duration = `${Date.now() - start}ms`;
        const filename = req.method === "POST" ? req.headers["x-filename"] : undefined;
        const target = printable(req.originalUrl + (filename ? ` (${filename})` : ""));

        const color = status === "aborted" || status >= 400 ? "red" : "green";
        console.log(
            styleText("gray", now.toLocaleTimeString()),
            styleText("yellow", req.method),
            styleText("cyan", target),
            styleText(color, String(status)),
            styleText("gray", duration)
        );

        const line = `${now.toISOString()} ${req.ip} ${req.method} ${target} ${status} ${duration}\n`;
        const logFile = path.join(config.LOG_DIR, `${now.toISOString().slice(0, 10)}.log`);
        fs.appendFile(logFile, line, (err) => {
            if (err) console.error("Failed to write log:", err.message);
        });
    });

    next();
}
