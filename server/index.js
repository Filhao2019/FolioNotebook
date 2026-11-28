import { createApp } from "./app.js";
const host = process.env.HOST || "127.0.0.1",
  port = Number(process.env.PORT || 4310);
const origin =
  process.env.APP_ORIGIN ||
  `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`;
const app = await createApp({
  origin,
  localDrive: host === "127.0.0.1" || host === "localhost",
});
app.server.listen(port, host, () => console.log(`Folio is ready at ${origin}`));
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
