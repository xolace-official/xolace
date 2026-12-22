import { describe, expect, it, vi } from "vitest";
import { ROOT_HOSTS } from "@/features/navigation/hosts";

vi.mock("@/features/achievements/arrival/arrivals-host", () => ({
	ArrivalsHost: () => null,
}));
vi.mock("@/features/player/now-playing/now-playing-host", () => ({
	NowPlayingHost: () => null,
}));
vi.mock("@/features/feedback/shake/feedback-shake", () => ({
	FeedbackShake: () => null,
}));
vi.mock("@/features/connect/age-gate/age-ask-host", () => ({
	AgeAskHost: () => null,
}));
vi.mock("@/features/letters/late-risk-host", () => ({
	LateRiskHost: () => null,
}));
vi.mock("@/features/quotes/reminders/reminder-handover-host", () => ({
	ReminderHandoverHost: () => null,
}));
vi.mock("@/features/offline-banner/offline-banner-host", () => ({
	OfflineBannerHost: () => null,
}));
vi.mock("@/features/ratings/open-ask-host", () => ({
	OpenAskHost: () => null,
}));
vi.mock("@/features/pieces/notice/notice-host", () => ({
	PieceNoticeHost: () => null,
}));
vi.mock("@/features/pieces/words-erase-host", () => ({
	WordsEraseHost: () => null,
}));
vi.mock("@/features/widgets/widget-sync-host", () => ({
	WidgetSyncHost: () => null,
}));
vi.mock("@/features/gifts/give/sign/gift-signature-host", () => ({
	GiftSignatureHost: () => null,
}));
vi.mock("@/features/kits/link/kit-link-host", () => ({
	KitLinkHost: () => null,
}));
vi.mock("@/features/gifts/link/gift-link-host", () => ({
	GiftLinkHost: () => null,
}));
vi.mock("@/lib/pending-links/link-referrer-host", () => ({
	LinkReferrerHost: () => null,
}));
vi.mock("@/lib/pending-links/pending-links-opener", () => ({
	PendingLinksOpener: () => null,
}));
vi.mock("@/features/gifts/offer/gift-offer-host", () => ({
	GiftOfferHost: () => null,
}));
vi.mock("@/features/launch/launch-store", () => ({
	useLaunch: { getState: () => ({ phase: "cover" }) },
	useLaunchRevealed: () => false,
}));
vi.mock("@/features/navigation/root-screens", () => ({ ROOT_SCREENS: [] }));
vi.mock("@/lib/screen-privacy/use-private-screens", () => ({
	usePrivateScreens: () => undefined,
}));
vi.mock("@/lib/navigation-gate", () => ({
	useNavigationHeld: () => false,
}));

describe("ROOT_HOSTS", () => {
	it("names each host once, since the name is its key", () => {
		const names = ROOT_HOSTS.map((host) => host.name);
		expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
	});
});
