import { describe, expect, it } from "vitest";
import { updateRequired } from "./required-update-model";

const below = { installed: "1.18.0", minimum: "1.20.0", store: null };

describe("updateRequired", () => {
	it("blocks an app below the minimum", () => {
		expect(updateRequired(below)).toBe(true);
		expect(updateRequired({ ...below, store: "1.20.0" })).toBe(true);
		expect(updateRequired({ ...below, store: "1.21.3" })).toBe(true);
	});

	it("lets in an app at or above the minimum", () => {
		expect(updateRequired({ ...below, installed: "1.20.0" })).toBe(false);
		expect(updateRequired({ ...below, installed: "1.20" })).toBe(false);
		expect(updateRequired({ ...below, installed: "1.22.1" })).toBe(false);
	});

	it("fails open while the minimum is unknown or unset", () => {
		expect(updateRequired({ ...below, minimum: undefined })).toBe(false);
		expect(updateRequired({ ...below, minimum: null })).toBe(false);
		expect(updateRequired({ ...below, installed: null })).toBe(false);
	});

	it("lets the app in while the store has nothing new enough to update to", () => {
		expect(updateRequired({ ...below, store: "1.19.2" })).toBe(false);
	});
});
