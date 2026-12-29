/** The field makes way for why they can't send, once the keyboard is out of the way. */
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { Closed } from "../../chat-model";
import { useClosed } from "./use-closed";

const keyboard = vi.hoisted(() => ({
	down: () => undefined as unknown,
	isTheirs: true,
	isUp: false,
}));
vi.mock("../../use-in-front", () => ({ useInFront: () => keyboard.isTheirs }));
vi.mock("react-native-keyboard-controller", () => ({
	KeyboardController: {
		dismiss: () =>
			new Promise<void>((resolve) => {
				keyboard.down = resolve;
			}),
		isVisible: () => keyboard.isUp,
	},
}));

const LOCKED = { text: "Locked" } as Closed;
const RESTRICTED = { text: "Restricted" } as Closed;
const open = (closed?: Closed) => renderHook(useClosed, closed);
const goesDown = () => act(async () => keyboard.down());

beforeEach(() => {
	keyboard.isTheirs = true;
	keyboard.isUp = false;
});

it("leaves the keyboard to what is open over the chat", async () => {
	keyboard.isTheirs = false;
	keyboard.isUp = true;
	keyboard.down = vi.fn();
	const [down, field] = [keyboard.down, open()];
	await act(async () => field.rerender(LOCKED));
	expect(field.result()).toBe(LOCKED);
	expect(keyboard.down).toBe(down);
});

it("says at once why a chat that opens closed is", () => {
	expect(open(LOCKED).result()).toBe(LOCKED);
});

it("closes at once with the keyboard down", async () => {
	const field = open();
	await act(async () => field.rerender(LOCKED));
	expect(field.result()).toBe(LOCKED);
});

it("waits for the keyboard, then says what stops them by then", async () => {
	keyboard.isUp = true;
	const field = open();
	await act(async () => field.rerender(LOCKED));
	expect(field.result()).toBeUndefined();
	await act(async () => field.rerender(RESTRICTED));
	expect(field.result()).toBeUndefined();
	await goesDown();
	expect(field.result()).toBe(RESTRICTED);
	await act(async () => field.rerender(undefined));
	expect(field.result()).toBeUndefined();
	await act(async () => field.rerender(LOCKED));
	expect(field.result()).toBeUndefined();
});

it("keeps the field where it opened again on the way down", async () => {
	keyboard.isUp = true;
	const field = open();
	await act(async () => field.rerender(LOCKED));
	await act(async () => field.rerender(undefined));
	await goesDown();
	expect(field.result()).toBeUndefined();
	await act(async () => field.rerender(LOCKED));
	expect(field.result()).toBeUndefined();
});
