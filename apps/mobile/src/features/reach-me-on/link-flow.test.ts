import { describe, expect, it, vi } from "vitest";
import {
	canReuseLink,
	LINK_LIFETIME_MINUTES,
	type LinkStep,
	linkFlow,
	shareInFlight,
} from "@/features/reach-me-on/link-flow";

const run = (...events: Parameters<typeof linkFlow>[1][]): LinkStep =>
	events.reduce<LinkStep>(linkFlow, "idle");

describe("linkFlow", () => {
	it("advances to linked when the backend links the chat", () => {
		expect(
			run(
				{ type: "start" },
				{ type: "link_handed_off" },
				{ linked: true, type: "channel_changed" }
			)
		).toBe("linked");
	});

	it("stays linked when the link's handoff finishes after the chat linked", () => {
		expect(
			run(
				{ type: "start" },
				{ linked: true, type: "channel_changed" },
				{ type: "link_handed_off" }
			)
		).toBe("linked");
	});

	it("says the link expired while waiting past its lifetime", () => {
		expect(
			run(
				{ type: "start" },
				{ type: "link_handed_off" },
				{ type: "link_expired" }
			)
		).toBe("expired");
	});

	it("still links when the chat links after the link expired", () => {
		expect(
			run(
				{ type: "start" },
				{ type: "link_handed_off" },
				{ type: "link_expired" },
				{ linked: true, type: "channel_changed" }
			)
		).toBe("linked");
	});
});

describe("canReuseLink", () => {
	const MINUTE = 60_000;
	const mintedAt = 1_000_000;

	it("mints again when a link has only a few minutes left", () => {
		expect(canReuseLink(mintedAt, mintedAt + 13 * MINUTE)).toBe(false);
	});

	it("never reuses an expired link", () => {
		expect(
			canReuseLink(mintedAt, mintedAt + LINK_LIFETIME_MINUTES * MINUTE)
		).toBe(false);
	});
});

describe("shareInFlight", () => {
	it("mints once for taps that land before the first mint returns", async () => {
		const slot: { current: Promise<string> | null } = { current: null };
		const mint = vi.fn(async () => "link-a");
		const [first, second] = await Promise.all([
			shareInFlight(slot, mint),
			shareInFlight(slot, mint),
		]);
		expect(mint).toHaveBeenCalledTimes(1);
		expect(second).toBe(first);
	});

	it("lets a later tap retry after a failed mint", async () => {
		const slot: { current: Promise<string> | null } = { current: null };
		const failing = vi.fn(async () => {
			throw new Error("offline");
		});
		await expect(shareInFlight(slot, failing)).rejects.toThrow("offline");
		expect(slot.current).toBeNull();
	});
});
