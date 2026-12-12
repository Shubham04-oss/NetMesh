import { describe, expect, it } from "vitest";
import { displayName } from "./Sidebar";

const base = { id: "u1", email: "ada@example.com", emailVerified: true, firstName: null, lastName: null, profilePictureUrl: null };

describe("displayName", () => {
  it("joins first and last name", () => expect(displayName({ ...base, firstName: "Ada", lastName: "Lovelace" })).toBe("Ada Lovelace"));
  it("uses whichever name part exists", () => expect(displayName({ ...base, lastName: " Lovelace " })).toBe("Lovelace"));
  it("falls back to the email when there is no name", () => expect(displayName({ ...base, firstName: "  " })).toBe("ada@example.com"));
  it("never returns an empty string", () => expect(displayName(null)).toBe("You"));
});
