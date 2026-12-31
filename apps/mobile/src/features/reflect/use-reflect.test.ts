/**
 * Reflect before the server has answered. Failure modes: nobody can write until it
 * does; a session left open wipes or takes in what they typed; a send beside it
 * starts a second one.
 */
import { getFunctionName } from "convex/server";
import { act } from "react";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { ReflectDraftGuard, wipeReflectDraft } from "@/lib/reflect-draft";
import { noteSignedIn } from "@/lib/signed-in";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import { type RenderedHook, renderHook } from "@/lib/test/mount-hook";
import { useReflectData } from "./use-reflect";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	called: [] as [string, unknown][],
	/** The mutations that wait for a connection: each lands, or fails, when a test says. */
	landing: null as
		| null
		| {
				fail: (error: Error) => void;
				land: (value: unknown) => void;
				name: string;
		  }[],
	/** Told as the app goes to the background and comes back. */
	listeners: new Set<(state: string) => void>(),
	mode: "day",
	/** What each query answers; one that isn't here has not answered. */
	server: {} as Record<string, unknown>,
	store: {} as Record<string, unknown>,
	take: false,
	toast: vi.fn(),
	/** Every send that waited, so none is still on its way in the next test. */
	unanswered: [] as ((error: Error) => void)[],
	userId: "user_1",
	waiting: undefined as unknown,
	/** Each account's own questions: Convex keeps one answer per set of arguments. */
	waitingFor: null as null | Record<string, unknown>,
}));
interface Asked {
	clerkUserId?: string;
}
vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("convex/react", () => ({
	useMutation: (ref: never) => {
		const name = getFunctionName(ref);
		const call = (args: unknown) => {
			app.called.push([name, args]);
			const { landing } = app;
			if (landing) {
				return new Promise((resolve, fail) => {
					landing.push({ fail, land: resolve, name });
					app.unanswered.push(fail);
				});
			}
			return Promise.resolve(name === "sessions:initiate" ? "new" : null);
		};
		return Object.assign(call, { withOptimisticUpdate: () => call });
	},
	useQueries: ({ questions }: { questions: { args: Asked } }) => ({
		questions: app.waitingFor
			? app.waitingFor[questions.args.clerkUserId ?? ""]
			: app.waiting,
	}),
	useQuery: (ref: never, args: unknown) =>
		args === "skip" ? undefined : app.server[getFunctionName(ref)],
}));
const posthog = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => posthog }));
vi.mock("@clerk/expo", () => ({
	useAuth: () => ({ isLoaded: true, userId: app.userId }),
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("expo-observe", () => ({ AppMetrics: { logEvent: vi.fn() } }));
vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: (state: string) => void) => {
			app.listeners.add(listener);
			return { remove: () => app.listeners.delete(listener) };
		},
	},
	Platform: { OS: "ios" },
}));
vi.mock("react-native-pulsar", () => ({ Presets: { wobble: vi.fn() } }));
vi.mock("@/components/shared/toast", () => ({ toast: app.toast }));
vi.mock("@/context/session-mode-context", () => ({
	useSessionMode: () => ({ isNight: app.mode === "night", mode: app.mode }),
}));
vi.mock("@/features/purchases/use-paywall", () => ({
	usePaywall: () => vi.fn(),
}));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ isPlus: false, status: "free" }),
}));
vi.mock("@/lib/connection/use-connection", () => ({
	useReach: () => "reachable",
}));
vi.mock("@/lib/haptics", () => ({ playSoftPress: vi.fn() }));
vi.mock("@/lib/tool-use/use-mark-tool-used", () => ({
	useMarkToolUsed: () => vi.fn(),
}));
vi.mock("@/store/store", async (original) => {
	const { pendingPromptOf } = await original<typeof import("@/store/store")>();
	const useAppStore = (pick: (s: object) => unknown) => pick(app.store);
	return {
		pendingPromptOf,
		useAppStore: Object.assign(useAppStore, { getState: () => app.store }),
	};
});
vi.mock("./mirror/use-mirror-audio", () => ({ useMirrorAudio: () => ({}) }));
vi.mock("./mirror/use-talk-say-more", () => ({ useTalkSayMore: () => null }));
vi.mock("./motion", () => ({ NUDGE: { dayMs: 8000, nightMs: 8000 } }));
vi.mock("./session/report-failure", () => ({ reportFailure: vi.fn() }));
vi.mock("./session/use-solo-offer", () => ({ useSoloOffer: () => ({}) }));
vi.mock("./session/use-where-next", () => ({ useWhereNext: () => ({}) }));
vi.mock("./write/dictation/use-dictation", () => ({
	useDictation: () => ({
		abortRecording: vi.fn(),
		dictationUpsell: { isOpen: false },
		isRecording: app.take,
		plusDictation: null,
	}),
}));

const DRAFT = "xolace-reflect-draft";
const ACTIVE = "sessions:getActive";
const BY_ID = "sessions:getById";
const MIRROR = {
	_id: "open",
	mirrorText: "You sound tired.",
	rawInput: "long week",
	state: "mirror_delivered",
};

let hook: RenderedHook<undefined, ReturnType<typeof useReflectData>>;
const state = () => hook.result().state;
const settle = () => act(async () => vi.advanceTimersByTimeAsync(0));
const write = (text: string) => act(() => hook.result().actions.setText(text));
const send = async () => {
	act(() => {
		hook.result().actions.send();
	});
	await settle();
};
const answer = async (server: Record<string, unknown>) => {
	Object.assign(app.server, server);
	hook.rerender(undefined);
	await settle();
};
/** The wait, then the landing: the second starts only once the first has drawn. */
const land = async () => {
	await act(async () => vi.advanceTimersByTimeAsync(5000));
	await act(async () => vi.advanceTimersByTimeAsync(5000));
};
const started = () =>
	app.called.filter(([name]) => name === "sessions:initiate").length;

