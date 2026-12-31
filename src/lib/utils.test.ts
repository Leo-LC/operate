import { describe, expect, it } from "vitest";
import { errorMessage } from "./utils";

describe("errorMessage", () => {
  it("uses the message of a real Error", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
  });

  it("extracts message from Supabase PostgrestError (plain object)", () => {
    const err = { code: "PGRST204", details: null, hint: null, message: "Could not find the 'sales_drinks_ttc' column" };
    expect(errorMessage(err)).toBe("Could not find the 'sales_drinks_ttc' column");
  });

  it("falls back to String() for scalars and exotic values", () => {
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage(42)).toBe("42");
    expect(errorMessage(null)).toBe("null");
  });

  it("does not render an empty object message as '[object Object]'", () => {
    expect(errorMessage({})).toBe("[object Object]");
    expect(errorMessage({ message: "" })).toBe("[object Object]");
  });
});
