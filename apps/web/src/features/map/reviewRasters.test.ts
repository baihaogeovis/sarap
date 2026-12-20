import { describe, expect, it } from "vitest";
import { rasterSpecs } from "./specs";
import { boundsFromGeojson, rasterKeysForStatus, reviewRasterSpecs } from "./reviewRasters";
import type { MapPayload } from "@sarap/api-client";

describe("COG raster layer rules", () => {
  it("uses extracted water only when no baseline is cited", () => {
    expect(rasterKeysForStatus("baseline_missing")).toEqual(["water_current"]);
    expect(rasterKeysForStatus("computed")).toEqual(["baseline_water", "flood_event"]);
  });

  it("builds review tile specs from product layers and scene bounds", () => {
    const specs = reviewRasterSpecs(
      { id: "prod-1", flood_event_status: "baseline_missing" },
      [{ layer_key: "water_current" }, { layer_key: "flood_event" }],
      [104.1, 30.6, 104.4, 30.9],
    );
    expect(specs).toHaveLength(1);
    expect(specs[0].title).toBe("提取水体（未扣本底）");
    expect(specs[0].url).toContain("/products/prod-1/layers/water_current/tiles/{z}/{x}/{y}.png");
    expect(specs[0].bounds).toEqual([104.1, 30.6, 104.4, 30.9]);
  });

  it("keeps published map titles aligned with baseline presence", () => {
    const product = {
      id: "prod-2",
      flood_event_status: "computed",
      rasters: [
        {
          layer_key: "flood_event",
          title: "本次淹没",
          kind: "event",
          tile_template: "/products/prod-2/layers/flood_event/tiles/{z}/{x}/{y}.png",
          cog_path: "/products/prod-2/layers/flood_event/cog",
          bounds: [104.0, 30.5, 104.8, 31.1],
        },
      ],
    } as MapPayload["products"][number];
    const specs = rasterSpecs(product, {});
    expect(specs[0].title).toBe("本次淹没");
    expect(specs[0].bounds[2] - specs[0].bounds[0]).toBeGreaterThan(0.5);
  });

  it("derives lon/lat bounds from a large scene footprint", () => {
    const bounds = boundsFromGeojson({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [[[103.9, 30.4], [104.9, 30.4], [104.9, 31.2], [103.9, 31.2], [103.9, 30.4]]],
          },
        },
      ],
    });
    expect(bounds).toEqual([103.9, 30.4, 104.9, 31.2]);
  });
});
