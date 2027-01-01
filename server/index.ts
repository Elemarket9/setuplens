import http from "node:http";
import { Quota } from "./access.js";
import { createApp } from "./app.js";
import { attachLiveWebSocketServer } from "./live.js";

const quota = new Quota();
const port = Number(process.env.PORT || 8787);
const server = http.createServer(createApp(quota));
attachLiveWebSocketServer(server, quota);
server.listen(port, "0.0.0.0", () => {
  console.log(`FixEye server listening on http://127.0.0.1:${port} (WS /api/live ready)`);
});
