/**
 * Buying a second gift while the last one is still being signed (#1041).
 * Failure mode: the second purchase checks words the first signing then
 * clears, and its gift is signed with text no longer on screen.
 */
import { getFunctionName } from "convex/server";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import {
	pendingSignatureOf,
	resetPendingSignaturesForTest,
} from "./sign/pending-signature";
import { useGive } from "./use-give";

const ON_ITS_WAY = /on its way/;

const backend = vi.hoisted(() => ({
	buyGift: vi.fn<(pkg: unknown) => Promise<string>>(),
	check: vi.fn<(args: unknown) => Promise<unknown>>(),
	given: [] as unknown[],
	record: vi.fn(() => Promise.resolve(null)),
	signGift: vi.fn<(args: unknown) => Promise<string>>(),
}));

vi.mock("convex/react", () => ({
	useAction: (ref: never) =>
		getFunctionName(ref) === "gifts/sign:check"
			? backend.check
			: backend.record,
	useMutation: () => backend.signGift,
	useQuery: () => backend.given,
}));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("react-native", () => ({ Share: { share: vi.fn() } }));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => ({}) }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/gift-analytics", () => ({ trackGiftLinkShared: vi.fn() }));

const PRODUCT = "xolace_gift_credits_240";
const pkg = { product: { identifier: PRODUCT, priceString: "$2.99" } };
vi.mock("@/features/purchases/revenuecat-context", () => ({
	useRevenueCat: () => ({
		buyGift: backend.buyGift,
		offerings: { all: { gifts: { availablePackages: [pkg] } } },
	}),
}));

const aGift = (id: string) => ({
	claimed: false,
	code: "K7QX-29PM",
	createdAt: Date.UTC(2026, 11, 6, 12),
	credits: 240,
	id,
	kind: "credits",
	link: "https://www.xolaceinc.com/gift/K7QX-29PM",
});

const settle = () =>
	act(async () => {
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: flushes the microtask queue one turn per iteration
			await Promise.resolve();
		}
	});

describe("useGive", () => {
	afterEach(() => {
		vi.clearAllMocks();
		backend.given = [];
		resetPendingSignaturesForTest();
	});

	it("buys nothing while the last gift is signing, then buys again once it settles", async () => {
		let finishSigning: (_: string) => void = () => undefined;
		backend.check.mockResolvedValue({ ok: true });
		backend.buyGift.mockResolvedValue("bought");
		backend.signGift.mockReturnValue(
			new Promise((resolve) => {
				finishSigning = resolve;
			})
		);
		const hook = renderHook(() => useGive(), undefined);

		act(() => hook.result().actions.setName("Kofi"));
		act(() => hook.result().actions.buy(PRODUCT));
		await settle();
		expect(backend.buyGift).toHaveBeenCalledTimes(1);

		// The gift lands and its signing starts, and stays pending.
		backend.given = [aGift("g1")];
		hook.rerender(undefined);
		await settle();
		expect(backend.signGift).toHaveBeenCalledWith(
			expect.objectContaining({ giftId: "g1", name: "Kofi" })
		);
		expect(hook.result().state.offers?.busy).toBe(true);

		act(() => hook.result().actions.setName("Ama"));
		act(() => hook.result().actions.buy(PRODUCT));
		await settle();
		expect(backend.check).toHaveBeenCalledTimes(1);
		expect(backend.buyGift).toHaveBeenCalledTimes(1);

		act(() => finishSigning("signed"));
		await settle();
		expect(hook.result().state.offers?.busy).toBe(false);
		// The newer draft wasn't cleared by the first gift's signing.
		expect(hook.result().state.sign.name).toBe("Ama");

		act(() => hook.result().actions.buy(PRODUCT));
		await settle();
		expect(backend.check).toHaveBeenLastCalledWith({ name: "Ama" });
		expect(backend.buyGift).toHaveBeenCalledTimes(2);
		hook.unmount();
	});

	// Failure mode: the name and note lived only in this screen's state, so a
	// gift recorded after the screen closed was never signed.
	it("keeps a bought gift's name and note on the device, and signs it when the screen comes back", async () => {
		backend.check.mockResolvedValue({ ok: true });
		backend.buyGift.mockResolvedValue("bought");
		backend.signGift.mockResolvedValue("signed");
		const first = renderHook(() => useGive(), undefined);
		act(() => first.result().actions.setName("Kofi"));
		act(() => first.result().actions.buy(PRODUCT));
		await settle();
		first.unmount();
		expect(pendingSignatureOf("user_1")).toMatchObject({
			known: [],
			productId: PRODUCT,
			signature: { name: "Kofi" },
		});
		expect(backend.signGift).not.toHaveBeenCalled();

		// The webhook recorded it meanwhile; the screen opens again.
		backend.given = [aGift("g1")];
		const again = renderHook(() => useGive(), undefined);
		await settle();
		expect(backend.signGift).toHaveBeenCalledWith({
			giftId: "g1",
			name: "Kofi",
		});
		expect(pendingSignatureOf("user_1")).toBeUndefined();
		again.unmount();
	});

	it("a pending payment reads on its way, keeps its words and starts no second buy", async () => {
		backend.check.mockResolvedValue({ ok: true });
		backend.buyGift.mockResolvedValue("pending");
		const hook = renderHook(() => useGive(), undefined);
		act(() => hook.result().actions.setName("Kofi"));
		act(() => hook.result().actions.buy(PRODUCT));
		await settle();
		expect(hook.result().state.status).toMatch(ON_ITS_WAY);
		expect(pendingSignatureOf("user_1")?.signature).toEqual({ name: "Kofi" });
		act(() => hook.result().actions.buy(PRODUCT));
		await settle();
		expect(backend.buyGift).toHaveBeenCalledTimes(1);
		hook.unmount();
	});

	it("keeps nothing for a purchase the store didn't finish", async () => {
		backend.check.mockResolvedValue({ ok: true });
		backend.buyGift.mockResolvedValue("cancelled");
		const hook = renderHook(() => useGive(), undefined);
		act(() => hook.result().actions.setName("Kofi"));
		act(() => hook.result().actions.buy(PRODUCT));
		await settle();
		expect(pendingSignatureOf("user_1")).toBeUndefined();
		hook.unmount();
	});
});
