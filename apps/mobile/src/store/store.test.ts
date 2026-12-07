import { describe, expect, it } from "vitest";
import { hasAccountFlag } from "./account-flags-slice";
import { useAppStore } from "./store";

describe("account flags", () => {
	const noFlags = { accountFlags: {}, findingCardDismissed: false };
	const has = (owner: string, flag: Parameters<typeof hasAccountFlag>[2]) =>
		hasAccountFlag(useAppStore.getState(), owner, flag);

	it("one account's flag doesn't silence a second account on the device", () => {
		useAppStore.setState(noFlags);
		useAppStore.getState().markAccountFlag("user_a", "findingCardDismissed");

		expect(has("user_a", "findingCardDismissed")).toBe(true);
		expect(has("user_b", "findingCardDismissed")).toBe(false);
	});

	it("the first account signed in claims the old marks, freeing later accounts", () => {
		useAppStore.setState({ ...noFlags, findingCardDismissed: true });
		const { claimLegacyAccountFlags } = useAppStore.getState();
		claimLegacyAccountFlags("user_a");
		claimLegacyAccountFlags("user_b");

		expect(has("user_a", "findingCardDismissed")).toBe(true);
		expect(has("user_b", "findingCardDismissed")).toBe(false);
	});

	it("clearing is scoped to one account, and to the named flags", () => {
		useAppStore.setState({
			...noFlags,
			accountFlags: {
				user_a: ["findingCardDismissed", "telegramOfferDismissed"],
				user_b: ["findingCardDismissed"],
			},
		});
		const { clearAccountFlags } = useAppStore.getState();

		clearAccountFlags("user_a", ["findingCardDismissed"]);
		expect(has("user_a", "findingCardDismissed")).toBe(false);
		expect(has("user_a", "telegramOfferDismissed")).toBe(true);

		clearAccountFlags("user_a");
		expect(has("user_a", "telegramOfferDismissed")).toBe(false);
		expect(has("user_b", "findingCardDismissed")).toBe(true);
	});
});

describe("recordPlusOfferDismissal", () => {
	it("stamps the surface and opens the full stop on the third dismissal", () => {
		useAppStore.setState({
			plusOfferDismissalCount: 0,
			plusOfferFullStopAt: null,
			plusOfferLastDismissedAt: {},
		});
		const { recordPlusOfferDismissal } = useAppStore.getState();

		recordPlusOfferDismissal("session_close");
		expect(
			useAppStore.getState().plusOfferLastDismissedAt.session_close
		).toBeTypeOf("number");
		expect(useAppStore.getState().plusOfferFullStopAt).toBeNull();

		recordPlusOfferDismissal("mirror_landed");
		recordPlusOfferDismissal("profile_insight");
		expect(useAppStore.getState().plusOfferDismissalCount).toBe(3);
		expect(useAppStore.getState().plusOfferFullStopAt).toBeTypeOf("number");
	});
});

describe("the release this build carries", () => {
	it("keeps the first moment a release ran, and starts again for the next one", () => {
		const s = () => useAppStore.getState();
		s().setRatings({ firstRan: { at: 1, id: "1.17.0" } });
		s().noteReleaseRan("1.17.0");
		expect(s().ratings.firstRan).toEqual({ at: 1, id: "1.17.0" });
		s().noteReleaseRan("1.18.0");
		expect(s().ratings.firstRan?.id).toBe("1.18.0");
		expect(s().ratings.firstRan?.at).toBeGreaterThan(1);
	});
});