beforeEach(async () => {
	vi.useFakeTimers({ now: new Date(2026, 5, 10, 9) });
	vi.clearAllMocks();
	app.called = [];
	app.landing = null;
	noteSignedIn("user_1");
	app.mode = "day";
	app.server = {};
	app.take = false;
	app.userId = "user_1";
	app.waiting = undefined;
	app.waitingFor = null;
	app.store = {
		clearPendingPrompt: () => {
			app.store.pendingEventPrompt = null;
		},
		clearReplySeed: vi.fn(),
		pendingEventPrompt: null,
		replySeed: null,
		setHomeComposing: vi.fn(),
		textureSetId: "flat",
	};
	await zustandJSONStorage.removeItem(DRAFT);
	hook = renderHook(() => useReflectData(), undefined);
});
afterEach(async () => {
	hook.unmount();
	app.landing = null;
	for (const fail of app.unanswered.splice(0)) {
		fail(new Error("the test is over"));
	}
	await settle();
	vi.useRealTimers();
});

describe("before the server has answered", () => {
	it("asks the built-in question and takes their words", () => {
		expect(state()).toMatchObject({
			prompt: "What’s sitting with you right now?",
			stage: "write",
		});
		write("long day");
		expect(state().text).toBe("long day");
	});

	it("holds a send until it knows no session is open, then sends it once", async () => {
		write("long day");
		await send();
		expect(state().stage).toBe("wait");
		expect(started()).toBe(0);
		await answer({ [ACTIVE]: null });
		hook.rerender(undefined);
		await settle();
		expect(started()).toBe(1);
		expect(app.called).toContainEqual([
			"sessions:submitInput",
			expect.objectContaining({ rawText: "long day", sessionId: "new" }),
		]);
	});

	it.each(["long day", ""])(
		"tells the mirror when they pressed send, not when it went (%o)",
		async (text) => {
			app.mode = "night";
			act(() => hook.result().actions.togglePick("hollow"));
			if (text) {
				write(text);
				await act(async () => vi.advanceTimersByTimeAsync(5000));
			}
			await send();
			await act(async () => vi.advanceTimersByTimeAsync(9 * 3_600_000));
			app.mode = "day";
			await answer({ [ACTIVE]: null });
			expect(app.called).toContainEqual([
				"sessions:initiate",
				expect.objectContaining({ sessionMode: "night" }),
			]);
			expect(app.called).toContainEqual([
				"sessions:submitInput",
				expect.objectContaining({ inputDuration: text ? 5000 : undefined }),
			]);
		}
	);

	it("starts the writing time again for words an open session gave back", async () => {
		write("long day");
		await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
		await act(async () => vi.advanceTimersByTimeAsync(9 * 3_600_000));
		await answer({
			[ACTIVE]: null,
			[BY_ID]: { ...MIRROR, state: "completed" },
		});
		write("long day, still");
		await act(async () => vi.advanceTimersByTimeAsync(2000));
		await send();
		expect(app.called).toContainEqual([
			"sessions:submitInput",
			expect.objectContaining({ inputDuration: 2000 }),
		]);
	});

	it("holds picked words on their own the same way", async () => {
		act(() => hook.result().actions.togglePick("hollow"));
		await send();
		expect(started()).toBe(0);
		await answer({ [ACTIVE]: null });
		expect(app.called).toContainEqual([
			"sessions:submitInput",
			expect.objectContaining({ rawText: "hollow" }),
		]);
	});
});

describe("feeling words they picked", () => {
	/** Reflect closed, or the app gone, and opened again. */
	const reopen = async () => {
		hook.unmount();
		hook = renderHook(() => useReflectData(), undefined);
		await settle();
	};
	const pick = () => act(() => hook.result().actions.togglePick("hollow"));
	const SENT = expect.objectContaining({ textures: ["hollow"] });

	it("wait as a draft when Reflect closes on a held send, with or without text", async () => {
		pick();
		await send();
		expect(state()).toMatchObject({ held: true, stage: "wait" });
		await reopen();
		expect(state()).toMatchObject({
			held: false,
			picks: ["hollow"],
			stage: "write",
			text: "",
		});
		write("long day");
		await send();
		await reopen();
		expect(state()).toMatchObject({ picks: ["hollow"], text: "long day" });
		await answer({ [ACTIVE]: null });
		expect(started()).toBe(0);
	});

	it("still go with the text they came back with, as both", async () => {
		pick();
		write("long day");
		await reopen();
		await answer({ [ACTIVE]: null });
		await send();
		expect(app.called).toContainEqual([
			"sessions:initiate",
			expect.objectContaining({ entryType: "guided_entry" }),
		]);
		expect(app.called).toContainEqual(["sessions:submitInput", SENT]);
	});

	it("are a draft until they have gone, and none after", async () => {
		await answer({ [ACTIVE]: null });
		pick();
		act(() => {
			hook.result().actions.send();
		});
		expect(await zustandJSONStorage.getItem(DRAFT)).toContain("hollow");
		await settle();
		expect(app.called).toContainEqual(["sessions:submitInput", SENT]);
		expect(await zustandJSONStorage.getItem(DRAFT)).toBeNull();
	});

	it("may be missing from a draft an older app saved", async () => {
		const old = { savedAt: Date.now(), text: "long day", userId: "user_1" };
		await zustandJSONStorage.setItem(DRAFT, JSON.stringify(old));
		await reopen();
		expect(state()).toMatchObject({ picks: [], text: "long day" });
	});

	it("go with the text when the draft is wiped", async () => {
		pick();
		write("long day");
		await act(() => wipeReflectDraft());
		expect(state()).toMatchObject({ picks: [], text: "" });
		await reopen();
		expect(state()).toMatchObject({ picks: [], text: "" });
	});

	it("aren't another account's", async () => {
		pick();
		await reopen();
		app.userId = "user_2";
		hook.rerender(undefined);
		expect(state().picks).toEqual([]);
		await reopen();
		expect(state().picks).toEqual([]);
	});

	it("are kept, and said to be, when a session is found open", async () => {
		pick();
		await send();
		await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
		expect(app.toast).toHaveBeenCalledWith("Draft kept on the card");
		expect(state().sentPicks).toEqual([]);
		await reopen();
		expect(state().picks).toEqual(["hollow"]);
	});
});

