/** The delete sheet: what it says of their chats, and an account whose sign-out fails. */
import { getFunctionName } from "convex/server";
import { act } from "react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { DELETE_COPY } from "../copy";

const phone = vi.hoisted(() => ({
	chatStatus: { live: true } as { banned?: boolean; live: boolean },
	/** This build has Chat v1 in it. */
	hasChat: true,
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
	useQuery: (query: Parameters<typeof getFunctionName>[0], args: unknown) => {
		if (args === "skip") {
			return;
		}
		return getFunctionName(query) === "chat/reads:status"
			? phone.chatStatus
			: null;
	},
}));
vi.mock("@/lib/chat-v1", () => ({
	get CHAT_V1() {
		return phone.hasChat;
	},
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

beforeEach(() => {
	vi.clearAllMocks();
	vi.resetModules();
	phone.chatStatus = { live: true };
	phone.hasChat = true;
	phone.signOut.mockResolvedValue(undefined);
});

async function open(kind: "account" | "data") {
	const { useDeleteSheet } = await import("./use-delete-sheet");
	const sheet = renderHook(
		() =>
			useDeleteSheet(kind, {
				onAccountDeleted: vi.fn(),
				onDataWiped: () => Promise.resolve(),
			}),
		null
	);
	onTestFinished(sheet.unmount);
	return sheet;
}

it.each([
	["this build has no Chat v1", { hasChat: false }, false, false],
	["the server has it off", { chatStatus: { live: false } }, false, false],
	["it is on", {}, true, false],
	[
		"they are banned from it",
		{ chatStatus: { banned: true, live: true } },
		true,
		true,
	],
])("knows of their chats where %s", async (_, now, chat, banned) => {
	Object.assign(phone, now);
	expect((await open("data")).result().state).toMatchObject({ banned, chat });
});

it("goes on saying what it said of their chats once they confirm", async () => {
	const sheet = await open("account");
	act(() => sheet.result().actions.confirm());
	// What the server says to someone who is signed out, or being deleted.
	phone.chatStatus = { live: false };
	sheet.rerender(null);
	await vi.waitFor(() => expect(sheet.result().state.deleted).toBe(true));
	sheet.rerender(null);
	expect(sheet.result().state.chat).toBe(true);
});

it("never says a deletion the server has taken on has failed", async () => {
	phone.signOut.mockRejectedValue(
		Object.assign(new Error("Clerk answered"), { status: 404 })
	);
	const sheet = await open("account");
	act(() => sheet.result().actions.confirm());
	await vi.waitFor(() => expect(phone.toast).toHaveBeenCalled());
	expect(phone.requested).toHaveBeenCalledOnce();
	expect(phone.toast).toHaveBeenCalledExactlyOnceWith(
		DELETE_COPY.sheets.account.done
	);
});
