/**
 * Where a tapped tile goes with a kit item on it (#1251). Failure mode: the
 * server refuses the offer as they tap it, and the kit opens all the same.
 */
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_KIT_OFFER } from "@/lib/kit-offer/fixture-kit-offer";
import { offerHref } from "@/lib/kit-offer/kit-offer";
import { renderHook } from "@/lib/test/mount-hook";
import { useWhereNext } from "./use-where-next";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	called: [] as [string, unknown][],
	replace: vi.fn(),
}));
vi.mock("convex/react", () => ({
	useMutation: (ref: never) => (args: unknown) => {
		app.called.push([getFunctionName(ref), args]);
		return Promise.resolve(null);
	},
}));
vi.mock("expo-router", () => ({
	useFocusEffect: (effect: () => unknown) => {
		effect();
	},
	useRouter: () => ({ replace: app.replace }),
}));
vi.mock("react-native", () => ({ Linking: { openURL: vi.fn() } }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/convex/use-full-context", () => ({
	useFullContext: () => null,
}));
vi.mock("@/lib/path-session/session-end-href", () => ({
	useSessionEndHref: () => () => "/session-end",
}));
vi.mock("@/lib/profile-summary", () => ({ useProfileSummary: () => null }));
vi.mock("@/store/store", () => ({ useAppStore: () => vi.fn() }));
vi.mock("./report-failure", () => ({ reportFailure: vi.fn() }));
vi.mock("./session-service", () => ({ extractErrorMessage: String }));

type Args = Parameters<typeof useWhereNext>;
const m = {
	handleSelectSolo: () => Promise.resolve(true),
	sessionId: "s1" as Id<"sessions">,
	state: { entryText: "", screen: "path-selection" },
} as unknown as Args[0];

/** The solo tile tapped, still holding the offer it was drawn with. */
const tapSolo = async (stands: boolean) => {
	const solo = {
		offer: FIXTURE_KIT_OFFER,
		pass: vi.fn(),
		take: () => stands,
	};
	const hook = renderHook(
		() => useWhereNext(m, { heard: null, setHeard: vi.fn(), solo }),
		undefined
	);
	await act(async () => {
		hook.result().goPath("solo");
		await new Promise((r) => setTimeout(r, 0));
	});
	hook.unmount();
};

beforeEach(() => {
	app.called = [];
	app.replace.mockClear();
});

describe("the solo tile with a kit item on it", () => {
	it("opens the kit at the item, and closes the session", async () => {
		await tapSolo(true);
		expect(app.replace.mock.calls).toEqual([[offerHref(FIXTURE_KIT_OFFER)]]);
		expect(app.called).toEqual([
			["sessions:completePath", { pathCompleted: true, sessionId: "s1" }],
		]);
	});

	it("is Sit with this once the server has refused the item", async () => {
		await tapSolo(false);
		expect(app.replace.mock.calls).toEqual([["/sit-with-this"]]);
		expect(app.called).toEqual([]);
	});
});
