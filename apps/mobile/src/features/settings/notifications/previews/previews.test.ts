/** Message previews, through the screen's data hook (#1322). */
import { act, createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { renderHook, renderTree } from "@/lib/test/mount-hook";

const phone = vi.hoisted(() => ({
	/** The app says that Xolace can't be reached. */
	cantReach: false,
	capture: vi.fn(),
	connected: true,
	notifications: {} as Record<string, unknown>,
	offered: true,
	/** The rows on the screen, by the start of what a screen reader says of each. */
	rows: new Map<string, () => void>(),
	toast: vi.fn(),
	update: vi.fn(),
}));
vi.mock("@/lib/chat-v1", () => ({
	get CHAT_V1() {
		return phone.offered;
	},
}));
vi.mock("convex/react", () => ({
	useMutation: () => vi.fn(),
	useQuery: () => ({ notifications: phone.notifications }),
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: phone.capture }),
}));
vi.mock("react-native", () => ({
	AppState: { addEventListener: () => ({ remove: () => undefined }) },
	Linking: { openSettings: vi.fn() },
	View: "View",
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => phone.cantReach,
	useConnected: () => phone.connected,
}));
vi.mock("@/lib/haptics", () => ({ tap: vi.fn() }));
vi.mock("@/lib/use-token-color", () => ({ useTokenColors: () => ["accent"] }));
vi.mock("@/components/shared/app-text", () => ({ AppText: () => null }));
vi.mock("@/components/shared/icon", () => ({ Icon: () => null }));
vi.mock("@/components/settings-kit/parts", () => {
	const Children = ({ children }: { children: ReactNode }) => children;
	return { Rows: Children, SettingsCard: Children };
});
vi.mock("@/components/settings-kit/tint-press", () => ({
	TintPress: (row: {
		accessibilityLabel: string;
		disabled?: boolean;
		onPress: () => void;
	}) => {
		phone.rows.set(
			row.accessibilityLabel.split(",")[0] ?? "",
			row.disabled ? () => undefined : row.onPress
		);
		return null;
	},
}));
vi.mock("@/lib/push-delivery", () => ({
	deviceTimezone: () => undefined,
	preparePushDelivery: vi.fn(),
}));
vi.mock("@/lib/push-token", () => ({
	getGrantedPushToken: () => Promise.resolve(null),
	getPushPermissionState: () => Promise.resolve("granted"),
	PUSH_BUILD: {},
}));
vi.mock("@/lib/use-preference-mutation", () => ({
	usePreferenceMutation: () => phone.update,
}));

async function screen({ appLockOn = false } = {}) {
	const { useNotifications } = await import("../use-notifications");
	const off = { on: false, set: vi.fn() };
	const hook = renderHook(
		(props: { appLockOn: boolean }) =>
			useNotifications(
				null,
				{ gifts: off, letters: off, pieces: off },
				props.appLockOn
			),
		{ appLockOn }
	);
	onTestFinished(hook.unmount);
	await act(() => Promise.resolve());
	return hook;
}

beforeEach(() => {
	// Files share modules: another may have loaded the hook with its own toast.
	vi.resetModules();
	vi.resetAllMocks();
	phone.update.mockResolvedValue(null);
	phone.notifications = { chat: true, enabled: true };
	phone.offered = true;
	phone.cantReach = false;
	phone.connected = true;
});

it("shows what they chose, and the name and message until they do", async () => {
	expect((await screen()).result().state.chatPreviews).toBe("name_and_message");
	phone.notifications.chatPreviews = "none";
	expect((await screen()).result().state.chatPreviews).toBe("none");
});

it("isn't there before it is offered, nor while chat's pushes are off", async () => {
	phone.notifications.chat = false;
	expect((await screen()).result().state.chatPreviews).toBeNull();
	phone.notifications.chat = true;
	phone.offered = false;
	expect((await screen()).result().state.chatPreviews).toBeNull();
});

it("promises under the switch what this build does", async () => {
	const { chatNote } = await import("../notifications-model");
	expect(chatNote()).toContain("You choose how much they show");
	phone.offered = false;
	expect(chatNote()).toContain("Never what was written");
});

it("says that the app lock doesn't cover them, only while it is on", async () => {
	const hook = await screen({ appLockOn: true });
	expect(hook.result().state.chatPreviewsNote).toContain("App lock");
	hook.rerender({ appLockOn: false });
	expect(hook.result().state.chatPreviewsNote).toBeNull();
});

it("saves the choice alone, so no switch changes with it, and tells PostHog which", async () => {
	const { actions } = (await screen()).result();
	await act(async () => actions.setChatPreviews("name_only"));
	expect(phone.update.mock.calls).toEqual([
		[{ notificationChatPreviews: "name_only" }],
	]);
	expect(phone.capture.mock.calls).toEqual([
		["chat_preview_setting_changed", { value: "name_only" }],
	]);
	expect(phone.toast).not.toHaveBeenCalled();
});

