/**
 * Where a tapped tile goes with a kit item on it (#1251). Failure mode: the
 * server refuses the offer as they tap it, and the kit opens all the same. And with someone's
 * words on the peers tile (#1396): the screen it opens isn't told which.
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
	capture: vi.fn(),
	replace: vi.fn(),
	toast: vi.fn(),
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
	useRouter: () => ({
		back: vi.fn(),
		canGoBack: () => true,
		replace: app.replace,
	}),
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: app.capture }),
}));
vi.mock("react-native", () => ({ Linking: { openURL: vi.fn() } }));
vi.mock("@/components/shared/toast", () => ({ toast: app.toast }));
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
	handleSelectPeers: () => Promise.resolve(true),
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
		() =>
			useWhereNext(m, { heard: null, peerLine: null, setHeard: vi.fn(), solo }),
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
	app.capture.mockClear();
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
});

describe("the peers tile", () => {
	const LINE = {
		id: "r1" as Id<"reflections">,
		text: "Tired of being strong.",
	};

	it.each([
		[LINE, { params: { lineId: "r1" }, pathname: "/peer-reflections" }, 1],
		[null, "/peer-reflections", 0],
	])("showing %o opens %o", async (peerLine, href, opened) => {
		const solo = { offer: null, pass: vi.fn(), take: () => false };
		const hook = renderHook(
			() => useWhereNext(m, { heard: null, peerLine, setHeard: vi.fn(), solo }),
			undefined
		);
		await act(async () => {
			hook.result().goPath("peers");
			await new Promise((r) => setTimeout(r, 0));
		});
		hook.unmount();
		expect(app.replace.mock.calls).toEqual([[href]]);
		expect(app.capture.mock.calls).toEqual(
			Array.from({ length: opened }, () => ["peer_line_opened"])
		);
	});
});

describe("leaving Reflect", () => {
	const PICKED = { entryText: "", selectedTextures: ["hollow"] };
	const said = (how: "close" | "stepAway", state: object) => {
		app.toast.mockClear();
		const solo = { offer: null, pass: vi.fn(), take: () => false };
		const at = { ...m, state } as unknown as Args[0];
		const hook = renderHook(
			() =>
				useWhereNext(at, {
					heard: null,
					peerLine: null,
					setHeard: vi.fn(),
					solo,
				}),
			undefined
		);
		act(() => hook.result()[how]());
		hook.unmount();
		return app.toast.mock.calls.flat();
	};

	it("says picked words are kept, and only what was sent keeps going", () => {
		const kept = ["Draft kept on the card"];
		expect(said("close", { ...PICKED, screen: "idle" })).toEqual(kept);
		const wait = { ...PICKED, screen: "processing" };
		expect(said("stepAway", { ...wait, heldSend: {} })).toEqual(kept);
		expect(said("stepAway", { ...wait, heldSend: null })).toEqual([
			"It keeps going. Today will show when it’s ready.",
		]);
		const empty = { entryText: "", screen: "idle", selectedTextures: [] };
		expect(said("close", empty)).toEqual([]);
	});
});
