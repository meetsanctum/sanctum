import { describe, expect, it } from "vitest";
import { ColorMode, type Entity } from "esphome-client";

import { mapEntities } from "../src/entities.js";
import { makerOf, typeOf } from "../src/models.js";

describe("what a device is", () => {
  let key = 0;
  const relay = (deviceClass?: string) =>
    ({
      type: "switch",
      key: ++key,
      name: `Relay ${key}`,
      objectId: `relay_${key}`,
      ...(deviceClass === undefined ? {} : { deviceClass }),
    }) as unknown as Entity;
  const bulb = () =>
    ({
      type: "light",
      key: ++key,
      name: "Bulb",
      objectId: "bulb",
      supportedColorModes: [ColorMode.ON_OFF],
    }) as unknown as Entity;
  const temperature = () =>
    ({
      type: "sensor",
      key: ++key,
      name: "Temperature",
      objectId: "temperature",
      deviceClass: "temperature",
      unitOfMeasurement: "°C",
    }) as unknown as Entity;
  const typeFor = (entities: Entity[], name = "Device") =>
    typeOf(mapEntities(entities), name, null);

  it("is a plug when every switch is an outlet, whatever it is called", () => {
    expect(typeFor([relay("outlet")])).toBe("plug");
    expect(typeFor([relay("outlet"), relay("outlet")])).toBe("plug");
    expect(typeFor([relay("outlet"), temperature()])).toBe("plug");
  });

  it("is what its kinds make it when a switch has another class, whatever it is called", () => {
    expect(typeFor([relay("switch")], "Outlet controller")).toBe("switch");
    expect(typeFor([relay("outlet"), relay("switch")])).toBe("switch");
    expect(typeFor([relay("outlet"), relay()])).toBe("switch");
  });

  it("is a plug by its name or model only where no switch has a class", () => {
    expect(typeFor([relay()], "Smart plug")).toBe("plug");
    expect(typeOf(mapEntities([relay()]), "Kettle", "Socket S1")).toBe("plug");
    expect(typeFor([relay()], "Unplugged relay")).toBe("switch");
    expect(typeFor([relay()])).toBe("switch");
  });

  it("is a light when it has one, whatever its switches are", () => {
    expect(typeFor([bulb(), relay("outlet")], "Smart plug")).toBe("light");
  });

  it("is what its kinds make it without switches, and unknown with nothing Sanctum uses", () => {
    expect(typeFor([temperature()], "Plug sensor")).toBe("sensor");
    expect(typeFor([])).toBe("unknown");
  });
});

describe("who made a device", () => {
  const board = { manufacturer: "Espressif", model: "esp32dev" };

  it("is its project's maker, and it is its product", () => {
    expect(makerOf({ ...board, projectName: "M5Stack.Atom Lite" })).toEqual({
      manufacturer: "M5Stack",
      model: "Atom Lite",
    });
  });

  it("limits each label after separating the maker from the product", () => {
    const longMaker = "M".repeat(122);
    expect(makerOf({ ...board, projectName: `${longMaker}.Lamp` })).toEqual({
      manufacturer: longMaker.slice(0, 120),
      model: "Lamp",
    });
    const longModel = "L".repeat(124);
    expect(makerOf({ ...board, projectName: `Co.${longModel}` })).toEqual({
      manufacturer: "Co",
      model: longModel.slice(0, 120),
    });
    const makerBeforeEmoji = "M".repeat(119);
    expect(
      makerOf({ ...board, projectName: `${makerBeforeEmoji}😀.X` }),
    ).toEqual({ manufacturer: makerBeforeEmoji, model: "X" });
  });

  it("is its chip's maker, and it is its project or its board, otherwise", () => {
    expect(makerOf(board)).toEqual(board);
    for (const projectName of ["Lamp", ".Lamp", "Maker.", " . ", "A.B.C"]) {
      expect(makerOf({ ...board, projectName })).toEqual({
        manufacturer: "Espressif",
        model: projectName.trim() || "esp32dev",
      });
    }
  });
});
