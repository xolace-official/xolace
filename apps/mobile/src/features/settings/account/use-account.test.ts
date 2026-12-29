/** Logging out from Account, where Clerk or the connection may fail. */
import { act } from "react";
import {
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { ACCOUNT_COPY as C } from "./copy";

const phone = vi.hoisted(() => ({
	granted: () => Promise.resolve<string | null>(null),
	mutate: vi.fn(),
	needs: undefined as string | undefined,
	signOut: vi.fn(),
	toast: vi.fn(),
	v1: false,
}));
vi.mock("@/lib/chat-v1", () => ({
	get CHAT_V1() {
		return phone.v1;
	},
}));
vi.mock("@clerk/expo", () => ({
	useClerk: () => ({ signOut: phone.signOut }),
	useUser: () => ({ user: null }),
}));
vi.mock("convex/react", () => ({
	useMutation: () => phone.mutate,
	useQuery: () => undefined,
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn(), reset: vi.fn() }),
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/features/purchases/revenuecat-context", () => ({
	useRevenueCat: () => ({}),
}));
vi.mock("@/features/purchases/store-subscriptions", () => ({
	openStoreSubscriptions: vi.fn(),
}));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ status: "free" }),
}));
vi.mock("@/lib/connection/use-needs-connection", () => ({
	useNeedsConnection: () => phone.needs,
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/convex/use-stable-query", () => ({
	useStableQuery: () => undefined,
}));
vi.mock("@/lib/push-token", () => ({
	getGrantedPushToken: () => phone.granted(),
	PUSH_BUILD: {},
}));
vi.mock("@/lib/use-preference-mutation", () => ({
	usePreferenceMutation: () => vi.fn(),
}));

const pass = (ms: number) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

async function account() {
	const { useAccount } = await import("./use-account");
	const hook = renderHook(
		() => useAccount({ otherWords: false, unsent: 0 }),
		null
	);
	onTestFinished(hook.unmount);
	return {
		...hook,
		/** Taps Log out, and confirms it. */
		logsOut: async () => {
			act(() => hook.result().actions.askLogOut());
			act(() => hook.result().actions.logOut());
			// The widget is cleared first, by modules that load as they are needed.
			await act(async () => {
				await vi.dynamicImportSettled();
			});
			await pass(100);
		},
	};
}

const said = () => phone.toast.mock.calls.map(([title]) => title);

beforeAll(() => {
	vi.resetModules();
});
beforeEach(() => {
	vi.useFakeTimers();
	phone.granted = () => Promise.resolve(null);
	phone.mutate.mockReset();
	phone.needs = undefined;
	phone.v1 = false;
	phone.signOut.mockReset();
	phone.toast.mockReset();
});
afterEach(() => {
	vi.useRealTimers();
});

it("says once that logging out isn't done yet, and then that it is", async () => {
	phone.signOut.mockRejectedValue(new Error("Network request failed"));
	const { logsOut } = await account();
	await logsOut();
	await pass(60_000);
	expect(said()).toEqual([C.logOutWaits.title]);
	phone.signOut.mockResolvedValue(undefined);
	await pass(10_000);
	expect(said()).toEqual([C.logOutWaits.title, C.signedOut]);
});

it("says that logging out failed when Clerk refuses it", async () => {
	phone.signOut.mockRejectedValue(
		Object.assign(new Error("Clerk answered"), { status: 403 })
	);
	const { logsOut } = await account();
	await logsOut();
	expect(said()).toEqual([C.logOutFailed.title]);
});

it.each([
	["a build with Chat v1 takes", true, [[{ pushToken: "token" }]]],
	["today's app doesn't take", false, []],
])(
	"%s the phone back where notifications were turned off in the phone's settings",
	async (_, v1, taken) => {
		phone.v1 = v1;
		const { registerPhone } = await import("@/lib/push-registration");
		await registerPhone(
			vi.fn() as unknown as Parameters<typeof registerPhone>[0],
			{ pushToken: "token" }
		);
		const { logsOut } = await account();
		await logsOut();
		expect(phone.mutate.mock.calls).toEqual(taken);
		expect(phone.signOut).toHaveBeenCalled();
	}
);

const fails = () => Promise.reject(new Error("It broke"));
const never = () => new Promise<never>(() => undefined);
it.each<{
	build?: "today's app";
	granted: () => Promise<string | null>;
	refuses?: string;
	registers?: string;
	taken: string[];
	when: string;
}>([
	{
		granted: () => Promise.resolve("T2"),
		taken: ["T1", "T2"],
		when: "it has another push token by now",
	},
	{
		granted: () => Promise.resolve("T1"),
		taken: ["T1"],
		when: "it still has the same one",
	},
	{ granted: fails, taken: ["T1"], when: "its token can't be asked for" },
	{ granted: never, taken: ["T1"], when: "its token never comes" },
	{
		granted: () => Promise.resolve("T2"),
		refuses: "T1",
		taken: ["T1", "T2"],
		when: "taking back the first one fails",
	},
	{
		granted: () => Promise.resolve("T2"),
		registers: "T3",
		taken: ["T3"],
		when: "this run has registered it",
	},
	{
		build: "today's app",
		granted: () => Promise.resolve("T2"),
		taken: ["T2"],
		when: "the app has no Chat v1",
	},
])(
	"takes back $taken, where an earlier run kept T1 and $when",
	async ({ build, granted, refuses, registers, taken }) => {
		vi.resetModules();
		phone.v1 = !build;
		phone.granted = granted;
		phone.mutate.mockImplementation(({ pushToken }) =>
			pushToken === refuses ? fails() : Promise.resolve(null)
		);
		const lib = await import("@/lib/push-registration");
		lib.wasRegisteredUnder("T1");
		if (registers) {
			await lib.registerPhone(
				vi.fn() as unknown as Parameters<typeof lib.registerPhone>[0],
				{ pushToken: registers }
			);
		}
		const { logsOut } = await account();
		await logsOut();
		await pass(2500);
		expect(phone.mutate.mock.calls.map(([args]) => args.pushToken)).toEqual(
			taken
		);
		expect(phone.signOut).toHaveBeenCalledOnce();
	}
);

it("can't be done while Xolace can't be reached, even from a question already open", async () => {
	const { logsOut, rerender, result } = await account();
	act(() => result().actions.askLogOut());
	expect(result().state.logOutOpen).toBe(true);
	phone.needs = "Needs a connection";
	rerender(null);
	expect(result().state).toMatchObject({
		logOutNeeds: "Needs a connection",
		logOutOpen: false,
	});
	await logsOut();
	expect(phone.signOut).not.toHaveBeenCalled();
	// Nor does the question come back by itself.
	phone.needs = undefined;
	rerender(null);
	expect(result().state.logOutOpen).toBe(false);
});
