import { describe, expect, it } from "vitest";
import { interview, type NodeData } from "../src/protocol.js";

function plug(): NodeData {
  return {
    node_id: "7",
    available: true,
    is_bridge: false,
    attributes: {
      "0/29/3": [3],
      "3/29/0": [{ "0": 266, "1": 1 }],
      "3/6/0": false,
    },
  };
}

describe("a commissioned node's interview", () => {
  it("identifies the plug endpoint after its state arrives", () => {
    expect(interview(plug())).toBe(3);
  });
  it.each(["3/29/0", "3/6/0"])("waits for a missing %s attribute", (path) => {
    const node = plug();
    delete node.attributes[path];
    expect(interview(node)).toBe("incomplete");
  });
  it("waits for descriptors when the node is offline", () => {
    expect(interview({ ...plug(), available: false })).toBe("incomplete");
  });
  it("rejects a confirmed bridge or an incompatible endpoint", () => {
    expect(interview({ ...plug(), is_bridge: true })).toBe("unsupported");
    const node = plug();
    node.attributes["3/29/0"] = [{ "0": 256, "1": 1 }];
    expect(interview(node)).toBe("unsupported");
    delete node.attributes["0/29/3"];
    expect(interview(node)).toBe("incomplete");
  });
});
