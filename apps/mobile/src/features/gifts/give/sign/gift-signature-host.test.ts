/**
 * Signing a gift recorded after the Give screen closed (#1026). Failure
 * mode: the webhook records a paid gift once the giver has left the screen
 * (or the app), and the name and note they wrote are never attached.
 */
import { act, createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { GiftSignatureHost } from "./gift-signature-host";
import {
	keepPendingSignature,
	pendingSignatureOf,
	resetPendingSignaturesForTest,
	setGiving,
} from "./pending-signature";

const backend = vi.hoisted(() => ({
	given: [] as unknown[],
	queried: [] as unknown[],
	sign: vi.fn<(args: unknown) => Promise<string>>(),
}));

vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("convex/react", () => ({
	useMutation: () => backend.sign,
	useQuery: (_ref: unknown, args: unknown) => {
		backend.queried.push(args);
		return args === "skip" ? undefined : backend.given;
	},
}));

const PRODUCT = "xolace_gift_credits_240";
const aGift = (id: string) => ({ credits: 240, id, kind: "credits" });
const bought = {
	known: ["g_old"],
	productId: PRODUCT,
	signature: { name: "Kofi", note: "Happy birthday" },
};

const settle = () =>
	act(async () => {
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: flushes the microtask queue one turn per iteration
			await Promise.resolve();
		}
	});

describe("GiftSignatureHost", () => {
	afterEach(() => {
		vi.clearAllMocks();
		backend.given = [];
		backend.queried = [];
		resetPendingSignaturesForTest();
	});

	it("signs the gift once it is recorded, then keeps nothing", async () => {
		backend.sign.mockResolvedValue("signed");
		backend.given = [aGift("g_old")];
		keepPendingSignature("user_1", bought);
		const tree = renderTree(createElement(GiftSignatureHost));
		await settle();
		expect(backend.sign).not.toHaveBeenCalled();

		backend.given = [aGift("g_new"), aGift("g_old")];
		tree.rerender(createElement(GiftSignatureHost));
		tree.rerender(createElement(GiftSignatureHost));
		await settle();
		expect(backend.sign).toHaveBeenCalledTimes(1);
		expect(backend.sign).toHaveBeenCalledWith({
			giftId: "g_new",
			...bought.signature,
		});
		expect(pendingSignatureOf("user_1")).toBeUndefined();
		tree.unmount();
	});

	it("watches nothing with no signature kept", async () => {
		const tree = renderTree(createElement(GiftSignatureHost));
		await settle();
		expect(backend.queried).toEqual(["skip"]);
		tree.unmount();
	});

	it("leaves the gift to the Give screen while it is up", async () => {
		backend.given = [aGift("g_new")];
		keepPendingSignature("user_1", bought);
		setGiving(true);
		const tree = renderTree(createElement(GiftSignatureHost));
		await settle();
		expect(backend.sign).not.toHaveBeenCalled();

		// The screen closes before its gift was signed.
		backend.sign.mockResolvedValue("signed");
		act(() => setGiving(false));
		await settle();
		expect(backend.sign).toHaveBeenCalledTimes(1);
		tree.unmount();
	});

	it("keeps the words when signing fails, to try again", async () => {
		backend.sign.mockRejectedValue(new Error("offline"));
		backend.given = [aGift("g_new")];
		keepPendingSignature("user_1", bought);
		const tree = renderTree(createElement(GiftSignatureHost));
		await settle();
		expect(backend.sign).toHaveBeenCalledTimes(1);
		expect(pendingSignatureOf("user_1")).toBeDefined();
		tree.unmount();
	});
});
