import { describe, expect, it } from "vitest";
import type { KitPageKit } from "@/components/support-kit/support-kit-model";
import { INSTALLED_FILLED, TEAM_KIT, THIS_PHONE } from "./dev/fixtures";

const OTHER_PHONE = "9d2e4a10-77b5-4c3e-8f0a-61c2d9b3e5a4";

import { pageState } from "./kit-page-model";

describe("pageState", () => {
	it("names a person's kit's maker to block, or to unblock, and no one else's", () => {
		const blockOf = (
			maker: KitPageKit["maker"],
			makerBlock?: "blocked" | "can_block"
		) => {
			const state = pageState({
				canShare: true,
				isMaker: false,
				kind: "shelf",
				kit: { ...TEAM_KIT, maker },
				makerBlock,
			});
			return state.phase === "ready" ? state.makerBlock : null;
		};
		const kojo: KitPageKit["maker"] = {
			credit: { firstName: "Kojo", kind: "person" },
			type: "user",
		};
		expect(blockOf(kojo, "can_block")).toEqual({
			blocked: false,
			name: "Kojo",
		});
		expect(blockOf(kojo, "blocked")).toEqual({
			blocked: true,
			name: "Kojo",
		});
		// Withdrawn since: it can still be undone, with nobody named.
		expect(
			blockOf({ credit: { kind: "former" }, type: "user" }, "blocked")
		).toEqual({ blocked: true, name: undefined });
		expect(blockOf(kojo)).toBeUndefined();
		expect(blockOf(TEAM_KIT.maker)).toBeUndefined();
	});

	it("takes only this copy's contacts out of every one this phone keeps, while the server says they're this phone's", () => {
		const kofi = { contactId: "c1", name: "Kofi", number: "+233200000000" };
		const kept = {
			[`${INSTALLED_FILLED.installId}:i4`]: kofi,
			"install_other:i4": { ...kofi, name: "Someone else's" },
		};
		const page = {
			canShare: true,
			installed: INSTALLED_FILLED,
			isMaker: false,
			kind: "shelf" as const,
			kit: TEAM_KIT,
		};
		const contactsOf = (state: ReturnType<typeof pageState>) =>
			state.phase === "ready" ? state.contacts : "not ready";
		expect(contactsOf(pageState(page, kept, THIS_PHONE))).toEqual({
			i4: kofi,
		});
		expect(contactsOf(pageState(page, kept, OTHER_PHONE))).toEqual({});
		expect(contactsOf(pageState(page, kept, null))).toEqual({});
		expect(
			contactsOf(
				pageState(
					{ canShare: true, isMaker: false, kind: "shelf", kit: TEAM_KIT },
					{ "install_other:i4": kofi },
					THIS_PHONE
				)
			)
		).toEqual({});
	});

	it("is closed for anything else, including a kind a newer server sends", () => {
		expect(pageState({ kind: "closed" })).toEqual({ phase: "closed" });
		const newer = { kind: "from_the_future" } as unknown as Parameters<
			typeof pageState
		>[0];
		expect(pageState(newer)).toEqual({ phase: "closed" });
	});
});
