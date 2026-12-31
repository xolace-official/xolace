import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	it,
	vi,
} from "vitest";
import { toast } from "@/components/shared/toast";
import { sendRoute } from "@/lib/navigation-gate";
import { renderHook } from "@/lib/test/mount-hook";
import { NOTICE_MS } from "./connect-notice";
import { openKeptLink } from "./kept-link";
import { useNotifications } from "./use-notifications";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
// One clock for them all: the notice remembers when the last one goes.
beforeAll(() => {
	vi.useFakeTimers();
});
afterAll(() => {
	vi.useRealTimers();
	vi.resetModules();
});

const phone = vi.hoisted(() => ({
	beneath: [] as string[],
	open: "crisis-resources",
	tap: (_: object): void => undefined,
}));

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/navigation-gate", () => ({
	navigationHeld: () => false,
	sendRoute: vi.fn(),
}));
vi.mock("@/lib/push-registration", () => ({ registerPhone: vi.fn() }));
vi.mock("@/lib/push-token", () => ({ requestPushToken: vi.fn() }));
vi.mock("@/store/store", () => ({ useAppStore: () => vi.fn() }));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ isSignedIn: true }) }));
vi.mock("convex/react", () => ({
	useMutation: () => vi.fn(),
	useQuery: () => undefined,
}));
vi.mock("expo-notifications", () => ({
	addNotificationResponseReceivedListener: (tap: typeof phone.tap) => {
		phone.tap = tap;
		return { remove: vi.fn() };
	},
	clearLastNotificationResponse: vi.fn(),
	getLastNotificationResponse: () => null,
	setNotificationHandler: vi.fn(),
}));
vi.mock("expo-router", () => ({
	useNavigationContainerRef: () => ({
		getRootState: () => {
			const routes = ["(tabs)", ...phone.beneath, phone.open].map((name) => ({
				key: `${name}-1`,
				name,
			}));
			return {
				key: "root",
				routes: [{ name: "(protected)", state: { key: "stack", routes } }],
			};
		},
	}),
	usePathname: () => `/${phone.open}`,
}));

const ANSWER = { requestId: "r1", type: "chat_declined" };
const EXPIRED = { requestId: "r1", type: "chat_expired" };
/** From a build before Chat v1, which names no request. */
const OLD_REQUEST = { conversationId: "c1", type: "chat_request" };
let hook: { unmount: () => void };
const tapOn = (data: object) =>
	phone.tap({
		notification: { date: 1, request: { content: { data }, identifier: "n" } },
	});

beforeEach(() => {
	vi.mocked(toast).mockClear();
	vi.mocked(sendRoute).mockClear();
	phone.beneath = [];
	phone.open = "crisis-resources";
	hook = renderHook(useNotifications, undefined);
});
afterEach(() => {
	hook.unmount();
	// Past the last notice.
	vi.advanceTimersByTime(NOTICE_MS);
});

it("says an answer waits, over what the tap leaves in front", () => {
	tapOn(ANSWER);
	expect(toast).toHaveBeenCalledExactlyOnceWith(
		"There's an answer in Connect",
		{
			description: "It's there when you're ready.",
			ms: NOTICE_MS,
			silent: false,
		}
	);
	expect(sendRoute).not.toHaveBeenCalled();
});

it.each([
	["a request that ran out", EXPIRED, "There's news in Connect"],
	["an old request to a Xolacer", OLD_REQUEST, "There's a request in Connect"],
])("says what waits for %s", (_, data, title) => {
	tapOn(data);
	expect(toast).toHaveBeenCalledExactlyOnceWith(
		title,
		expect.objectContaining({ description: "It's there when you're ready." })
	);
	expect(sendRoute).not.toHaveBeenCalled();
});

it.each([
	["Today", "(tabs)"],
	["an ordinary page", "quotes"],
	["a chat", "chat/[conversationId]"],
])("opens Connect from %s, with no notice", (_, open) => {
	phone.open = open;
	for (const data of [ANSWER, EXPIRED, OLD_REQUEST]) {
		tapOn(data);
		expect(sendRoute).toHaveBeenLastCalledWith(
			expect.objectContaining({ action: "dismissTo" })
		);
	}
	expect(sendRoute).toHaveBeenCalledTimes(3);
	expect(toast).not.toHaveBeenCalled();
});

it("says nothing over what stays when the tap opens a chat", () => {
	tapOn({ conversationId: "c1", type: "chat_message" });
	expect(sendRoute).toHaveBeenCalledOnce();
	expect(toast).not.toHaveBeenCalled();
});

it("says the next thing at once when it is something else", () => {
	tapOn(ANSWER);
	tapOn(EXPIRED);
	expect(toast).toHaveBeenCalledTimes(2);
	expect(toast).toHaveBeenLastCalledWith(
		"There's news in Connect",
		expect.anything()
	);
});

it("says it once for two quick taps, and again for a later one", () => {
	tapOn(ANSWER);
	vi.advanceTimersByTime(NOTICE_MS - 1);
	tapOn(ANSWER);
	expect(toast).toHaveBeenCalledOnce();
	vi.advanceTimersByTime(NOTICE_MS);
	tapOn(ANSWER);
	expect(toast).toHaveBeenCalledTimes(2);
});

it.each([
	["a voice vent", [], "voice-vent"],
	["a talk", [], "talk"],
	["crisis help opened from a talk", ["talk"], "crisis-resources"],
	["crisis help opened from a vent", ["voice-vent"], "crisis-resources"],
])("isn't read out beside the microphone, over %s", (_, beneath, open) => {
	phone.beneath = beneath;
	phone.open = open;
	tapOn(ANSWER);
	expect(toast).toHaveBeenCalledExactlyOnceWith(
		"There's an answer in Connect",
		expect.objectContaining({ silent: true })
	);
});

it("opens a kept question's link as its reminder's push would", () => {
	const link = "xolace://reflect?kept=k1";
	const href = { params: { kept: "k1" }, pathname: "/reflect" };
	for (const held of ["crisis-resources", "talk"]) {
		phone.open = held;
		expect(openKeptLink(link)).toBe(true);
	}
	expect(sendRoute).not.toHaveBeenCalled();

	phone.open = "(tabs)";
	openKeptLink(link);
	expect(sendRoute).toHaveBeenLastCalledWith(
		expect.objectContaining({ action: "navigate", href })
	);
	phone.beneath = ["reflect"];
	phone.open = "settings";
	openKeptLink(link);
	expect(sendRoute).toHaveBeenLastCalledWith(
		expect.objectContaining({ action: "dismissTo", href })
	);

	hook.unmount();
	expect(openKeptLink(link)).toBe(false);
});
