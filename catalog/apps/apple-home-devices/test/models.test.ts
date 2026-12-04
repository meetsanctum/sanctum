import { describe, expect, it } from "vitest";

import { isHomePodName, kindOf, modelName } from "../src/models.js";

describe("models", () => {
  it("tells Apple TVs and HomePods from other AirPlay devices", () => {
    expect(kindOf("AppleTV14,1")).toBe("tv");
    expect(kindOf("AppleTV5,3")).toBe("tv");
    expect(kindOf("AppleTV3,2")).toBeNull();
    expect(kindOf("AudioAccessory5,1")).toBe("homepod");
    expect(kindOf("Mac16,10")).toBeNull();
  });

  it("names models as Apple sells them", () => {
    expect(modelName("AppleTV6,2")).toBe("Apple TV 4K");
    expect(modelName("AppleTV99,1")).toBe("Apple TV");
    expect(modelName("AudioAccessory6,1")).toBe("HomePod (2nd generation)");
    expect(modelName("AudioAccessory11,1")).toBe(
      "HomePod mini (2nd generation)",
    );
    expect(isHomePodName(modelName("AudioAccessory11,1"))).toBe(true);
    expect(isHomePodName(modelName("AppleTV14,1"))).toBe(false);
  });
});
