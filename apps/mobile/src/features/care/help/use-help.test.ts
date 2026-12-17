/**
 * Crisis help's data hook, on fake phone calls: where it was opened from comes in as a
 * prop (the lock screen has no route), and a line that can't open is said where the
 * person can see it: a toast on a route, inline above the app lock, where toasts wait.
 */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { COPY } from "./copy";
import type { HelpOptions } from "./use-help";
import { useHelp } from "./use-help";

const phone = vi.hoisted(() => ({
	announceAboveLock: vi.fn(),
	capture: vi.fn(),
	openURL: vi.fn(),
	toast: vi.fn(),
}));

// Like React Native's: `openURL` reads `this`, so a caller that detaches it breaks here too.
vi.mock("react-native", () => ({
	Linking: new (class {
		validate(url: string) {
			return url;
		}
		openURL(url: string) {
			return phone.openURL(this.validate(url));
		}
	})(),
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: phone.capture }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/lib/announce", () => ({
	announceAboveLock: phone.announceAboveLock,
}));
vi.mock("./detect-country", () => ({ detectCountry: () => "GH" }));

const mount = (options: HelpOptions) => renderHook(useHelp, options);
const settle = () => act(() => Promise.resolve());

afterEach(() => {
	vi.clearAllMocks();
});

describe("useHelp", () => {
	it("counts the opening from where it was opened, given as a prop", () => {
		mount({ from: "app_lock", says: "inline" });
		expect(phone.capture).toHaveBeenCalledWith("crisis_resources_opened", {
			country: "GH",
			entry_point: "app_lock",
		});
	});

	it("dials the emergency number and says nothing when the phone can", async () => {
		phone.openURL.mockResolvedValue(undefined);
		const hook = mount({ from: "app_lock", says: "inline" });
		hook.result().actions.callEmergency();
		await settle();
		expect(phone.openURL).toHaveBeenCalledWith("tel:112");
		expect(hook.result().state.notice).toBeNull();
		expect(phone.capture).toHaveBeenCalledWith(
			"emergency_call_tapped",
			expect.anything()
		);
	});

	it("opens the mail app for a report, and says so only when there is none", async () => {
		phone.openURL.mockResolvedValueOnce(undefined);
		const hook = mount({ from: undefined, says: "toast" });
		hook.result().actions.reportError();
		await settle();
		expect(phone.openURL).toHaveBeenCalledWith(`mailto:${COPY.supportEmail}`);
		expect(phone.toast).not.toHaveBeenCalled();

		phone.openURL.mockRejectedValueOnce(new Error("no activity"));
		hook.result().actions.reportError();
		await settle();
		expect(phone.toast).toHaveBeenCalledWith(COPY.toast.noMail);
	});

	it("above the lock, says a line that can't open inline and aloud, never as a toast", async () => {
		phone.openURL.mockRejectedValue(new Error("no activity"));
		const hook = mount({ from: "app_lock", says: "inline" });
		hook.result().actions.callEmergency();
		await settle();
		// The phone itself refused: the link got as far as the opener.
		expect(phone.openURL).toHaveBeenCalledWith("tel:112");
		expect(hook.result().state.notice).toBe(COPY.toast.noDialer);
		expect(phone.announceAboveLock).toHaveBeenCalledWith(COPY.toast.noDialer);
		expect(phone.toast).not.toHaveBeenCalled();
	});

	it("above the lock, clears what it said once the next line opens", async () => {
		phone.openURL.mockRejectedValueOnce(new Error("no activity"));
		const hook = mount({ from: "app_lock", says: "inline" });
		hook.result().actions.reportError();
		await settle();
		expect(phone.openURL).toHaveBeenCalledWith(`mailto:${COPY.supportEmail}`);
		expect(hook.result().state.notice).toBe(COPY.toast.noMail);
		phone.openURL.mockResolvedValueOnce(undefined);
		hook.result().actions.callEmergency();
		await settle();
		expect(hook.result().state.notice).toBeNull();
	});

	it("on a route, says a line that can't open as a toast", async () => {
		phone.openURL.mockRejectedValue(new Error("no activity"));
		const hook = mount({ from: undefined, says: "toast" });
		hook.result().actions.reportError();
		await settle();
		expect(phone.openURL).toHaveBeenCalledWith(`mailto:${COPY.supportEmail}`);
		expect(phone.toast).toHaveBeenCalledWith(COPY.toast.noMail);
		expect(hook.result().state.notice).toBeNull();
		expect(phone.announceAboveLock).not.toHaveBeenCalled();
	});
});