describe("a send on its way as the connection drops", () => {
	const words = () =>
		state()
			.yourWords.map(([t]) => t)
			.join("");
	const open = () => {
		hook = renderHook(() => useReflectData(), undefined);
		return settle();
	};
	const close = () => hook.unmount();
	/** The app gone and started again: whatever was only in memory is lost. */
	const relaunch = async () => {
		close();
		app.landing = [];
		vi.resetModules();
		const fresh = await import("./use-reflect");
		hook = renderHook(() => fresh.useReflectData(), undefined);
		await settle();
	};
	const goOffline = () => {
		app.landing = [];
	};
	const arrive = async (value: unknown) => {
		app.landing?.shift()?.land(value);
		await settle();
	};
	const fail = async () => {
		app.landing?.shift()?.fail(new Error("no"));
		await settle();
	};
	const submitted = () =>
		app.called.filter(([name]) => name === "sessions:submitInput");
	/** Sent with no session open. */
	const sendOffline = async (text = "long day") => {
		await answer({ [ACTIVE]: null });
		goOffline();
		act(() => hook.result().actions.togglePick("hollow"));
		if (text) {
			write(text);
		}
		await send();
	};
	const sendAndClose = async (text?: string) => {
		await sendOffline(text);
		close();
	};

	it.each([
		["long day", "long day"],
		["", ""],
	])(
		"shows the wait when Reflect opens again, and goes once (%o)",
		async (text, shown) => {
			await sendAndClose(text);
			await open();
			expect(state()).toMatchObject({
				held: false,
				sentPicks: ["hollow"],
				stage: "wait",
			});
			expect(words()).toBe(shown);
			await send();
			await arrive("new");
			const reading = {
				...MIRROR,
				rawInput: text || "hollow",
				state: "processing",
			};
			// Convex has the open session by the time it settles the send.
			await answer({ [ACTIVE]: reading, [BY_ID]: reading });
			await arrive(null);
			expect(started()).toBe(1);
			expect(submitted()).toHaveLength(1);
			expect(await zustandJSONStorage.getItem(DRAFT)).toBeNull();
			expect(state()).toMatchObject({ sentPicks: ["hollow"], stage: "wait" });
			expect(words()).toBe(shown);
		}
	);

	it.each(["opened again", "closed"])(
		"gives the words back when it fails (Reflect %s)",
		async (reflect) => {
			await sendAndClose();
			if (reflect !== "closed") {
				await open();
			}
			await fail();
			if (reflect === "closed") {
				await open();
			} else {
				expect(state().error).not.toBeNull();
				expect(words()).toBe("long day");
				act(() => hook.result().actions.startOver());
				await settle();
			}
			expect(state()).toMatchObject({
				picks: ["hollow"],
				stage: "write",
				text: "long day",
			});
			await act(async () => vi.advanceTimersByTimeAsync(2000));
			expect(await zustandJSONStorage.getItem(DRAFT)).toContain("long day");
		}
	);

	it.each(["startOver", "retry"] as const)(
		"gives them back in the Reflect that sent it too (%s)",
		async (press) => {
			await answer({ [ACTIVE]: null });
			goOffline();
			write("long day");
			await send();
			await fail();
			expect(state().error).not.toBeNull();
			act(() => hook.result().actions[press]());
			await settle();
			expect(state()).toMatchObject({ stage: "write", text: "long day" });
		}
	);

	it("is a draft again if the app was killed before it left", async () => {
		await sendAndClose();
		app.server = {};
		await relaunch();
		expect(state()).toMatchObject({
			picks: ["hollow"],
			stage: "write",
			text: "long day",
		});
	});

	it.each([
		["long day", "write"],
		["long day", "send"],
		["", "write"],
	])(
		"isn't a draft if the server had it before the app was killed (%o, then %s)",
		async (text, then) => {
			await sendAndClose(text);
			app.server = {};
			await relaunch();
			if (then === "send") {
				await send();
			}
			const sent = { ...MIRROR, rawInput: text || "hollow" };
			await answer({ [ACTIVE]: sent, [BY_ID]: sent });
			expect(app.toast).not.toHaveBeenCalled();
			expect(state().sentPicks).toEqual(["hollow"]);
			expect(words()).toBe(text);
			expect(await zustandJSONStorage.getItem(DRAFT)).toBeNull();
			await answer({
				[ACTIVE]: null,
				[BY_ID]: { ...sent, state: "completed" },
			});
			expect(state()).toMatchObject({ picks: [], stage: "write", text: "" });
			expect(started()).toBe(1);
		}
	);

	it("gives them back when the server refuses the words, not only the session", async () => {
		await sendOffline();
		await arrive("new");
		await answer({ [BY_ID]: { _id: "new", state: "initiated" } });
		await fail();
		await answer({ [BY_ID]: { _id: "new", state: "abandoned" } });
		await arrive(null);
		await answer({});
		expect(state().error).not.toBeNull();
		act(() => hook.result().actions.startOver());
		await settle();
		expect(state()).toMatchObject({
			picks: ["hollow"],
			stage: "write",
			text: "long day",
		});
	});

	describe("with a session open elsewhere by the time it fails", () => {
		const CRISIS = { ...MIRROR, escalationTriggered: true };

		it.each([
			["never closed", CRISIS, { heavy: true }],
			["opened again", CRISIS, { heavy: true }],
			["opened again", { ...MIRROR, state: "processing" }, { stage: "wait" }],
		])(
			"leaves that on screen, and keeps the words (Reflect %s)",
			async (reflect, session, shows) => {
				await sendOffline();
				if (reflect === "opened again") {
					close();
					await open();
				}
				await answer({ [ACTIVE]: session, [BY_ID]: session });
				await land();
				expect(state()).toMatchObject(shows);
				await fail();
				expect(state()).toMatchObject({ ...shows, error: null });
				expect(words()).toBe("long week");
				expect(state().sentPicks).toEqual([]);
				await answer({ [ACTIVE]: null, [BY_ID]: undefined });
				expect(state()).toMatchObject({
					picks: ["hollow"],
					stage: "write",
					text: "long day",
				});
			}
		);

		it("goes back to the wait if that one ends first, and then to the words", async () => {
			await sendAndClose();
			await open();
			await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
			await land();
			await answer({ [ACTIVE]: null, [BY_ID]: undefined });
			expect(state().stage).toBe("wait");
			expect(words()).toBe("long day");
			await fail();
			act(() => hook.result().actions.startOver());
			await settle();
			expect(state()).toMatchObject({ stage: "write", text: "long day" });
		});

		it("still shows the error over one that has no screen", async () => {
			await sendAndClose();
			await open();
			const begun = { _id: "open", state: "initiated" };
			await answer({ [ACTIVE]: begun, [BY_ID]: begun });
			await fail();
			expect(state().error).not.toBeNull();
		});
	});

	describe("once it lands, in a Reflect opened again", () => {
		it("stays on the wait until it's known whether a session is open", async () => {
			await sendAndClose();
			app.server = {};
			await open();
			await arrive("new");
			await arrive(null);
			expect(state().stage).toBe("wait");
			await answer({ [ACTIVE]: null });
			expect(state().stage).toBe("write");
		});

		const reading = { ...MIRROR, rawInput: "long day", state: "processing" };

		it.each([true, false])(
			"goes back to writing when its session is closed (seen open: %o)",
			async (seen) => {
				await sendAndClose();
				await open();
				await arrive("new");
				if (seen) {
					await answer({ [ACTIVE]: reading, [BY_ID]: reading });
				}
				await arrive(null);
				if (seen) {
					expect(state().stage).toBe("wait");
				}
				await answer({ [ACTIVE]: null, [BY_ID]: undefined });
				expect(state()).toMatchObject({ picks: [], stage: "write", text: "" });
			}
		);
	});

	it.each(["long day", ""])(
		"still sends what was held when an earlier session is found closed (%o)",
		async (text) => {
			const begun = { _id: "old", state: "initiated" };
			await answer({ [ACTIVE]: begun, [BY_ID]: begun });
			act(() => hook.result().actions.togglePick("hollow"));
			if (text) {
				write(text);
			}
			await answer({ [ACTIVE]: undefined, [BY_ID]: undefined });
			await send();
			expect(state()).toMatchObject({ held: true, stage: "wait" });
			await answer({ [ACTIVE]: null });
			expect(started()).toBe(1);
			expect(state()).toMatchObject({ sentPicks: ["hollow"], stage: "wait" });
			expect(words()).toBe(text);
		}
	);

	describe("when the account changes", () => {
		const switchTo = (userId: string) => {
			app.userId = userId;
			const guard = renderHook(() => ReflectDraftGuard(), undefined);
			guard.unmount();
		};

		it.each(["closed", "opened again", "never closed"])(
			"shows the next person neither the wait nor the words (Reflect %s)",
			async (reflect) => {
				await sendOffline();
				if (reflect === "opened again") {
					close();
					await open();
				}
				switchTo("user_2");
				if (reflect === "closed") {
					close();
					await open();
				} else {
					hook.rerender(undefined);
				}
				expect(state()).toMatchObject({ picks: [], stage: "write", text: "" });
				await fail();
				expect(state()).toMatchObject({ error: null, stage: "write" });
			}
		);

		it("doesn't put the words in the next person's account", async () => {
			await sendAndClose();
			switchTo("user_2");
			await arrive("new");
			expect(submitted()).toEqual([]);
			expect(app.called).toContainEqual([
				"sessions:initiate",
				expect.objectContaining({ clerkUserId: "user_1" }),
			]);
			expect(app.called).toContainEqual([
				"sessions:abandon",
				{ sessionId: "new" },
			]);
		});

		it("leaves the next person's own draft alone as it lands", async () => {
			await sendAndClose();
			await arrive("new");
			switchTo("user_2");
			await open();
			write("mine");
			await act(async () => vi.advanceTimersByTimeAsync(2000));
			await arrive(null);
			expect(await zustandJSONStorage.getItem(DRAFT)).toContain("mine");
		});
	});
});

