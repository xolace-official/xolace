/**
 * Removing an item drops the contact this phone kept for it once the server
 * says so, from the change itself, so it goes even if the page has closed.
 */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { deviceFillKey } from "./items/device-fills";
import { useReachOutMemory } from "./items/reach-out-memory";
import type { InstalledKit } from "./kit-page-model";
import { useInstalledKitChanges } from "./use-installed-kit-changes";

const server = vi.hoisted(() => ({ removeItem: vi.fn() }));
vi.mock("convex/react", () => ({
	useMutation: () => server.removeItem,
}));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
	playAffirmativePress: vi.fn(),
	playSoftPress: vi.fn(),
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ status: "free" }),
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));

const COPY = { installId: "install_1" } as unknown as InstalledKit;
const ITEM = { itemKey: "i4" } as never;
const KEY = deviceFillKey("install_1", "i4");
const KOFI = { contactId: "c1", name: "Kofi (test)", number: "+233200000000" };

const removeWith = async (answer: unknown) => {
	useReachOutMemory.setState({ contacts: { [KEY]: KOFI } });
	server.removeItem.mockResolvedValue(answer);
	const hook = renderHook(
		(copy: InstalledKit) => useInstalledKitChanges(copy, false),
		COPY
	);
	await act(() => hook.result().removeItem(ITEM));
	return useReachOutMemory.getState().contacts;
};

afterEach(() => {
	vi.clearAllMocks();
});

describe("removing a kit item", () => {
	it("drops its saved contact once the server has removed it", async () => {
		expect(await removeWith({ ok: true })).toEqual({});
	});

	it("keeps the contact when the server refuses", async () => {
		expect(await removeWith({ code: "closed", ok: false })).toEqual({
			[KEY]: KOFI,
		});
	});
});
