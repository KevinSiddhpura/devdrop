// Run with: AUTH_TOKEN=<your token> node examples/usage.js
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const TOKEN = process.env.AUTH_TOKEN;

if (!TOKEN) {
    console.error("Set AUTH_TOKEN to your DevDrop token first.");
    process.exit(1);
}

const headers = {
    Authorization: `Bearer ${TOKEN}`
};

async function run(label, fn) {
    console.log(`\n=== ${label} ===`);
    try {
        await fn();
    } catch (err) {
        console.error("❌ Error:", err.message);
    }
}

(async () => {
    console.log("🚀 DevDrop — Usage Examples\n");

    // ── Health Check ──────────────────────────────────────────
    // No auth required. Use this to verify the server is running.

    await run("Health Check", async () => {
        const res = await fetch(`${BASE_URL}/`);
        console.log("Status:", await res.json());
        // → { status: "OK" }
    });

    // ── Upload a text string ─────────────────────────────────
    // Send raw content as the request body.
    // Set x-filename to the desired filename.

    let textUrl;
    await run("Upload Text", async () => {
        const res = await fetch(`${BASE_URL}/upload`, {
            method: "POST",
            headers: {
                ...headers,
                "x-filename": "hello.txt",
                "Content-Type": "text/plain"
            },
            body: "Hello from DevDrop! 🚀"
        });

        const data = await res.json();
        textUrl = data.url;
        console.log("URL:", textUrl);
        // → { url: "http://localhost:3000/files/hello.txt", name: "hello.txt" }
    });

    // ── Upload a binary file ─────────────────────────────────
    // For files on disk, read them and send as the body.
    // With cURL:  curl -H "Authorization: Bearer TOKEN" -T photo.png http://localhost:3000/upload/

    let fileUrl;
    await run("Upload Binary", async () => {
        const content = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);

        const res = await fetch(`${BASE_URL}/upload`, {
            method: "POST",
            headers: {
                ...headers,
                "x-filename": "sample.png",
                "Content-Type": "application/octet-stream"
            },
            body: content
        });

        const data = await res.json();
        fileUrl = data.url;
        console.log("URL:", fileUrl);
    });

    // ── List all files ───────────────────────────────────────
    // Returns name, link, size, and creation date for each file, newest first.

    await run("List Files", async () => {
        const res = await fetch(`${BASE_URL}/files`, { headers });
        console.log("Files:", await res.json());
        // → [{ name: "hello.txt", url: "...", size: "22.00 Bytes", bytes: 22, created: "..." }, ...]
    });

    // ── Storage stats ────────────────────────────────────────
    // Check how much disk space uploads are using.

    await run("Storage Stats", async () => {
        const res = await fetch(`${BASE_URL}/storage`, { headers });
        console.log("Storage:", await res.json());
        // → { totalFiles: 2, totalSize: 28, totalSizeFormatted: "28.00 Bytes", maxFileSize: 52428800 }
    });

    // ── Download a file ──────────────────────────────────────
    // No auth required — just open the URL.

    if (textUrl) {
        await run("Download File", async () => {
            const res = await fetch(textUrl);
            console.log("Content:", await res.text());
            // → Hello from DevDrop! 🚀
        });
    }

    // ── Delete a file ────────────────────────────────────────

    if (fileUrl) {
        await run("Delete File", async () => {
            const fileName = fileUrl.split("/files/")[1];
            const res = await fetch(`${BASE_URL}/files/${fileName}`, {
                method: "DELETE",
                headers
            });
            console.log("Result:", await res.json());
            // → { message: "File deleted successfully" }
        });
    }

    // ── ShareX config ────────────────────────────────────────
    // Download the .sxcu file and import it into ShareX.
    // Requires auth since the config contains your token.

    await run("ShareX Config", async () => {
        const res = await fetch(`${BASE_URL}/config`, { headers });
        const config = await res.json();
        config.Headers.Authorization = "Bearer (hidden)";
        console.log("Config:", JSON.stringify(config, null, 2));
    });

    console.log("\n✅ Done! See README.md for full documentation.\n");
})();