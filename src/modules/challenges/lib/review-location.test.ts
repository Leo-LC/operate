import { describe, expect, it } from "vitest";
import {
  buildGbpToUuidMap,
  reviewJoinKey,
  selectAllPages,
} from "@/modules/challenges/lib/review-location";

const KARON_UUID = "7a738393-a5be-4e96-a02f-bbddfa27d68a";
const SILOM_UUID = "75547ab0-8846-427b-a530-5ea3f2803dfc";

const gbpToUuid = buildGbpToUuidMap([
  { id: SILOM_UUID, external_id: "locations/2465044010509373862" },
  { id: KARON_UUID, external_id: null },
]);

describe("review-location join keys", () => {
  it("builds GBP text → UUID map from locations", () => {
    expect(gbpToUuid.get("locations/2465044010509373862")).toBe(SILOM_UUID);
    expect(gbpToUuid.has("locations/17423194230027303735")).toBe(false);
  });

  it("prefers the stored location_uuid", () => {
    expect(
      reviewJoinKey(
        { location_id: "locations/2465044010509373862", location_uuid: SILOM_UUID },
        gbpToUuid,
      ),
    ).toBe(SILOM_UUID);
  });

  it("resolves legacy TEXT rows via the GBP map", () => {
    expect(
      reviewJoinKey({ location_id: "locations/2465044010509373862", location_uuid: null }, gbpToUuid),
    ).toBe(SILOM_UUID);
  });

  it("keeps the TEXT id for reviews-only locations with no locations row", () => {
    expect(
      reviewJoinKey({ location_id: "locations/17423194230027303735", location_uuid: null }, gbpToUuid),
    ).toBe("locations/17423194230027303735");
  });
});

describe("selectAllPages (PostgREST max-rows guard)", () => {
  function fakeQuery(pages: Array<Array<{ id: number }>> | Error) {
    let calls = 0;
    return (from: number, to: number) => {
      void from;
      void to;
      if (pages instanceof Error) return Promise.reject(pages);
      const page = pages[calls++];
      return Promise.resolve({
        data: page ?? [],
        error: null,
      });
    };
  }

  it("concatenates pages until a short page arrives", async () => {
    const page1 = Array.from({ length: 1000 }, (_, id) => ({ id }));
    const page2 = [{ id: 1000 }, { id: 1001 }];
    const result = await selectAllPages(fakeQuery([page1, page2]));
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1002);
    expect(result.data.at(-1)).toEqual({ id: 1001 });
  });

  it("stops after one page when the result is under the cap", async () => {
    let calls = 0;
    const result = await selectAllPages(() => {
      calls++;
      return Promise.resolve({ data: [{ id: 1 }], error: null });
    });
    expect(calls).toBe(1);
    expect(result.data).toEqual([{ id: 1 }]);
  });

  it("returns the error instead of throwing, so fallbacks stay possible", async () => {
    const result = await selectAllPages<{ id: number }>(() =>
      Promise.resolve({ data: null, error: { message: "column location_uuid does not exist" } }),
    );
    expect(result.data).toEqual([]);
    expect(result.error?.message).toContain("location_uuid");
  });
});
