import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import type {
	KitPageItem,
	KitPageKit,
} from "@/components/support-kit/support-kit-model";
import {
	GONE_KIT,
	INSTALLED,
	INSTALLED_FILLED,
	INSTALLED_REMOVED,
	TEAM_KIT,
	THIS_PHONE,
	XOLACER_KIT,
} from "./dev/fixtures";

const OTHER_PHONE = "9d2e4a10-77b5-4c3e-8f0a-61c2d9b3e5a4";

import {
	addControl,
	installSource,
	itemChanging,
	itemOnInstalledKit,
	itemOpen,
	kitPageFrom,
	pageState,
	takeOut,
	toolFor,
} from "./kit-page-model";
import { reviewBody } from "./review-state";
import { KIT_SUBMIT } from "./submit/copy";

describe("takeOut", () => {
	it("offers a maker one way to take their kit back: off the shelf, or its link closed", () => {
		expect(takeOut({ onShelf: true, sharing: false })).toBe("shelf");
		expect(takeOut({ onShelf: true, sharing: true })).toBe("shelf");
		expect(takeOut({ onShelf: false, sharing: true })).toBe("link");
		expect(takeOut({ onShelf: false, sharing: false })).toBeNull();
	});
});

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

	it("is loading until the read answers", () => {
		expect(pageState(undefined)).toEqual({ phase: "loading" });
	});

	it("is ready for a kit on the shelf, saying whether you made it and added it", () => {
		expect(
			pageState({
				canShare: true,
				isMaker: true,
				kind: "shelf",
				kit: TEAM_KIT,
			})
		).toEqual({
			canEdit: false,
			canRemix: false,
			canSendFix: false,
			canShare: true,
			canSubmit: false,
			contacts: {},
			installed: null,
			isMaker: true,
			kit: TEAM_KIT,
			linkOnly: false,
			neverShared: false,
			nothingLeft: false,
			onShelf: false,
			phase: "ready",
			review: null,
			sharing: false,
			unchecked: false,
			unsent: false,
		});
		expect(
			pageState({
				canShare: true,
				installed: INSTALLED,
				isMaker: false,
				kind: "shelf",
				kit: TEAM_KIT,
			})
		).toMatchObject({ installed: INSTALLED, phase: "ready" });
	});

	it("leads to a Xolacer's profile only when the server says whose it is", () => {
		const page = {
			canShare: true,
			isMaker: false,
			kind: "shelf" as const,
			kit: XOLACER_KIT,
		};
		const profileId = "profile_ama" as Id<"emotional_profiles">;
		expect(pageState({ ...page, xolacerProfileId: profileId })).toMatchObject({
			xolacerProfileId: profileId,
		});
		expect(pageState(page)).not.toHaveProperty("xolacerProfileId");
	});

	it("says where their kit stands with the team, and nothing for a state it doesn't know", () => {
		const page = (state: string) =>
			pageState({
				canShare: true,
				isMaker: true,
				kind: "shelf",
				kit: TEAM_KIT,
				review: { note: "Which tea?", reason: "medication", state },
			});
		expect(page("changes_asked")).toMatchObject({
			review: {
				note: "Which tea?",
				reason: "medication",
				state: "changes_asked",
			},
		});
		expect(page("update_rejected")).toMatchObject({
			review: { state: "update_rejected" },
		});
		expect(page("link_rejected")).toMatchObject({
			review: { state: "link_rejected" },
		});
		expect(page("escalated")).toMatchObject({ review: null });
	});

	it("doesn't ask them to send the new version of one that can't go out", () => {
		const page = {
			canShare: false,
			isMaker: true,
			kind: "link_only" as const,
			kit: TEAM_KIT,
			unsent: true as const,
		};
		expect(pageState(page)).toMatchObject({ unsent: true });
		expect(
			pageState({ ...page, heldBack: { items: ["Skip dinner"] } })
		).toMatchObject({ heldBack: { items: ["Skip dinner"] }, unsent: false });
	});

	it("tells a maker their kit is off the shelf, and says nothing of it on any other", () => {
		const page = {
			canEdit: true as const,
			canShare: false,
			isMaker: true,
			kind: "shelf" as const,
			kit: TEAM_KIT,
		};
		expect(
			pageState({ ...page, delisted: { by: "team", reason: "fasting" } })
		).toMatchObject({ delisted: { by: "team", reason: "fasting" } });
		expect(pageState(page)).not.toHaveProperty("delisted");
	});

	it("tells a maker their kit was taken down, and why (#1248)", () => {
		const page = {
			canShare: false,
			isMaker: true,
			kind: "shelf" as const,
			kit: { ...TEAM_KIT, items: [] },
			takenDown: { note: "It sells pills", reason: "illegal" as const },
		};
		expect(pageState(page)).toMatchObject({
			canEdit: false,
			canShare: false,
			takenDown: { note: "It sells pills", reason: "illegal" },
		});
	});

	it("sends a fix for its link alone, not for the shelf, when that's all it can open", () => {
		const page = {
			canShare: false,
			canSubmit: true as const,
			isMaker: true,
			kind: "shelf" as const,
			kit: TEAM_KIT,
		};
		expect(
			pageState({
				...page,
				delisted: { by: "team", linkFix: true, linkOnly: true },
			})
		).toMatchObject({ canSendFix: true, canSubmit: false });
		expect(
			pageState({ ...page, delisted: { by: "team", linkOnly: true } })
		).toMatchObject({ canSendFix: false, canSubmit: true });
	});

	it("on a closed kit of theirs, says that, and no review says the version before is still up", () => {
		const closed = pageState({
			canShare: false,
			isMaker: true,
			kind: "shelf",
			kit: TEAM_KIT,
			nothingLeft: true,
			onShelf: true,
			review: { state: "update_waiting" },
		});
		expect(closed).toMatchObject({ nothingLeft: true });
		for (const state of [
			"update_waiting",
			"update_changes_asked",
			"update_rejected",
		] as const) {
			expect(reviewBody({ state }, false)).toBe(KIT_SUBMIT.review[state].body);
			expect(reviewBody({ state }, true)).toBe(
				KIT_SUBMIT.nothingLeft.review[state]
			);
		}
		expect(reviewBody({ state: "appeal_waiting" }, true)).toBe(
			KIT_SUBMIT.review.appeal_waiting.body
		);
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

	it("asks before adding from someone else's kit shared by link, not from their own", () => {
		const page = { canShare: true, kind: "link_only" as const, kit: TEAM_KIT };
		expect(pageState({ ...page, isMaker: false })).toMatchObject({
			linkOnly: true,
			unchecked: true,
		});
		expect(pageState({ ...page, isMaker: true, sharing: true })).toMatchObject({
			linkOnly: true,
			sharing: true,
			unchecked: false,
		});
	});

	it("is closed for anything else, including a kind a newer server sends", () => {
		expect(pageState({ kind: "closed" })).toEqual({ phase: "closed" });
		const newer = { kind: "from_the_future" } as unknown as Parameters<
			typeof pageState
		>[0];
		expect(pageState(newer)).toEqual({ phase: "closed" });
	});
});

