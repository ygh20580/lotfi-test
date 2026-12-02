import { describe, expect, it } from "vitest";
import { authSchema, reportSchema, statusSchema } from "./schemas";

describe("input validation", () => {
  it("requires a valid email and an eight-character password", () => {
    expect(authSchema.safeParse({ name: "Alex Green", email: "alex@example.org", password: "garden123" }).success).toBe(true);
    expect(authSchema.safeParse({ email: "not-an-email", password: "short" }).success).toBe(false);
  });

  it("requires report content and coordinates within geographic bounds", () => {
    const report = {
      title: "Plastic along the river path",
      category: "Waste",
      description: "Several bottles and wrappers are collecting beneath the footbridge.",
      latitude: 48.8566,
      longitude: 2.3522,
      location: "Canal Saint-Martin",
    };
    expect(reportSchema.safeParse(report).success).toBe(true);
    expect(reportSchema.safeParse({ ...report, latitude: 120 }).success).toBe(false);
    expect(reportSchema.safeParse({ ...report, description: "Too short" }).success).toBe(false);
  });

  it("accepts only known report lifecycle states", () => {
    expect(statusSchema.safeParse({ status: "resolved", note: "Cleanup has been completed." }).success).toBe(true);
    expect(statusSchema.safeParse({ status: "deleted", note: "This status is invalid." }).success).toBe(false);
  });
});
