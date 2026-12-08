/**
 * Tapping the mic after a live talk drops (Sentry REACT-NATIVE-7C).
 * Failure mode: the room disconnects, the SDK releases its conversation, the
 * mute button is still on screen, and a tap calls `setMuted`, which throws
 * "No active conversation" from a press handler: fatal in a release build.
 */
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useTalk } from "./use-talk";

type Status = "disconnected" | "connecting" | "connected";

const sdk = vi.hoisted(() => ({
	isMuted: false,
	live: false,
	sendUserMessage: vi.fn(),
	setMuted: vi.fn(),
	status: "disconnected" as Status,
}));

vi.mock("@elevenlabs/react-native", () => ({
	useConversation: () => ({
		endSession: () => {
			// The SDK releases the conversation at once; status follows later.
			sdk.live = false;
		},
		getInputVolume: () => 0,
		getOutputVolume: () => 0,
		isMuted: sdk.isMuted,
		isSpeaking: false,
		sendUserMessage: (text: string) => {
			if (!sdk.live) {
				throw new Error("No active conversation. Call startSession() first.");
			}
			sdk.sendUserMessage(text);
		},
		// As @elevenlabs/react's ConversationInput: no conversation, it throws.
		setMuted: (muted: boolean) => {
			if (!sdk.live) {
				throw new Error("No active conversation. Call startSession() first.");
			}
			sdk.setMuted(muted);
		},
		startSession: vi.fn(),
		status: sdk.status,
	}),
}));
vi.mock("convex/react", () => ({
	useAction: () => vi.fn(),
	useMutation: () => vi.fn(() => Promise.resolve(null)),
}));
vi.mock("expo-audio", () => ({ AudioModule: {} }));
vi.mock("expo-router", () => ({ router: { dismissTo: vi.fn() } }));
vi.mock("react-native-reanimated", () => ({
	useSharedValue: (v: number) => ({ get: () => v, set: () => undefined }),
	withTiming: (v: number) => v,
}));

const at = (status: Status, live: boolean) => {
	sdk.status = status;
	sdk.live = live;
};

beforeEach(() => {
	sdk.setMuted.mockClear();
	sdk.sendUserMessage.mockClear();
	sdk.isMuted = false;
});

describe("toggleMic", () => {
	it("mutes a live talk", () => {
		at("connected", true);
		const talk = renderHook(() => useTalk(), undefined);
		talk.result().toggleMic();
		expect(sdk.setMuted).toHaveBeenCalledWith(true);
		talk.unmount();
	});

	it.each([
		["the room dropped and is reconnecting", "connecting"],
		["the room is gone", "disconnected"],
	] as const)("does nothing once %s", (_, status) => {
		at(status, false);
		const talk = renderHook(() => useTalk(), undefined);
		expect(() => talk.result().toggleMic()).not.toThrow();
		expect(sdk.setMuted).not.toHaveBeenCalled();
		talk.unmount();
	});

	it("does nothing after End, before the status catches up", () => {
		at("connected", true);
		const talk = renderHook(() => useTalk(), undefined);
		act(() => talk.result().end());
		expect(() => talk.result().toggleMic()).not.toThrow();
		expect(sdk.setMuted).not.toHaveBeenCalled();
		talk.unmount();
	});
});

describe("send", () => {
	it("sends a typed line in a live talk", () => {
		at("connected", true);
		const talk = renderHook(() => useTalk(), undefined);
		act(() => talk.result().send("hello"));
		expect(sdk.sendUserMessage).toHaveBeenCalledWith("hello");
		talk.unmount();
	});

	it("does nothing after End, before the status catches up", () => {
		at("connected", true);
		const talk = renderHook(() => useTalk(), undefined);
		act(() => talk.result().end());
		expect(() => act(() => talk.result().send("hello"))).not.toThrow();
		expect(sdk.sendUserMessage).not.toHaveBeenCalled();
		talk.unmount();
	});
});
