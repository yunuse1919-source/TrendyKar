import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDatabase } from "./db.js";

const config = loadConfig();
const db = createDatabase(config.DATABASE_PATH);
const app = createApp(db, config);

const server = app.listen(config.PORT, config.HOST, () => {
  console.log(
    JSON.stringify({
      level: "info",
      msg: "TrendyKâr backend started",
      host: config.HOST,
      port: config.PORT,
      env: config.NODE_ENV,
      database: config.DATABASE_PATH,
    }),
  );
});

function shutdown(signal: string): void {
  console.log(JSON.stringify({ level: "info", msg: "Shutting down gracefully", signal }));
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close errors during exit
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