describe("a picked question", () => {
	const QUESTION = { questionId: "q1", text: "What is today asking of you?" };
	const SHOWN = [
		"openingQuestions/pick:markShown",
		{ clerkUserId: "user_1", questionId: "q1" },
	];
	/** Reflect opened with a question already on the phone. */
	const open = async (
		server: Record<string, unknown>,
		waiting: unknown = [QUESTION]
	) => {
		hook.unmount();
		app.called = [];
		app.server = server;
		app.waiting = waiting;
		hook = renderHook(() => useReflectData(), undefined);
		await settle();
	};

	it("is asked, and marked shown", async () => {
		await open({ [ACTIVE]: null });
		expect(state().prompt).toBe(QUESTION.text);
		expect(app.called).toEqual([SHOWN]);
	});

	it("isn't marked until it's known that no session takes the screen", async () => {
		await open({});
		expect(state().prompt).toBe(QUESTION.text);
		expect(app.called).toEqual([]);
		await answer({ [ACTIVE]: null });
		expect(app.called).toEqual([SHOWN]);
	});

	it.each(["rest", ""])(
		"is marked shown as a held answer to it goes (%o)",
		async (text) => {
			await open({});
			act(() => hook.result().actions.togglePick("hollow"));
			if (text) {
				write(text);
			}
			await send();
			expect(app.called).toEqual([]);
			await answer({ [ACTIVE]: null });
			expect(app.called.filter(([name]) => name === SHOWN[0])).toEqual([SHOWN]);
			expect(app.called).toContainEqual([
				"sessions:initiate",
				expect.objectContaining({
					opening: expect.objectContaining({ ref: "q1" }),
				}),
			]);
		}
	);

	it("isn't marked by a held answer that stays a draft", async () => {
		await open({});
		write("rest");
		await send();
		await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
		await land();
		expect(state().stage).toBe("mirror");
		expect(app.called).toEqual([]);
	});

	it("is never one account's shown to the next, even before their own arrive", async () => {
		app.waitingFor = { user_1: [QUESTION] };
		await open({ [ACTIVE]: null });
		expect(state().prompt).toBe(QUESTION.text);
		app.userId = "user_2";
		await answer({});
		expect(state()).toMatchObject({
			canAskElse: false,
			prompt: "What’s sitting with you right now?",
		});
		app.waitingFor.user_2 = [{ questionId: "q2", text: "How was today?" }];
		await open({ [ACTIVE]: null });
		expect(state().prompt).toBe("How was today?");
	});

	it("holds still when their questions change while they look, as when memory is turned off", async () => {
		await open({ [ACTIVE]: null });
		app.waiting = [{ questionId: "q2", text: "How was today?" }];
		await answer({});
		expect(state().prompt).toBe(QUESTION.text);
		await open({ [ACTIVE]: null }, app.waiting);
		expect(state().prompt).toBe("How was today?");
	});

	it("isn't used up by a session being picked up again", async () => {
		await open({ [ACTIVE]: MIRROR });
		await answer({ [BY_ID]: MIRROR });
		await land();
		expect(state().stage).toBe("mirror");
		expect(app.called).toEqual([]);
	});

	it.each(["initiated", "path_selected", "path_in_progress"])(
		"holds still over a session that leaves them writing (%s)",
		async (at) => {
			await open({}, null);
			const { prompt } = state();
			app.waiting = [QUESTION];
			await answer({ [ACTIVE]: { _id: "open", state: at } });
			expect(state().prompt).toBe(prompt);
			await answer({ [BY_ID]: { _id: "open", state: at } });
			expect(state()).toMatchObject({ prompt, stage: "write" });
			expect(app.called).toEqual([]);
			await open({
				[ACTIVE]: { _id: "open", state: at },
				[BY_ID]: { _id: "open", state: at },
			});
			expect(state().prompt).toBe(QUESTION.text);
			expect(app.called).toEqual([SHOWN]);
		}
	);

	it("goes with their words, and only its source with the mirror", async () => {
		await open({ [ACTIVE]: null });
		write("rest");
		await send();
		const opening = {
			kind: "question",
			ref: "q1",
			source: "picked",
			text: QUESTION.text,
		};
		expect(app.called).toContainEqual([
			"sessions:initiate",
			expect.objectContaining({ opening }),
		]);
		await answer({ [BY_ID]: { ...MIRROR, opening, safeguardLevel: "none" } });
		expect(
			posthog.capture.mock.calls.filter(([name]) => name === "opening_answered")
		).toEqual([["opening_answered", { source: "picked" }]]);
	});
});

