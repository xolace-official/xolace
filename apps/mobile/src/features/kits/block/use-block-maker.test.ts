/** The toast's Undo takes back the one block it follows, never the whole of it. */
import { getFunctionName } from "convex/server";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { KitPageState } from "../kit-page-data";
import { KIT_BLOCK } from "./copy";
import { useBlockMaker } from "./use-block-maker";

interface Shown {
	action?: { label: string; onPress: () => Promise<unknown> };
}
const app = vi.hoisted(() => ({
	/** What `kits.blocks.block` answers. */
	blocked: {} as object,
	/** Each block, undo and unblock sent, with its args. */
	sent: [] as [string, unknown][],
	toasts: [] as [string, unknown][],
}));
vi.mock("convex/react", () => ({
	useMutation:
		(mutation: Parameters<typeof getFunctionName>[0]) => (args: unknown) => {
			const name = getFunctionName(mutation).split(":")[1] ?? "";
			app.sent.push([name, args]);
			return Promise.resolve(name === "block" ? app.blocked : { ok: true });
		},
}));
vi.mock("@/components/shared/toast", () => ({
	toast: (message: string, opts: unknown) => app.toasts.push([message, opts]),
}));
vi.mock("@/lib/haptics", () => ({ playSoftPress: vi.fn() }));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("expo-router", () => ({
	router: { back: vi.fn(), canGoBack: () => true },
	useNavigation: () => ({ isFocused: () => true }),
}));

const KIT = { kitId: "kit_b" };
const PAGE = {
	makerBlock: { blocked: false, name: "Efua" },
	phase: "ready",
} as unknown as KitPageState;

/** Blocks from the page, and gives the toast it leaves up. */
async function toastAfterBlocking(blocked: object) {
	app.blocked = blocked;
	const hook = renderHook(
		(page: KitPageState) => useBlockMaker(KIT, page),
		PAGE
	);
	await act(() => hook.result().blockMaker());
	const [message, opts] = app.toasts.at(-1) ?? [];
	expect(message).toBe(KIT_BLOCK.done("Efua"));
	return opts as Shown;
}

afterEach(() => {
	app.sent.length = 0;
	app.toasts.length = 0;
});

it("undoes the block it follows, and doesn't unblock the maker", async () => {
	const { action } = await toastAfterBlocking({ ok: true, undoId: "u2" });
	await act(async () => {
		await action?.onPress();
	});

	expect(app.sent).toEqual([
		["block", KIT],
		["undo", { undoId: "u2" }],
	]);
	expect(app.toasts.at(-1)?.[0]).toBe(KIT_BLOCK.undoDone);
});

it("offers no Undo when they were blocked already", async () => {
	expect((await toastAfterBlocking({ ok: true })).action).toBeUndefined();
});
