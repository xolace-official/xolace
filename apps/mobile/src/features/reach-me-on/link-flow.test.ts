import { describe, expect, it } from "vitest";
import {
	canReuseLink,
	LINK_LIFETIME_MINUTES,
} from "@/features/reach-me-on/link-flow";

describe("canReuseLink", () => {
	const MINUTE = 60_000;
	const mintedAt = 1_000_000;

	it("never reuses an expired link", () => {
		expect(
			canReuseLink(mintedAt, mintedAt + LINK_LIFETIME_MINUTES * MINUTE)
		).toBe(false);
	});
});