describe("ask me something else", () => {
	const [Q1, Q2, Q3, Q4] = ["one?", "two?", "three?", "four?"].map(
		(text, i) => ({ questionId: `q${i + 1}`, text })
	);
	const MARK = "openingQuestions/pick:markShown";
	const marked = () =>
		app.called
			.filter(([name]) => name === MARK)
			.map(([, args]) => (args as { questionId: string }).questionId);
	const swap = () => act(() => hook.result().actions.askSomethingElse());
	/** The phone's list never loses one here, as when Xolace doesn't know it was seen. */
	const open = async (server: Record<string, unknown> = { [ACTIVE]: null }) => {
		hook.unmount();
		app.called = [];
		app.server = server;
		hook = renderHook(() => useReflectData(), undefined);
		await settle();
	};
	const sentUnder = () =>
		app.called.find(([name]) => name === "sessions:initiate")?.[1];
	const chosen = (more: object = {}) => ({
		eventId: "e1",
		expiresAt: Date.now() + 86_400_000,
		pickedAt: 5,
		text: "Who do you call?",
		userId: "user_1",
		...more,
	});

	const DEFAULT = "What’s sitting with you right now?";

	it("keeps a chosen question for whoever chose it, through someone else's turn", async () => {
		app.store.pendingEventPrompt = chosen();
		app.userId = "user_2";
		await open();
		expect(state().prompt).toBe(DEFAULT);
		write("long day");
		await send();
		expect(sentUnder()).toMatchObject({ opening: { source: "default" } });
		app.userId = "user_1";
		noteSignedIn("user_1");
		await open();
		expect(state().prompt).toBe("Who do you call?");
	});

	it("asks nobody a question an older app saved with no name on it", async () => {
		app.store.pendingEventPrompt = chosen({ userId: undefined });
		await open();
		expect(state().prompt).toBe(DEFAULT);
	});

	const KEPT = "keptQuestions/keep:get";
	const keptOne = () =>
		chosen({ eventId: undefined, keptId: "k1", text: "What changed?" });

	it("sends a kept question as one, and is done with it", async () => {
		app.store.pendingEventPrompt = keptOne();
		await open({ [ACTIVE]: null, [KEPT]: { keptId: "k1" } });
		expect(state().prompt).toBe("What changed?");
		write("a lot");
		await send();
		expect(sentUnder()).toMatchObject({
			opening: { ref: "k1", source: "kept", text: "What changed?" },
		});
		expect(app.store.pendingEventPrompt).toBeNull();
	});

	it.each([
		["let go, or switched off", null],
		["replaced", { keptId: "k2" }],
	])("doesn't ask a kept question since %s", async (_, answered) => {
		app.store.pendingEventPrompt = keptOne();
		await open({ [ACTIVE]: null, [KEPT]: answered });
		expect(state().prompt).toBe(DEFAULT);
	});

	it("replaces a kept question it learns late is gone, but never over their words", async () => {
		app.store.pendingEventPrompt = keptOne();
		await open();
		expect(state().prompt).toBe("What changed?");
		await answer({ [KEPT]: null });
		expect(state().prompt).toBe(DEFAULT);

		await open();
		expect(state().prompt).toBe("What changed?");
		write("a lot");
		await answer({ [KEPT]: null });
		expect(state().prompt).toBe("What changed?");
		write("");
		expect(state().prompt).toBe(DEFAULT);
	});

	it.each(["Reflect still open", "the draft reopened"])(
		"never puts a kept question back over words written while it was held back, with %s",
		async (how) => {
			app.store.pendingEventPrompt = keptOne();
			await open({ [ACTIVE]: null, [KEPT]: null });
			write("a lot");
			if (how === "the draft reopened") {
				await open({ [ACTIVE]: null, [KEPT]: { keptId: "k1" } });
			} else {
				await answer({ [KEPT]: { keptId: "k1" } });
			}
			expect(state()).toMatchObject({ prompt: DEFAULT, text: "a lot" });
			await send();
			expect(sentUnder()).toMatchObject({ opening: { text: DEFAULT } });
		}
	);

	it("leaves a draft's question alone when a pick made since is held back", async () => {
		app.store.pendingEventPrompt = chosen();
		await open();
		write("a lot");
		app.store.pendingEventPrompt = { ...keptOne(), pickedAt: 6 };
		await open({ [ACTIVE]: null, [KEPT]: null });
		const theirs = { prompt: "Who do you call?", text: "a lot" };
		expect(state()).toMatchObject(theirs);
		await answer({ [KEPT]: { keptId: "k1" } });
		expect(state()).toMatchObject(theirs);
	});

	it("asks what a reminder brought, but never over their words", async () => {
		const server = { [ACTIVE]: null, [KEPT]: { keptId: "k1" } };
		const reminded = { ...keptOne(), pickedAt: 6, yieldsToWords: true };
		await open(server);
		app.store.pendingEventPrompt = reminded;
		await answer({});
		expect(state().prompt).toBe("What changed?");

		app.store.pendingEventPrompt = null;
		await open(server);
		write("a lot");
		app.store.pendingEventPrompt = reminded;
		await answer({});
		expect(state()).toMatchObject({ prompt: DEFAULT, text: "a lot" });
		await open(server);
		expect(state()).toMatchObject({ prompt: DEFAULT, text: "a lot" });
		await send();
		expect(sentUnder()).toMatchObject({ opening: { text: DEFAULT } });
	});

	/** Leaves the app, and comes back to it four hours later. */
	const comeBackLater = async () => {
		await act(async () => vi.advanceTimersByTimeAsync(4 * 3_600_000));
		act(() => {
			for (const to of ["background", "active"]) {
				for (const listener of app.listeners) {
					listener(to);
				}
			}
		});
		await settle();
	};
	/** An open session takes the screen, and gives it back. */
	const reflectAgain = async () => {
		await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
		await land();
		expect(state().stage).toBe("mirror");
		await answer({ [ACTIVE]: null, [BY_ID]: undefined });
		expect(state().stage).toBe("write");
	};

	it("asks each question once with no connection, marks only those, then isn't offered", async () => {
		app.waiting = [Q1, Q2, Q3];
		app.landing = [];
		await open();
		expect(state()).toMatchObject({ canAskElse: true, prompt: "one?" });
		swap();
		expect(state()).toMatchObject({ canAskElse: true, prompt: "two?" });
		expect(marked()).toEqual(["q1", "q2"]);
		swap();
		expect(state()).toMatchObject({ canAskElse: false, prompt: "three?" });
		swap();
		expect(state().prompt).toBe("three?");
		expect(marked()).toEqual(["q1", "q2", "q3"]);
	});

	it("never asks the same words twice, though staff wrote them in two questions", async () => {
		app.waiting = [
			Q1,
			{ questionId: "again", text: Q1.text },
			Q2,
			{ questionId: "again2", text: Q1.text },
		];
		await open();
		swap();
		expect(state()).toMatchObject({ canAskElse: false, prompt: "two?" });
	});

	it("marks what was swapped away at once, and the last when it's known that no session is open", async () => {
		app.waiting = [Q1, Q2, Q3, Q4];
		await open({});
		swap();
		swap();
		expect(marked()).toEqual(["q1", "q2"]);
		await answer({ [ACTIVE]: null });
		expect(marked()).toEqual(["q1", "q2", "q3"]);
	});

	it("never brings one back in a later reflection of the same sitting", async () => {
		app.waiting = [Q1, Q2, Q3];
		await open({});
		swap();
		await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
		await land();
		expect(state().stage).toBe("mirror");
		await answer({ [ACTIVE]: null, [BY_ID]: undefined });
		expect(state()).toMatchObject({ prompt: "two?", stage: "write" });
	});

	it("marks each once, however often they come back to the write screen", async () => {
		app.waiting = [Q1, Q2, Q3];
		await open();
		swap();
		expect(marked()).toEqual(["q1", "q2"]);
		await reflectAgain();
		await reflectAgain();
		expect(marked()).toEqual(["q1", "q2", "q3"]);
	});

	describe.each([
		["a monthly one", "day", () => chosen(), "Who do you call?"],
		["late night's", "night", () => null, "What’s carrying over?"],
	])("over %s", (_, mode, pending, first) => {
		it.each([
			["as they come back to the app", comeBackLater],
			["in their next reflection", reflectAgain],
		])("never brings it back %s", async (_when, later) => {
			app.mode = mode;
			app.waiting = [Q1, Q2, Q3];
			app.store.pendingEventPrompt = pending();
			await open();
			expect(state().prompt).toBe(first);
			swap();
			await later();
			expect(state().prompt).not.toBe(first);
		});
	});

	it("never asks one they answered again, though the phone's list still has it", async () => {
		app.waiting = [Q1, Q2, Q3];
		await open();
		swap();
		expect(state().prompt).toBe("two?");
		app.waiting = undefined;
		await reflectAgain();
		expect(state()).toMatchObject({ canAskElse: false, prompt: "three?" });
	});

	describe.each([
		["the month's question", {}],
		["a library read's", { eventId: undefined, fromEntryId: "l1" }],
	])("over %s", (_, which) => {
		const swapAway = async () => {
			app.waiting = [Q1, Q2];
			app.store.pendingEventPrompt = chosen(which);
			await open();
			expect(state().prompt).toBe("Who do you call?");
			swap();
		};

		it("doesn't ask it when Reflect reopens with nothing written", async () => {
			await swapAway();
			await open();
			expect(state().prompt).toBe("one?");
		});

		it("asks it again once they choose it again, in the same sitting or a later one", async () => {
			await swapAway();
			app.store.pendingEventPrompt = chosen({ ...which, pickedAt: 6 });
			await answer({});
			expect(state().prompt).toBe("Who do you call?");
			await open();
			expect(state().prompt).toBe("Who do you call?");
		});

		it("brings their words back under the question it asked instead", async () => {
			await swapAway();
			write("rest");
			app.waiting = [Q3];
			await open();
			expect(state()).toMatchObject({ prompt: "one?", text: "rest" });
		});
	});

	it("still asks next month's question after they swap away this month's", async () => {
		app.waiting = [Q1, Q2];
		app.store.pendingEventPrompt = chosen();
		await open();
		swap();
		const next = { eventId: "e2", pickedAt: undefined, text: "What’s new?" };
		app.store.pendingEventPrompt = chosen(next);
		await open();
		expect(state().prompt).toBe("What’s new?");
	});

	it("keeps the last one up, not the built-in one again, when there is nothing else", async () => {
		await open();
		app.waiting = [Q1];
		await answer({});
		swap();
		expect(state().prompt).toBe("one?");
		app.waiting = [];
		await comeBackLater();
		expect(state()).toMatchObject({ canAskElse: false, prompt: "one?" });
	});

	it("leaves their words and picks alone, and the draft keeps the new question", async () => {
		app.waiting = [Q1, Q2];
		await open();
		act(() => hook.result().actions.togglePick("hollow"));
		write("my dad, mostly");
		swap();
		const kept = {
			picks: ["hollow"],
			prompt: "two?",
			text: "my dad, mostly",
		};
		expect(state()).toMatchObject(kept);
		app.waiting = undefined;
		await open();
		expect(state()).toMatchObject({ ...kept, canAskElse: false });
		await send();
		expect(sentUnder()).toMatchObject({
			opening: { kind: "question", ref: "q2", source: "picked", text: "two?" },
		});
	});

	it("sends a held answer under the question on screen as they pressed send", async () => {
		app.waiting = [Q1, Q2, Q3];
		await open({});
		swap();
		write("rest");
		await send();
		app.waiting = [Q3];
		await answer({ [ACTIVE]: null });
		expect(sentUnder()).toMatchObject({ opening: { ref: "q2" } });
		expect(marked()).toEqual(["q1", "q2"]);
	});

	it("isn't offered over a line of their own, with words under it or not", async () => {
		app.waiting = [Q1, Q2];
		app.store.replySeed = { source: "past_moment", text: "I miss my sister" };
		await open();
		expect(state().canAskElse).toBe(false);
		write("still do");
		app.store.replySeed = null;
		hook.rerender(undefined);
		expect(state()).toMatchObject({
			canAskElse: false,
			prompt: "You wrote: “I miss my sister”",
		});
		swap();
		expect(state().prompt).toBe("You wrote: “I miss my sister”");
	});

	it.each([
		["a monthly question", () => chosen()],
		["a library read's", () => chosen({ fromEntryId: "l1" })],
	])("takes the place of %s, which doesn't come back", async (_, pending) => {
		app.waiting = [Q1, Q2];
		app.store.pendingEventPrompt = pending();
		await open();
		expect(state().prompt).toBe("Who do you call?");
		swap();
		hook.rerender(undefined);
		expect(state().prompt).toBe("one?");
		write("rest");
		write("");
		write("rest");
		expect(state().prompt).toBe("one?");
		await send();
		expect(sentUnder()).toMatchObject({
			fromEntryId: undefined,
			opening: { ref: "q1", source: "picked" },
		});
	});

	it("takes the place of late night's, and of the built-in one when they arrive late", async () => {
		app.mode = "night";
		app.waiting = [Q1];
		await open();
		swap();
		expect(state().prompt).toBe("one?");
		app.mode = "day";
		app.waiting = undefined;
		await open();
		expect(state().canAskElse).toBe(false);
		app.waiting = [Q1];
		await answer({});
		expect(state()).toMatchObject({
			canAskElse: true,
			prompt: "What’s sitting with you right now?",
		});
		swap();
		expect(state().prompt).toBe("one?");
	});

	it("stays when the next hour's questions can't load, but not another part of the day's", async () => {
		app.waiting = [Q1, Q2];
		await open();
		app.waiting = undefined;
		await act(async () => vi.advanceTimersByTimeAsync(3_600_000));
		expect(state().canAskElse).toBe(true);
		await act(async () => vi.advanceTimersByTimeAsync(3 * 3_600_000));
		expect(state().canAskElse).toBe(false);
	});

	it("never offers one account's questions to another", async () => {
		app.waiting = [Q1, Q2];
		await open();
		app.userId = "user_2";
		await answer({});
		app.waiting = undefined;
		await answer({});
		expect(state().canAskElse).toBe(false);
	});

	it("doesn't mark for one account what another swapped away", async () => {
		app.waiting = [Q1, Q2];
		await open();
		swap();
		expect(marked()).toEqual(["q1", "q2"]);
		app.called = [];
		app.waiting = [Q3, Q4];
		app.userId = "user_2";
		await answer({});
		expect(state().prompt).toBe("three?");
		expect(marked()).toEqual(["q3"]);
	});

	it("marks a question for each account that sees it on this phone", async () => {
		app.waiting = [Q1, Q2];
		await open();
		expect(marked()).toEqual(["q1"]);
		app.userId = "user_2";
		await answer({});
		expect(state().prompt).toBe("one?");
		expect(marked()).toEqual(["q1", "q1"]);
	});
});

