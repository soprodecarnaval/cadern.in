import { describe, expect, it } from "vitest";
import { FirebaseError } from "firebase/app";
import {
  firebaseActionUrl,
  isUnusableResetLink,
  parsePasswordAction,
  validateNewPassword,
} from "./passwordReset";

describe("validateNewPassword", () => {
  it("accepts matching passwords of at least 6 characters", () => {
    expect(validateNewPassword("123456", "123456")).toEqual({});
  });

  it("rejects a password one character short", () => {
    expect(validateNewPassword("12345", "12345").password).toContain("6");
  });

  it("rejects a confirmation that differs", () => {
    expect(validateNewPassword("carnaval", "carnavel")).toEqual({
      confirmation: "As duas senhas não são iguais.",
    });
  });
});

describe("parsePasswordAction", () => {
  it("returns the code of a password reset link", () => {
    expect(parsePasswordAction("?mode=resetPassword&oobCode=abc&apiKey=k"))
      .toEqual({ kind: "reset", code: "abc" });
  });

  it("returns the code of an email confirmation link", () => {
    expect(parsePasswordAction("?mode=verifyEmail&oobCode=abc"))
      .toEqual({ kind: "verifyEmail", code: "abc" });
  });

  it("reads the fragment used by custom email links", () => {
    expect(parsePasswordAction("", "#mode=resetPassword&oobCode=a%2Bb"))
      .toEqual({ kind: "reset", code: "a+b" });
    expect(parsePasswordAction("", "#mode=verifyEmail&oobCode=abc"))
      .toEqual({ kind: "verifyEmail", code: "abc" });
  });

  it("leaves other email actions to Firebase", () => {
    expect(parsePasswordAction("?mode=recoverEmail&oobCode=abc"))
      .toEqual({ kind: "other" });
  });

  it("treats a link without a code as invalid", () => {
    expect(parsePasswordAction("")).toEqual({ kind: "invalid" });
    expect(parsePasswordAction("?mode=resetPassword")).toEqual({ kind: "invalid" });
    expect(parsePasswordAction("?mode=verifyEmail")).toEqual({ kind: "invalid" });
  });
});

describe("firebaseActionUrl", () => {
  it("keeps the original query", () => {
    expect(firebaseActionUrl("demo.firebaseapp.com", "?mode=verifyEmail&oobCode=x"))
      .toBe("https://demo.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=x");
  });
});

describe("isUnusableResetLink", () => {
  it("recognises expired and used links only", () => {
    expect(isUnusableResetLink(new FirebaseError("auth/expired-action-code", ""))).toBe(true);
    expect(isUnusableResetLink(new FirebaseError("auth/invalid-action-code", ""))).toBe(true);
    expect(isUnusableResetLink(new FirebaseError("auth/network-request-failed", ""))).toBe(false);
    expect(isUnusableResetLink(new Error("x"))).toBe(false);
  });
});
