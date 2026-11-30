import { describe, expect, it, vi } from "vitest";
import { createErrorLog, describeError, installErrorLog } from "./errorLog";

describe("errorLog", () => {
  it("keeps only the most recent errors, each cut to a readable length", () => {
    const log = createErrorLog(2);
    log.add("first");
    log.add("second");
    log.add("x".repeat(600));
    expect(log.list().map((e) => e.message)).toEqual(["second", `${"x".repeat(500)}…`]);
  });

  it("describes errors with their first stack frame, and other values as text", () => {
    const error = new TypeError("boom");
    error.stack = "TypeError: boom\n    at render (App.tsx:10:5)\n    at react (react.js:1:1)";
    expect(describeError(error)).toBe("TypeError: boom at render (App.tsx:10:5)");
    expect(describeError("plain")).toBe("plain");
    expect(describeError({ code: "permission-denied" })).toBe('{"code":"permission-denied"}');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(describeError(circular)).toBe("[object Object]");
  });

  it("records uncaught errors, rejections and console.error until undone", () => {
    const log = createErrorLog();
    const target = new EventTarget();
    const print = vi.fn();
    const output = { error: print };
    const undo = installErrorLog(log, target as unknown as Window, output);

    target.dispatchEvent(Object.assign(new Event("error"), { error: new Error("thrown"), message: "Uncaught Error: thrown" }));
    target.dispatchEvent(Object.assign(new Event("error"), { message: "Script error." }));
    target.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: "offline" }));
    output.error("Falhou", new Error("x"));
    expect(print).toHaveBeenCalledWith("Falhou", expect.any(Error));
    expect(log.list().map((e) => e.message)).toEqual([
      expect.stringMatching(/^Error: thrown/),
      "Script error.",
      "Promessa rejeitada: offline",
      expect.stringMatching(/^Falhou Error: x/),
    ]);

    undo();
    output.error("after");
    target.dispatchEvent(new Event("error"));
    expect(log.list()).toHaveLength(4);
    expect(output.error).toBe(print);
  });
});
