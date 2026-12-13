import { describe, expect, it } from "vitest";
import { displayName, jumpTo } from "./Sidebar";

const base = { id: "u1", email: "ada@example.com", emailVerified: true, firstName: null, lastName: null, profilePictureUrl: null };

describe("displayName", () => {
  it("joins first and last name", () => expect(displayName({ ...base, firstName: "Ada", lastName: "Lovelace" })).toBe("Ada Lovelace"));
  it("uses whichever name part exists", () => expect(displayName({ ...base, lastName: " Lovelace " })).toBe("Lovelace"));
  it("falls back to the email when there is no name", () => expect(displayName({ ...base, firstName: "  " })).toBe("ada@example.com"));
  it("never returns an empty string", () => expect(displayName(null)).toBe("You"));
});

describe("jumpTo", () => {
  const titles = ["Budget notes", "alpha plan", "Apple pie", "Beta launch"];
  it("finds the first title that starts with a letter, ignoring case", () => expect(jumpTo(titles, "A", -1)).toBe(1));
  it("looks after the current title and wraps around", () => expect(jumpTo(titles, "b", 0)).toBe(3));
  it("keeps the current title while a longer prefix still matches", () => expect(jumpTo(titles, "al", 1)).toBe(1));
  it("matches longer prefixes", () => expect(jumpTo(titles, "app", 1)).toBe(2));
  it("steps through titles when one letter is typed again", () => {
    expect(jumpTo(titles, "aa", 1)).toBe(2);
    expect(jumpTo(titles, "aaa", 2)).toBe(1);
  });
  it("returns -1 when nothing matches", () => expect(jumpTo(titles, "zz top", 0)).toBe(-1));
  it("copes with an empty list", () => expect(jumpTo([], "a", -1)).toBe(-1));
});