describe("a tap on a row", () => {
	const NAME_AND_MESSAGE = "Name and message";
	const NOTHING = "No name or message";
	/** Saves wait here, in the order Convex sends them. */
	let saves: Array<() => void>;
	const tapOn = (row: string) => act(async () => phone.rows.get(row)?.());
	const asked = () =>
		phone.update.mock.calls.map(
			([args]) => args.notificationChatPreviews as string
		);
	/** The first save still under way ends: the server has it. */
	const saveEnds = async () => {
		phone.notifications.chatPreviews = asked()[asked().length - saves.length];
		await act(async () => saves.shift()?.());
	};

	let tree: ReturnType<typeof renderTree>;
	let Screen: () => ReactNode;
	const open = async () => {
		const { useNotifications } = await import("../use-notifications");
		const { PreviewRows } = await import("./preview-rows");
		const off = { on: false, set: vi.fn() };
		Screen = () => {
			const { actions, state } = useNotifications(
				null,
				{ gifts: off, letters: off, pieces: off },
				false
			);
			return state.chatPreviews
				? createElement(PreviewRows, {
						disabled: state.chatPreviewsLocked,
						onPick: actions.setChatPreviews,
						value: state.chatPreviews,
					})
				: null;
		};
		tree = renderTree(createElement(Screen));
		onTestFinished(tree.unmount);
		await act(() => Promise.resolve());
	};

	beforeEach(async () => {
		saves = [];
		phone.rows.clear();
		phone.notifications.chatPreviews = "none";
		phone.update.mockImplementation(
			() => new Promise((resolve) => saves.push(() => resolve(null)))
		);
		await open();
	});

	it("takes back one still being saved, though its row still looks chosen", async () => {
		await tapOn(NAME_AND_MESSAGE);
		await tapOn(NOTHING);
		expect(asked()).toEqual(["name_and_message", "none"]);
		await saveEnds();
		await saveEnds();
		expect(phone.notifications.chatPreviews).toBe("none");
	});

	it("wins however often they change their mind", async () => {
		await tapOn(NAME_AND_MESSAGE);
		await tapOn(NOTHING);
		// This row looks chosen now, but the other is on its way.
		await saveEnds();
		await tapOn(NAME_AND_MESSAGE);
		await saveEnds();
		await saveEnds();
		expect(phone.notifications.chatPreviews).toBe("name_and_message");
	});

	it("takes it back too once they have left the screen and come back", async () => {
		await tapOn(NAME_AND_MESSAGE);
		tree.unmount();
		await open();
		await tapOn(NOTHING);
		expect(asked()).toEqual(["name_and_message", "none"]);
	});

	it("goes after one still being saved as the connection drops", async () => {
		await tapOn(NAME_AND_MESSAGE);
		phone.connected = false;
		phone.cantReach = true;
		tree.rerender(createElement(Screen));
		await tapOn(NOTHING);
		expect(asked()).toEqual(["name_and_message", "none"]);
		expect(phone.toast).not.toHaveBeenCalled();
		// With nothing left to take back, there is nothing to choose until Xolace can be reached.
		await saveEnds();
		await saveEnds();
		await tapOn(NAME_AND_MESSAGE);
		expect(asked()).toHaveLength(2);
		expect(phone.toast).not.toHaveBeenCalled();
	});

	it("does nothing where it is what they have already", async () => {
		await tapOn(NOTHING);
		expect(asked()).toEqual([]);
	});
});

it("takes no choice without a connection: it would be lost as the app closes", async () => {
	phone.connected = false;
	const hook = await screen();
	// The app says that it is gone only after a moment.
	expect(hook.result().state.chatPreviewsNeed).toBeUndefined();
	await act(async () => hook.result().actions.setChatPreviews("none"));
	expect(phone.update).not.toHaveBeenCalled();
	expect(phone.capture).not.toHaveBeenCalled();
	expect(phone.toast.mock.calls).toEqual([["Needs a connection"]]);
	phone.cantReach = true;
	hook.rerender({ appLockOn: false });
	expect(hook.result().state.chatPreviewsNeed).toBe("Needs a connection");
});

it("says so when it couldn't be saved", async () => {
	phone.update.mockRejectedValue(new Error("Server Error"));
	const { actions } = (await screen()).result();
	await act(async () => actions.setChatPreviews("none"));
	expect(phone.toast).toHaveBeenCalledOnce();
});

it("never tells PostHog more than the choice", async () => {
	const { trackChatPreviews } = await import("./previews-analytics");
	trackChatPreviews({ capture: phone.capture }, {
		name: "River",
		value: "River said hi",
	} as never);
	expect(phone.capture.mock.calls).toEqual([
		["chat_preview_setting_changed", {}],
	]);
});
