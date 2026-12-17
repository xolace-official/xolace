/**
 * Crisis help's data hook on a fake phone whose `Linking` reads `this` like React Native's,
 * so a hook that hands `Linking.openURL` on detached fails here as it does on a phone.
 */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { COPY } from "./copy";
import { useHelp } from "./use-help";

const phone = vi.hoisted(() => ({
	capture: vi.fn(),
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
vi.mock("expo-router", () => ({ useLocalSearchParams: () => ({}) }));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: phone.capture }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("./detect-country", () => ({ detectCountry: () => "GH" }));

const mount = () => renderHook(useHelp, undefined);
const settle = () => act(async () => {});

afterEach(() => {
	vi.clearAllMocks();
});

describe("useHelp", () => {
	it("dials the emergency number and says nothing when the phone can", async () => {
		phone.openURL.mockResolvedValue(undefined);
		const hook = mount();
		hook.result().actions.callEmergency();
		await settle();
		expect(phone.openURL).toHaveBeenCalledWith("tel:112");
		expect(phone.toast).not.toHaveBeenCalled();
		expect(phone.capture).toHaveBeenCalledWith(
			"emergency_call_tapped",
			expect.anything()
		);
	});

	it("opens the mail app for a report, and says so only when there is none", async () => {
		phone.openURL.mockResolvedValueOnce(undefined);
		const hook = mount();
		hook.result().actions.reportError();
		await settle();
		expect(phone.openURL).toHaveBeenCalledWith(`mailto:${COPY.supportEmail}`);
		expect(phone.toast).not.toHaveBeenCalled();

		phone.openURL.mockRejectedValueOnce(new Error("no activity"));
		hook.result().actions.reportError();
		await settle();
		expect(phone.toast).toHaveBeenCalledWith(COPY.toast.noMail);
	});
});
