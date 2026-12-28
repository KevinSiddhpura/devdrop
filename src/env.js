import fs from "node:fs";

// Imported first by server.js. Real environment variables win over .env.
if (fs.existsSync(".env")) process.loadEnvFile(".env");
