import fs from "fs/promises";
import path from "path";
import { config } from "../config/index.js";
import { formatBytes } from "../utils/helpers.js";

export async function ensureDirs() {
    await fs.mkdir(config.UPLOAD_DIR, { recursive: true });
    await fs.mkdir(config.LOG_DIR, { recursive: true });
}

export async function getStorageStats() {
    const files = await fs.readdir(config.UPLOAD_DIR);

    let totalSize = 0;

    for (const file of files) {
        const stats = await fs.stat(path.join(config.UPLOAD_DIR, file));
        totalSize += stats.size;
    }

    return {
        totalFiles: files.length,
        totalSize,
        totalSizeFormatted: formatBytes(totalSize)
    };
}