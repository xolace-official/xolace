/** Deleting the account, where the sign-out that ends it fails. */
import { act } from "react";
import { beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { DELETE_COPY } from "../copy";

const phone = vi.hoisted(() => ({
	requested: vi.fn(() => Promise.resolve()),
	signOut: vi.fn(),
	toast: vi.fn(),
}));
vi.mock("@clerk/expo", () => ({
	useAuth: () => ({ signOut: phone.signOut, userId: "user_me" }),
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("convex/react", () => ({
	useMutation: () => phone.requested,
	useQuery: () => null,
}));
vi.mock("expo-router", () => ({
	router: { back: vi.fn() },
	useNavigation: () => ({ isFocused: () => true, setOptions: vi.fn() }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ status: "free" }),
}));
vi.mock("@/store/store", () => ({
	useAppStore: { getState: () => ({ clearAccountFlags: vi.fn() }) },
}));

beforeAll(() => {
	vi.resetModules();
});

it("never says a deletion the server has taken on has failed", async () => {
	phone.signOut.mockRejectedValue(
		Object.assign(new Error("Clerk answered"), { status: 404 })
	);
	const { useDeleteSheet } = await import("./use-delete-sheet");
	const sheet = renderHook(
		() =>
			useDeleteSheet("account", {
				onAccountDeleted: vi.fn(),
				onDataWiped: () => Promise.resolve(),
			}),
		null
	);
	onTestFinished(sheet.unmount);
	act(() => sheet.result().actions.confirm());
	await vi.waitFor(() => expect(phone.toast).toHaveBeenCalled());
	expect(phone.requested).toHaveBeenCalledOnce();
	expect(phone.toast).toHaveBeenCalledExactlyOnceWith(
		DELETE_COPY.sheets.account.done
	);
});
