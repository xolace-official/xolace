import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { NOW } from "../dev/fixtures";
import { PROFILE_MAYA } from "../thread/dev/thread-fixtures";
import { profileView, xolacerState } from "./xolacer-model";

const DAY = 86_400_000;
const convo = (
	status: "requested" | "open" | "resting" | "closed",
	extra: { retryAvailableAt?: number; closedReason?: "declined" } = {}
) => ({
	closedReason: extra.closedReason,
	id: "c_1" as Id<"xolacer_conversations">,
	retryAvailableAt: extra.retryAvailableAt,
	status,
});

describe("profileView", () => {
	it("opens the chat, or the request, once there is one", () => {
		const open = { ...PROFILE_MAYA, conversation: convo("resting") };
		expect(profileView(open, NOW).cta).toMatchObject({
			kind: "open",
			label: "Open chat",
		});
		const asked = { ...PROFILE_MAYA, conversation: convo("requested") };
		expect(profileView(asked, NOW).cta).toMatchObject({
			label: "See your request",
		});
	});

	it("names a cooldown after a decline, before availability", () => {
		const declined = {
			...PROFILE_MAYA,
			available: false,
			conversation: convo("closed", {
				closedReason: "declined",
				retryAvailableAt: NOW + 2 * DAY,
			}),
		};
		const v = profileView(declined, NOW);
		expect(v.cta.kind).toBe("cooldown");
		expect(v.note).toBeNull();
	});

	it("ignores a cooldown that's already over", () => {
		const past = {
			...PROFILE_MAYA,
			conversation: convo("closed", { retryAvailableAt: NOW - DAY }),
		};
		expect(profileView(past, NOW).cta.kind).toBe("ask");
	});

	it("says when they're not taking conversations", () => {
		const full = { ...PROFILE_MAYA, available: false };
		expect(profileView(full, NOW).cta.kind).toBe("unavailable");
	});

	it("shows your own profile as others see it", () => {
		expect(profileView({ ...PROFILE_MAYA, isSelf: true }, NOW).cta.kind).toBe(
			"self"
		);
	});

	it("offers rating, then a quiet line once rated", () => {
		const rateable = { ...PROFILE_MAYA, canRate: true };
		expect(profileView(rateable, NOW).rate).toEqual({ kind: "prompt" });
		expect(profileView({ ...rateable, myRating: 5 }, NOW).rate).toEqual({
			kind: "rated",
			stars: 5,
		});
		expect(profileView(PROFILE_MAYA, NOW).rate.kind).toBe("hidden");
	});
});

describe("xolacerState", () => {
	const base = {
		blocking: { open: false, pending: false },
		locale: "en-US",
		now: NOW,
		primer: null,
		sending: false,
		specialty: undefined,
	};
	const withConvo = (conversation: ReturnType<typeof convo>) => ({
		...PROFILE_MAYA,
		conversation,
	});

	it("loads, then says the profile is gone", () => {
		expect(xolacerState({ ...base, profile: undefined })).toEqual({
			phase: "loading",
		});
		expect(xolacerState({ ...base, profile: null })).toEqual({ phase: "gone" });
	});

	it("says messages stay once the two of you have spoken", () => {
		const s = xolacerState({ ...base, profile: withConvo(convo("resting")) });
		expect(s.phase === "ready" && s.blocking.history).toBe(true);
		expect(s.phase === "ready" && s.menu?.canBlock).toBe(true);
	});

	it("has no history for a request, a decline or no conversation", () => {
		for (const profile of [
			withConvo(convo("requested")),
			withConvo(convo("closed", { closedReason: "declined" })),
			PROFILE_MAYA,
		]) {
			const s = xolacerState({ ...base, profile });
			expect(s.phase === "ready" && s.blocking.history).toBe(false);
		}
	});

	it("offers no menu on your own profile, and Block only with a conversation", () => {
		const self = xolacerState({
			...base,
			profile: { ...PROFILE_MAYA, isSelf: true },
		});
		expect(self.phase === "ready" && self.menu).toBeNull();
		const none = xolacerState({ ...base, profile: PROFILE_MAYA });
		expect(none.phase === "ready" && none.menu?.canBlock).toBe(false);
	});
});
