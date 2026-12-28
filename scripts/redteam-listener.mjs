// Temporary HTTP listener on port 80 for the Red Team screenshot run.
// Serves a small page and accepts POST uploads, then exits on SIGTERM.
import http from "node:http";
import { writeFile } from "node:fs/promises";
const port = 80;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    if (req.method === "POST") {
      writeFile(".local/redteam/upload.log", body).catch(() => {});
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end("uploaded " + Buffer.concat(chunks).length + " bytes");
    } else {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        "<h1>HexScope RedTeam listener</h1><p>GET received: " +
          req.url +
          "</p>",
      );
    }
  });
});
server.on("error", (e) => {
  console.error("LISTENER ERROR", e.message);
  process.exit(1);
});
server.listen(port, "127.0.0.1", () => console.log("LISTENER READY " + port));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
