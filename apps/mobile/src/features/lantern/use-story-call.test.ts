/**
 * The story card's button on a fake phone whose `Linking` reads `this` like React Native's,
 * so handing `Linking.openURL` on detached fails here as it does on a phone.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { mailtoOf, STORY_MAIL } from "./story-call-model";
import { useStoryCall } from "./use-story-call";

const phone = vi.hoisted(() => ({
	copy: vi.fn<(text: string) => Promise<boolean>>(),
	openURL: vi.fn<(url: string) => Promise<void>>(),
	toast: vi.fn(),
}));

vi.mock("react-native", () => ({
	Linking: new (class {
		_validateURL(url: string) {
			return url;
		}
		openURL(url: string) {
			return phone.openURL(this._validateURL(url));
		}
	})(),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: phone.copy }));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/lib/haptics", () => ({ playSoftPress: () => undefined }));

afterEach(() => {
	vi.clearAllMocks();
});

describe("useStoryCall", () => {
	it("opens the mail app with the story mail, and copies nothing", async () => {
		phone.openURL.mockResolvedValue(undefined);
		await useStoryCall()();
		expect(phone.openURL).toHaveBeenCalledWith(mailtoOf(STORY_MAIL));
		expect(phone.copy).not.toHaveBeenCalled();
		expect(phone.toast).not.toHaveBeenCalled();
	});

	it("copies the address only when no mail app takes the link", async () => {
		phone.openURL.mockRejectedValue(new Error("no activity"));
		phone.copy.mockResolvedValue(true);
		await useStoryCall()();
		expect(phone.copy).toHaveBeenCalledWith(STORY_MAIL.to);
	});
});
