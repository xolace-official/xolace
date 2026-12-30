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
import { ANSWER_WAITS } from "./answer-notice";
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
	vi.advanceTimersByTime(ANSWER_WAITS.ms);
});

it("says an answer waits, over what the tap leaves in front", () => {
	tapOn(ANSWER);
	expect(toast).toHaveBeenCalledExactlyOnceWith(
		"There's an answer in Connect",
		{
			description: "It's there when you're ready.",
			ms: ANSWER_WAITS.ms,
			silent: false,
		}
	);
	expect(sendRoute).not.toHaveBeenCalled();
});

it("says nothing where the tap leads somewhere, or to no answer", () => {
	tapOn({ requestId: "r1", type: "chat_expired" });
	expect(sendRoute).not.toHaveBeenCalled();
	tapOn({ conversationId: "c1", type: "chat_message" });
	phone.open = "quotes";
	tapOn(ANSWER);
	expect(sendRoute).toHaveBeenCalledTimes(2);
	expect(toast).not.toHaveBeenCalled();
});

it("says it once for two quick taps, and again for a later one", () => {
	tapOn(ANSWER);
	vi.advanceTimersByTime(ANSWER_WAITS.ms - 1);
	tapOn(ANSWER);
	expect(toast).toHaveBeenCalledOnce();
	vi.advanceTimersByTime(ANSWER_WAITS.ms);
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
		ANSWER_WAITS.title,
		expect.objectContaining({ silent: true })
	);
});
