import { describe, expect, it } from "vitest";
import { paginate } from "./paginate.js";

describe("paginate", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("trims the extra item and returns a cursor when more remain", () => {
    expect(paginate(items, 2, (item) => item.id)).toEqual({
      items: [{ id: "a" }, { id: "b" }],
      pagination: { pageSize: 2, nextCursor: "b" },
    });
  });

  it("returns no cursor on the last page", () => {
    expect(paginate(items, 3, (item) => item.id).pagination.nextCursor).toBeNull();
    expect(paginate([], 3, String).pagination.nextCursor).toBeNull();
  });
});
