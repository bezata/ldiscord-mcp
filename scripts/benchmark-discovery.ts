// Stand in for Discord desktop in the benchmark driver, outside the measured process.
// Only the handshake, authentication and the two discovery subscriptions are valid.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";

export async function discoveryFixture(root: string) {
  const dir = join(root, "dc-mcp");
  await mkdir(dir, { mode: 0o700 });
  await writeFile(
    join(dir, "desktop.json"),
    JSON.stringify({
      appId: "500",
      ownerId: "600",
      dmIndex: true,
      channels: [
        { guildId: "200", channelId: "201" },
        { guildId: "@me", channelId: "202" },
      ],
    }),
    { mode: 0o600 },
  );
  let connections = 0;
  const server = createServer((socket) => {
    connections++;
    const send = (message: unknown) => {
      const body = Buffer.from(JSON.stringify(message));
      const header = Buffer.alloc(8);
      header.writeUInt32LE(1);
      header.writeUInt32LE(body.length, 4);
      socket.write(Buffer.concat([header, body]));
    };
    let bytes: Buffer = Buffer.alloc(0);
    const events = new Set(["NOTIFICATION_CREATE", "CHANNEL_CREATE"]);
    socket.on("data", (chunk) => {
      bytes = Buffer.concat([bytes, Buffer.from(chunk)]);
      while (bytes.length >= 8) {
        const size = bytes.readUInt32LE(4) + 8;
        if (bytes.length < size) return;
        const op = bytes.readUInt32LE(0);
        const { cmd, nonce, evt } = JSON.parse(bytes.toString("utf8", 8, size));
        bytes = bytes.subarray(size);
        const user = { id: "600" };
        if (op === 0) {
          send({ cmd: "DISPATCH", evt: "READY", data: { user } });
        } else if (cmd === "AUTHENTICATE") {
          send({
            cmd,
            nonce,
            data: {
              user,
              application: { id: "500" },
              expires: new Date(Date.now() + 3600000).toISOString(),
              scopes: ["identify", "rpc", "messages.read", "rpc.notifications.read"],
            },
          });
        } else {
          assert.equal(cmd, "SUBSCRIBE", "Unexpected Discord request during idle benchmark");
          assert(events.delete(evt), "Unexpected or duplicate subscription");
          send({ cmd, nonce, data: { evt } });
          if (events.size === 0) {
            send({
              cmd: "DISPATCH",
              evt: "NOTIFICATION_CREATE",
              data: {
                channel_id: "203",
                message: { author: { id: "700", username: "example" } },
              },
            });
          }
        }
      }
    });
  });
  server.listen(join(root, "discord-ipc-0"));
  await once(server, "listening");
  return { server, connections: () => connections };
}
