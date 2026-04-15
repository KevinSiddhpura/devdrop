import chalk from "chalk";
import fs from "fs";
import path from "path";
import { config } from "../config/index.js";

export function logger(req, res, next) {
    const start = Date.now();

    res.on("finish", () => {
        const now = new Date();
        const time = now.toLocaleTimeString();
        const duration = Date.now() - start;

        let extra = "";

        if (req.method === "POST" && req.url.startsWith("/upload")) {
            const filename = req.headers["x-filename"];
            if (filename) extra = ` → ${filename}`;
        }

        if (req.method === "GET" && req.url === "/files") {
            extra = " → listing files";
        }

        if (req.method === "DELETE" && req.url.startsWith("/files/")) {
            const name = req.url.split("/files/")[1];
            extra = ` → ${name}`;
        }

        if (req.method === "GET" && req.url === "/storage") {
            extra = " → storage stats";
        }

        if (req.method === "GET" && req.url === "/config") {
            extra = " → ShareX config";
        }

        const logLine = `${time} ${req.method} ${req.url}${extra} ${res.statusCode} (${duration}ms)`;

        console.log(
            `${chalk.gray(time)} ${chalk.yellow(req.method)} ${chalk.cyan(req.url)}${chalk.green(extra)} ${chalk.gray(`(${duration}ms)`)}`
        );

        const dateStr = now.toISOString().split("T")[0];
        const logFile = path.join(config.LOG_DIR, `${dateStr}.log`);
        fs.appendFile(logFile, logLine + "\n", (err) => {
            if (err) console.error(chalk.red("Failed to write log:"), err.message);
        });
    });

    next();
}