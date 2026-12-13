import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DeleteAccountSheet, methodRows, passwordProblem, sameEmail } from "./AccountTab";

describe("Sign-in list", () => {
  it("lists linked accounts first, then the password and email code", () => {
    expect(methodRows({ password: true, oauth: ["GoogleOAuth", "SalesforceOAuth"], emailCode: true }).map((r) => r.name)).toEqual(["Google", "Salesforce", "Password", "Code by email"]);
    expect(methodRows({ password: false, oauth: [], emailCode: true })).toEqual([{ name: "Code by email", detail: "Sign in without a password" }]);
  });
});

describe("change password", () => {
  it("catches an empty, short, too long or unchanged password before sending", () => {
    expect(passwordProblem("", "new-password-1")?.field).toBe("current");
    expect(passwordProblem("old", "short")).toEqual({ field: "next", text: "Use at least 10 characters." });
    expect(passwordProblem("old", "x".repeat(257))?.field).toBe("next");
    expect(passwordProblem("same-password", "same-password")?.field).toBe("next");
    expect(passwordProblem("old", "new-password-1")).toBeNull();
  });
});

describe("delete account", () => {
  it("matches the typed email without case or surrounding spaces", () => {
    expect(sameEmail("  Ada@Oryxa.in ", "ada@oryxa.in")).toBe(true);
    expect(sameEmail("ada@oryxa.i", "ada@oryxa.in")).toBe(false);
  });

  it("asks for the email and keeps Delete off until it is typed", () => {
    const html = renderToStaticMarkup(<DeleteAccountSheet email="ada@oryxa.in" onClose={() => {}} onDelete={async () => {}} />);
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain("Delete your account?");
    expect(html).toContain("Type your email to confirm");
    expect(html).toContain('placeholder="ada@oryxa.in"');
    expect(html).toMatch(/<button type="submit" class="ov-btn cm-delete" disabled="">Delete account<\/button>/);
  });
});
