import app from "./src/app.js";
import chalk from "chalk";
import os from "os";
import { config } from "./src/config/index.js";
import { getStorageStats } from "./src/services/storage.js";

const server = app.listen(config.PORT, "0.0.0.0", async () => {
    console.clear();

    const stats = await getStorageStats();

    console.log(chalk.green.bold("========================================"));
    console.log(chalk.green.bold("🚀 DevDrop | Files Server"));
    console.log(chalk.green.bold("========================================"));

    console.log(`${chalk.cyan("🌐 • Domain : ")} ${config.DOMAIN}`);
    console.log(`${chalk.cyan("📡 • Port   : ")} ${config.PORT}`);
    console.log(`${chalk.cyan("📠 • Host   : ")} ${os.hostname()}`);
    console.log(`${chalk.cyan("📁 • Files  : ")} ${stats.totalFiles}`);
    console.log(`${chalk.cyan("💾 • Size   : ")} ${stats.totalSizeFormatted}`);

    console.log(chalk.green.bold("========================================\n"));
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
    console.log(chalk.red("\n🛑 Shutting down server..."));
    server.close(() => process.exit(0));
}