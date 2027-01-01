import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { WebSocketServer } from "ws";

export const code = "3497-011-2332";
export const announcement = {
  instance_name: "ABCDEF0123456789",
  commissioning_mode: 2,
  long_discriminator: 3840,
  vendor_id: 123,
  product_id: 456,
  device_type: 266,
  device_name: "Desk plug",
};

export async function startServer() {
  const dir = await mkdtemp("/tmp/matter-");
  const path = join(dir, "ws.sock");
  const server = createServer();
  const wss = new WebSocketServer({ server, path: "/ws" });
  const attributes: Record<string, unknown> = {
    "0/40/1": "Example",
    "0/40/2": 123,
    "0/40/3": "Smart Socket",
    "0/40/4": 456,
    "0/40/10": "1.0",
    "0/29/3": [3],
    "3/29/0": [{ "0": 266, "1": 1 }],
    "3/6/0": false,
  };
  const node = { node_id: 7, is_bridge: false, available: true, attributes };
  const calls: { command: string; args: Record<string, unknown> }[] = [];
  const wire: string[] = [];
  const state = {
    wire,
    services: { "matter-server": { unix: { path } } },
    fabric: "16907245679918201120",
    calls,
    node,
    savedNodes: [] as (typeof node)[],
    advertisements: [announcement],
    joined: false,
    loseReply: false,
    readbackEvent: undefined as boolean | undefined,
    reject: false,
    rejectRemoval: false,
    emit(event: string, data: unknown) {
      for (const ws of wss.clients) ws.send(JSON.stringify({ event, data }));
    },
    disconnect() {
      for (const ws of wss.clients) ws.terminate();
    },
    async stop() {
      state.disconnect();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    },
  };
  wss.on("connection", (socket, request) => {
    socket.send(
      '{"schema_version":15,"min_supported_schema_version":11,"compressed_fabric_id":' +
        state.fabric +
        "}",
    );
    socket.on("message", (raw) => {
      wire.push(raw.toString());
      const { message_id, command, args } = JSON.parse(raw.toString());
      calls.push({ command, args });
      function reply(result: unknown) {
        socket.send(JSON.stringify({ message_id, result }));
      }
      switch (command) {
        case "start_listening":
          return reply([...state.savedNodes, ...(state.joined ? [node] : [])]);
        case "discover_commissionable_nodes":
          return reply(state.advertisements);
        case "parse_onboarding_payload":
          return reply({
            type: "manual",
            short_discriminator: 15,
            setup_pin_code: 20202021,
          });
        case "commission_on_network":
          if (state.reject)
            return socket.send(
              JSON.stringify({
                message_id,
                error_code: 1,
                reason: "passcode-mismatch",
                details: "sensitive",
              }),
            );
          state.joined = true;
          state.advertisements = [];
          if (state.loseReply) return socket.terminate();
          state.emit("node_added", node);
          return reply(node);
        case "device_command":
          (
            state.savedNodes.find((n) => n.node_id === args.node_id) ?? node
          ).attributes["3/6/0"] = args.command_name === "On";
          return reply(null);
        case "read_attribute":
          // Deliver the reply and following event in the same received batch.
          request.socket.cork();
          reply({
            "3/6/0": (
              state.savedNodes.find((n) => n.node_id === args.node_id) ?? node
            ).attributes["3/6/0"],
          });
          if (state.readbackEvent !== undefined) {
            attributes["3/6/0"] = state.readbackEvent;
            state.emit("attribute_updated", [
              node.node_id,
              "3/6/0",
              state.readbackEvent,
            ]);
          }
          request.socket.uncork();
          return;
        case "remove_node":
          if (state.rejectRemoval)
            return socket.send(
              JSON.stringify({
                message_id,
                error_code: 1,
                details: "sensitive",
              }),
            );
          state.joined = false;
          state.emit("node_removed", node.node_id);
          return reply(null);
        default:
          throw new Error("Unexpected command " + command);
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.on("error", reject);
    server.listen(path, resolve);
  });
  return state;
}
