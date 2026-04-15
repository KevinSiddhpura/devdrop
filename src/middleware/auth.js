import chalk from "chalk";
import { config } from "../config/index.js";

export function authMiddleware(req, res, next) {
    const auth = req.headers.authorization;

    if (!auth || auth !== `Bearer ${config.AUTH_TOKEN}`) {
        console.log(chalk.red(`❌ Unauthorized: ${req.ip}`));
        return res.status(401).json({ error: "Unauthorized" });
    }

    next();
}