describe("a session found open after they began writing", () => {
	it("takes the screen without their words in it, and gives them back after", async () => {
		write("long day");
		await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
		await land();
		expect(state().stage).toBe("mirror");
		expect(
			state()
				.yourWords.map(([t]) => t)
				.join("")
		).toBe("long week");
		expect(app.toast).toHaveBeenCalledWith("Draft kept on the card");
		expect(await zustandJSONStorage.getItem(DRAFT)).toContain("long day");
		await answer({
			[ACTIVE]: null,
			[BY_ID]: { ...MIRROR, state: "completed" },
		});
		expect(state()).toMatchObject({ stage: "write", text: "long day" });
	});

	it("is not joined by a second one when they had already pressed send", async () => {
		write("long day");
		await send();
		await answer({ [ACTIVE]: MIRROR });
		expect(started()).toBe(0);
		await answer({ [BY_ID]: MIRROR });
		await land();
		expect(state().stage).toBe("mirror");
		expect(started()).toBe(0);
		await answer({
			[ACTIVE]: null,
			[BY_ID]: { ...MIRROR, state: "completed" },
		});
		expect(state()).toMatchObject({ stage: "write", text: "long day" });
		expect(started()).toBe(0);
	});

	it("keeps them apart too while that one is read, even with no words to show for it", async () => {
		const reading = {
			...MIRROR,
			mirrorText: undefined,
			rawInput: undefined,
			state: "processing",
		};
		write("long day");
		await send();
		await answer({ [ACTIVE]: reading, [BY_ID]: reading });
		expect(state().stage).toBe("wait");
		expect(
			state()
				.yourWords.map(([t]) => t)
				.join("")
		).toBe("");
		expect(started()).toBe(0);
	});

	it("waits for a take to end", async () => {
		app.take = true;
		await answer({ [ACTIVE]: MIRROR, [BY_ID]: MIRROR });
		expect(state().stage).toBe("write");
		app.take = false;
		await answer({});
		expect(state().stage).not.toBe("write");
	});
});
