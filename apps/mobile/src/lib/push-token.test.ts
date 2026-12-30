import { afterEach, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ showsMessages: false }));
vi.mock("@/modules/chat-push", () => ({
	setOpenChat: vi.fn(),
	showsMessages: () => native.showsMessages,
}));

const build = async (chatV1: boolean, os = "ios", showsMessages = false) => {
	native.showsMessages = showsMessages;
	vi.resetModules();
	vi.doMock("@/lib/chat-v1", () => ({ CHAT_V1: chatV1 }));
	vi.doMock("react-native", () => ({ Platform: { OS: os } }));
	vi.doMock("expo-application", () => ({ nativeApplicationVersion: "2.0.0" }));
	vi.doMock("expo-constants", () => ({ default: {} }));
	vi.doMock("expo-device", () => ({ isDevice: true }));
	vi.doMock("expo-notifications", () => ({ AndroidImportance: {} }));
	return (await import("./push-token")).PUSH_BUILD;
};
afterEach(() => {
	vi.doUnmock("react-native");
	vi.resetModules();
});

// The server sends Chat v1's pushes to whoever says a version, and the older ones to the rest.
it("says its version and platform only from a build with Chat v1 in it", async () => {
	expect(await build(false)).toEqual({ canShowKitItem: true });
	expect(await build(true)).toEqual({
		appVersion: "2.0.0",
		canShowKitItem: true,
		platform: "ios",
	});
	expect(await build(true, "android")).toMatchObject({ platform: "android" });
});

// Told wrongly, their messages would come without a word: such a push holds only ids.
it("says that it shows messages itself only where its native part does", async () => {
	expect(await build(true, "android", true)).toMatchObject({
		canShowMessages: true,
	});
	expect(await build(true, "android")).not.toHaveProperty("canShowMessages");
	expect(await build(false, "android", true)).toEqual({ canShowKitItem: true });
});