describe("adding from the page", () => {
	it("reads where the page was opened from, and names the install's source", () => {
		expect(kitPageFrom("installed")).toBe("installed");
		expect(kitPageFrom(undefined)).toBe("shelf");
		expect(kitPageFrom("anything")).toBe("shelf");
		expect(installSource({ kitId: "k1" })).toBe("shelf");
		const from = (origin: "link" | "paste" | "referrer") =>
			installSource({ origin, shareId: "s1" });
		expect(from("link")).toBe("link_in_app");
		expect(from("referrer")).toBe("link_after_install_referrer");
		expect(from("paste")).toBe("link_after_install_paste");
	});
});

describe("what a kit item opens", () => {
	const [exercise, timer, vent] = TEAM_KIT.items;

	it("opens its content by kind and key, a vent with no key", () => {
		expect(exercise && itemOpen(exercise, null)).toEqual({
			key: "reset",
			kind: "exercise",
		});
		expect(vent && itemOpen(vent, null)).toEqual({ kind: "vent" });
	});

	it("opens nothing for a plain item, a kind this build doesn't know, or content that's gone", () => {
		expect(timer && itemOpen(timer, null)).toBeNull();
		const [unknown] = XOLACER_KIT.items;
		expect(unknown && itemOpen(unknown, null)).toBeNull();
		const [gone] = GONE_KIT.items;
		expect(gone && itemOpen(gone, null)).toBeNull();
	});

	it("plays a maker's piece only from a copy that still has it", () => {
		const piece = { ...TEAM_KIT.items[0], contentKey: "p1", kind: "piece" };
		const open = (installed: typeof INSTALLED | null) =>
			itemOpen(piece as KitPageItem, installed);
		expect(open(null)).toBeNull();
		expect(open(INSTALLED_REMOVED)).toBeNull();
		expect(open(INSTALLED)).toEqual({
			installId: "install_1",
			key: "p1",
			kind: "piece",
		});
	});

	it("finds the installed copy's tool for an item, none before adding", () => {
		expect(toolFor(INSTALLED, "i3")).toBe("tool_2");
		expect(toolFor(null, "i3")).toBeNull();
	});
});

describe("the top block's control", () => {
	it("is Add, then In your kits once added", () => {
		expect(addControl({ installed: null })).toBe("add");
		expect(addControl({ installed: INSTALLED })).toBe("in_your_kits");
	});
});

describe("an item on their copy", () => {
	it("is kept while its tool is there, removed once they took it out", () => {
		expect(itemOnInstalledKit(INSTALLED, "i1")).toBe("kept");
		expect(itemOnInstalledKit(INSTALLED_REMOVED, "i1")).toBe("removed");
		expect(itemOnInstalledKit(INSTALLED_REMOVED, "i2")).toBe("kept");
	});

	it("is neither before the kit is added, nor for an item their copy lacks", () => {
		expect(itemOnInstalledKit(null, "i1")).toBeNull();
		expect(itemOnInstalledKit(INSTALLED, "not-in-it")).toBeNull();
	});
});

describe("an item while a change to their copy runs", () => {
	it("says the item changing is being removed or added back, and every other one waits", () => {
		expect(itemChanging(null, "i1")).toBeNull();
		expect(itemChanging({ itemKey: "i1", kind: "remove" }, "i1")).toBe(
			"removing"
		);
		expect(itemChanging({ itemKey: "i1", kind: "restore" }, "i1")).toBe(
			"adding_back"
		);
		expect(itemChanging({ itemKey: "i1", kind: "remove" }, "i2")).toBe(
			"waiting"
		);
		expect(itemChanging({ kind: "kit" }, "i1")).toBe("waiting");
	});
});
