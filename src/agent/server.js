import { WebSocketServer } from "ws";
const PORT = Number(process.env.PORT ?? 8765);
const HOST = process.env.HOST ?? "127.0.0.1";
const wss = new WebSocketServer({host: HOST, port: PORT});
wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    // TODO: route to loop.js
  });
});
console.log("agent backend on ws://" + HOST + ":" + PORT);
