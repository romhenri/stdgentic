import { describe, expect, it } from "vitest";
import {
  LOCAL_DEFAULT_MODELS,
  LOCAL_GENERATOR_MODEL,
  isLocalApp,
} from "./default-models";
import { isBridgeModel } from "./openrouter/client";

describe("isLocalApp", () => {
  it("counts the dev server and the desktop app as local", () => {
    for (const url of [
      "http://localhost:3001",
      "http://127.0.0.1:3000",
      "tauri://localhost",
      "http://tauri.localhost",
    ]) {
      expect(isLocalApp(new URL(url).hostname)).toBe(true);
    }
  });

  it("does not count a hosted site or the prerender as local", () => {
    expect(isLocalApp("stdgentic.example.com")).toBe(false);
    expect(isLocalApp("localhost.example.com")).toBe(false);
    expect(isLocalApp("")).toBe(false);
  });
});

it("defaults to subscription models only, all different", () => {
  expect(LOCAL_DEFAULT_MODELS.every(isBridgeModel)).toBe(true);
  expect(new Set(LOCAL_DEFAULT_MODELS).size).toBe(LOCAL_DEFAULT_MODELS.length);
  expect(LOCAL_DEFAULT_MODELS).toContain(LOCAL_GENERATOR_MODEL);
});
