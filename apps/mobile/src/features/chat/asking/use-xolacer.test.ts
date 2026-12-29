/** Asking a Xolacer, from their page and from what comes before a first ask. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { HOUR_MS } from "@/lib/convex/use-query-now";
import { ASH, NOW } from "../dev/fixtures";
import { launch, ME, phone, SOMEONE_ELSE, server, settle } from "../dev/phone";
import type { Page } from "./ask-model";

type App = Awaited<ReturnType<typeof launch>>;
type XolacerPage = Awaited<ReturnType<App["openXolacer"]>>;
type Primer = Awaited<ReturnType<App["openPrimer"]>>;

const openAsh = async (stepId?: string) =>
	(await launch(ME)).openXolacer("ash", stepId);
const openPrimer = async () => (await launch(ME)).openPrimer("ash");
const tapAsk = async (page: XolacerPage) => {
	await act(async () => page.result().actions.ask());
	await settle();
	page.rerender(null);
	await settle();
};
const tapSend = async (primer: Primer) => {
	await act(async () => primer.result().actions.send());
	await settle();
	primer.rerender(null);
	await settle();
};
const footerOf = (page: XolacerPage) => {
	const { state } = page.result();
	return state.phase === "ready" ? state.footer : state.phase;
};
const toasts = async () => {
	const { toast } = await import("@/components/shared/toast");
	return vi.mocked(toast).mock.calls.map(([title]) => title);
};
const primerEvents = () =>
	phone.capture.mock.calls.filter(([event]) =>
		String(event).startsWith("xolacer_primer")
	);
type Answer = PromiseWithResolvers<string>;
const tooYoung = () => new ConvexError({ code: "age_required" });
const now = (page: Partial<Page>) => {
	server.xolacers = { ash: { ...ASH, ...page } as Page };
};

describe("asking from a Xolacer's page", () => {
	it("sends one request for two taps, as whoever opened the page, and closes the sheet", async () => {
		const page = await openAsh();
		const { actions } = page.result();
		await act(async () => {
			actions.ask();
			actions.ask();
			await settle();
		});
		expect(phone.ask.mock.calls).toEqual([
			[{ clerkUserId: ME, xolacerProfileId: "ash" }],
		]);
		expect(phone.went).toEqual(["closed the sheet"]);
		expect(await toasts()).toEqual(["Request sent"]);
	});

	it("ticks off the kindling twig that led to it", async () => {
		await tapAsk(await openAsh("step"));
		expect(phone.acted).toContainEqual({
			args: { stepId: "step" },
			name: "completeStep",
		});
	});

	it("leaves what has opened over the page where it is", async () => {
		const page = await openAsh();
		phone.covered = true;
		await tapAsk(page);
		expect(phone.ask).toHaveBeenCalledOnce();
		expect(phone.went).toEqual([]);
	});

	it("asks nothing of the server while Xolace can't be reached, and nothing later", async () => {
		const app = await launch(ME);
		const page = await app.openXolacer("ash");
		server.online = false;
		page.rerender(null);
		await tapAsk(page);
		await app.comesBack(page);
		expect(phone.ask).not.toHaveBeenCalled();
		expect(phone.went).toEqual([]);
	});

	it("says it was sent where only the answer was lost", async () => {
		const page = await openAsh();
		server.losesAnswers = true;
		await tapAsk(page);
		expect(await toasts()).toEqual(["Request sent"]);
		expect(phone.went).toEqual(["closed the sheet"]);
	});

	it("shows why not when that changed since they last looked", async () => {
		const page = await openAsh();
		server.refuseAsk = () => {
			now({ ask: { state: "not_taking" } } as Partial<Page>);
			throw new ConvexError({ code: "xolacer_unavailable" });
		};
		await tapAsk(page);
		expect(await toasts()).toEqual(["Couldn't send your request"]);
		expect(phone.went).toEqual([]);
		expect(footerOf(page)).toMatchObject({ kind: "refused" });
	});

	it("asks for a birth date, and goes on by itself after it", async () => {
		const page = await openAsh();
		server.refuseAsk = () => {
			throw new ConvexError({ code: "age_required" });
		};
		await tapAsk(page);
		expect(await toasts()).toEqual([]);
		const { useAgeAsk } = await import("@/lib/age-ask");
		const { ask } = useAgeAsk.getState();
		expect(ask?.surface).toBe("xolacer_chat");

		server.refuseAsk = undefined;
		// The birth date sheet says to go on while it is still leaving, which can take longer than
		// the server's answer.
		phone.covered = true;
		await act(async () => ask?.retry());
		await settle();
		phone.covered = false;
		act(() => {
			for (const then of phone.refocus) {
				then();
			}
		});
		await settle();
		expect(phone.ask).toHaveBeenCalledTimes(2);
		expect(phone.went).toEqual(["closed the sheet"]);
	});
});

describe("someone who signs out before the answer to their ask", () => {
	it.each([
		["goes through", (answer: Answer) => answer.resolve("row")],
		["is refused", (answer: Answer) => answer.reject(tooYoung())],
	])("hears nothing of it, and is taken nowhere: it %s", async (_, comes) => {
		const app = await launch(ME);
		const page = await app.openXolacer("ash");
		const answer = Promise.withResolvers<string>();
		phone.ask.mockReturnValueOnce(answer.promise);
		await tapAsk(page);
		await app.signedInAs(null);
		await act(async () => comes(answer));
		await settle();
		expect(await toasts()).toEqual([]);
		expect(phone.went).toEqual([]);
		const { useAgeAsk } = await import("@/lib/age-ask");
		expect(useAgeAsk.getState().ask).toBeNull();
	});
});

describe("a Xolacer's page", () => {
	it.each(["13_17", "under_13"])(
		"tells someone under 18 before the tap (%s)",
		async (age) => {
			server.age = age;
			expect(footerOf(await openAsh())).toMatchObject({
				body: "Chats with Xolacers are for adults, 18 and over.",
				kind: "refused",
			});
		}
	);

	it.each(["adult", "unknown"])("lets them ask otherwise (%s)", async (age) => {
		server.age = age;
		expect(footerOf(await openAsh())).toMatchObject({ kind: "ask" });
	});

	it("tells a screen reader when the answer changes, but never over Help", async () => {
		const page = await openAsh();
		const answers = async (ask: Page["ask"]) => {
			now({ ask });
			page.rerender(null);
			await settle();
		};
		expect(phone.announce).not.toHaveBeenCalled();
		await answers({ state: "not_taking" });
		expect(phone.announce).toHaveBeenCalledTimes(1);
		expect(phone.announce.mock.calls[0]?.[0]).toContain("Not taking new chats");
		phone.covered = true;
		await answers({ state: "accepted" });
		expect(phone.announce).toHaveBeenCalledTimes(1);
		phone.covered = false;
		page.rerender(null);
		await settle();
		expect(phone.announce).toHaveBeenCalledTimes(2);
		expect(phone.announce.mock.calls[1]?.[0]).toBe("Open chat");
	});

	it("keeps to itself a no that may be over, while Xolace can't be reached", async () => {
		now({ ask: { state: "not_taking" } } as Partial<Page>);
		const app = await launch(ME);
		const page = await app.openXolacer("ash");
		expect(footerOf(page)).toMatchObject({ kind: "refused" });
		server.online = false;
		page.rerender(null);
		await settle();
		expect(footerOf(page)).toEqual({ kind: "ask", label: "Ask to talk" });
		await app.comesBack(page);
		expect(footerOf(page)).toMatchObject({ kind: "refused" });
	});

	it("says how long is left by the server's clock, not the phone's", async () => {
		phone.minute = NOW.getTime();
		server.clockAhead = -3 * HOUR_MS;
		const requestExpiresAt = NOW.getTime() + 44 * HOUR_MS;
		now({ ask: { requestExpiresAt, state: "requested" } });
		expect(footerOf(await openAsh())).toMatchObject({
			text: "Request sent · 47h left",
		});
	});

	it("goes to the others with the twig that led here", async () => {
		(await openAsh("step")).result().actions.take("others");
		expect(phone.went).toEqual([
			{ params: { stepId: "step" }, pathname: "/xolacers" },
		]);
	});
});

describe("a first ask", () => {
	it("goes by way of the primer, and later ones don't", async () => {
		phone.flags = {};
		const page = await openAsh();
		await tapAsk(page);
		expect(phone.went).toEqual(["/xolacers/primer"]);
		expect(phone.ask).not.toHaveBeenCalled();

		await tapSend(await openPrimer());
		expect(phone.flags).toEqual({ [ME]: ["askPrimerSeen"] });
		await tapAsk(await openAsh());
		expect(phone.went).toEqual([
			"/xolacers/primer",
			"closed the sheet",
			"closed the sheet",
		]);
	});

	it("shows the primer to each account on a phone", async () => {
		phone.flags = {};
		const app = await launch(ME);
		await tapSend(await app.openPrimer("ash"));
		phone.went = [];
		await app.signedInAs(SOMEONE_ELSE);
		await tapAsk(await app.openXolacer("ash"));
		expect(phone.went).toEqual(["/xolacers/primer"]);
	});

	it("opens one primer for two taps", async () => {
		phone.flags = {};
		const page = await openAsh();
		await tapAsk(page);
		phone.covered = true;
		await tapAsk(page);
		expect(phone.went).toEqual(["/xolacers/primer"]);
	});

	it("sends nothing when they leave halfway, and shows the primer again", async () => {
		phone.flags = {};
		const primer = await openPrimer();
		primer.unmount();
		expect(phone.ask).not.toHaveBeenCalled();
		expect(phone.flags).toEqual({});
		expect(primerEvents()).toEqual([
			["xolacer_primer_shown", {}],
			["xolacer_primer_resolved", { outcome: "dismissed" }],
		]);
	});

	it("tells PostHog of one that was sent", async () => {
		const primer = await openPrimer();
		await tapSend(primer);
		primer.unmount();
		expect(primerEvents().at(-1)).toEqual([
			"xolacer_primer_resolved",
			{ outcome: "sent" },
		]);
	});

	it("goes back to the page, which says why, once they can't be asked", async () => {
		phone.flags = {};
		const primer = await openPrimer();
		server.refuseAsk = () => {
			now({ ask: { max: 2, state: "pending_limit" } } as Partial<Page>);
			throw new ConvexError({ code: "pending_limit" });
		};
		await tapSend(primer);
		expect(phone.went).toEqual(["back"]);
		expect(phone.flags).toEqual({});
	});
});

describe("the way out of the sheet", () => {
	it("is Connect where a link opened the page", async () => {
		phone.startedHere = true;
		const page = await openAsh();
		page.result().actions.close();
		expect(phone.went).toEqual(["/connect"]);
	});

	it("leads to what they wait for, or to someone else for the same twig", async () => {
		now({ ask: { max: 2, state: "pending_limit" } } as Partial<Page>);
		const page = (await launch(ME)).openXolacer("ash", "twig");
		const { state, actions } = (await page).result();
		expect(state).toMatchObject({ footer: { way: "requests" } });
		actions.take("requests");
		actions.take("others");
		expect(phone.went).toEqual([
			{
				params: { requests: expect.any(String) },
				pathname: "/connect",
			},
			{ params: { stepId: "twig" }, pathname: "/xolacers" },
		]);
	});

	it("never leads to Connect from over what they are writing", async () => {
		const open = async (ask: object) => {
			now({ ask } as Partial<Page>);
			const page = await (await launch(ME)).openXolacer("ash", undefined, "1");
			return page.result();
		};
		for (const state of ["pending_limit", "seeker_limit"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one phone at a time.
			const { state: shown } = await open({ max: 2, state });
			expect(shown).toMatchObject({
				footer: { kind: "refused", way: undefined },
			});
		}
		const { actions, state } = await open({ state: "not_taking" });
		expect(state).toMatchObject({ footer: { way: "others" } });
		actions.take("others");
		expect(phone.went).toEqual([
			{ params: { writing: "1" }, pathname: "/xolacers" },
		]);
	});

	it("puts a chat they have in the sheet's place", async () => {
		now({
			ask: { state: "accepted" },
			conversationId: "river",
		} as Partial<Page>);
		const page = await openAsh();
		page.result().actions.openChat();
		expect(phone.went).toEqual([
			{
				params: { conversationId: "river" },
				pathname: "/chat/[conversationId]",
			},
		]);
	});
});

describe("blocking a Xolacer from their page", () => {
	const blocks = () =>
		phone.acted.filter(({ name }) => name === "blockXolacer");
	const tapBlock = (page: XolacerPage) =>
		act(() => page.result().actions.block());
	const confirm = async (page: XolacerPage) => {
		const [, , buttons] = phone.alert.mock.calls.at(-1) ?? [];
		act(() => {
			buttons.at(-1).onPress();
		});
		await settle();
		page.rerender(null);
	};

	it("asks first, then goes back to the others with what brought them", async () => {
		const page = await openAsh("step");
		await tapBlock(page);
		expect(phone.alert).toHaveBeenCalledWith(
			"Block Ash?",
			"You won't see Ash here again, and you two can't start a chat. Ash isn't told you blocked them.",
			expect.anything()
		);
		expect(blocks()).toEqual([]);
		await confirm(page);
		expect(blocks()).toEqual([
			{
				args: { clerkUserId: ME, xolacerProfileId: "ash" },
				name: "blockXolacer",
			},
		]);
		expect(await toasts()).toEqual(["You blocked Ash"]);
		expect(phone.went).toEqual([
			{ params: { stepId: "step" }, pathname: "/xolacers" },
		]);
	});

	it("says what it does to the chat they have", async () => {
		now({
			ask: { state: "accepted" },
			conversation: { status: "open" },
			conversationId: "ash",
		} as Partial<Page>);
		await tapBlock(await openAsh());
		expect(phone.alert.mock.calls[0]?.[1]).toBe(
			"The chat ends for good, and you can't start another. You can still read it, but Ash can't. Ash isn't told you blocked them."
		);
	});

	it("keeps the page as it was until it has closed", async () => {
		const page = await openAsh();
		await tapBlock(page);
		await confirm(page);
		server.xolacers = {};
		page.rerender(null);
		expect(page.result().state).toMatchObject({
			blocking: true,
			phase: "ready",
		});
	});

	it.each([true, false])(
		"doesn't ask the Xolacer they are blocking (primer seen: %s)",
		async (seen) => {
			server.refuseBlock = () => new Promise(() => undefined);
			phone.flags = seen ? { [ME]: ["askPrimerSeen"] } : {};
			const page = await openAsh();
			await tapBlock(page);
			await confirm(page);
			await tapAsk(page);
			expect(phone.ask).not.toHaveBeenCalled();
			expect(phone.went).toEqual([]);
		}
	);

	it("waits to leave until they are back from what opened over the page", async () => {
		const page = await openAsh();
		await tapBlock(page);
		phone.covered = true;
		await confirm(page);
		expect(phone.went).toEqual([]);
		phone.covered = false;
		act(() => {
			for (const then of phone.refocus) {
				then();
			}
		});
		expect(phone.went).toHaveLength(1);
	});

	it.each([true, false])(
		"tells the next account on the phone nothing (they were blocked: %s)",
		async (through) => {
			const { promise, reject, resolve } = Promise.withResolvers<void>();
			server.refuseBlock = () => promise;
			const app = await launch(ME);
			const page = await app.openXolacer("ash");
			await tapBlock(page);
			await confirm(page);
			await app.signedInAs(SOMEONE_ELSE);
			if (through) {
				resolve();
			} else {
				reject(new Error("Connection lost"));
			}
			await settle();
			expect(await toasts()).toEqual([]);
			expect(phone.went).toEqual([]);
		}
	);

	it.each([true, false])(
		"gives way to a ban that comes first, and is as it was once that is lifted (they were blocked: %s)",
		async (through) => {
			const { promise, reject, resolve } = Promise.withResolvers<void>();
			server.refuseBlock = () => promise;
			const app = await launch(ME);
			const page = await app.openXolacer("ash");
			await tapBlock(page);
			await confirm(page);
			server.banned = true;
			await app.update();
			page.rerender(null);
			expect(page.result().state).toEqual({ phase: "banned" });
			if (through) {
				resolve();
			} else {
				reject(new ConvexError({ code: "banned" }));
			}
			await settle();
			expect(await toasts()).toEqual([]);
			expect(phone.went).toEqual([]);
			server.banned = false;
			await app.update();
			page.rerender(null);
			expect(page.result().state).toMatchObject({
				blocking: false,
				phase: "ready",
			});
		}
	);

	it("doesn't ask without a connection, nor again once they are blocked", async () => {
		const page = await openAsh();
		server.online = false;
		page.rerender(null);
		await tapBlock(page);
		expect(phone.alert).not.toHaveBeenCalled();
		expect(await toasts()).toEqual(["Needs a connection"]);
		server.online = true;
		page.rerender(null);
		await tapBlock(page);
		await confirm(page);
		await tapBlock(page);
		expect(phone.alert).toHaveBeenCalledOnce();
	});

	it("isn't handed to Convex when the connection dropped as they were asked", async () => {
		const page = await openAsh();
		await tapBlock(page);
		server.online = false;
		page.rerender(null);
		await confirm(page);
		expect(blocks()).toEqual([]);
		expect(await toasts()).toEqual(["Needs a connection"]);
	});

	it("says so when it didn't happen, and stays", async () => {
		server.refuseBlock = () => {
			throw new Error("Connection lost");
		};
		const page = await openAsh();
		await tapBlock(page);
		await confirm(page);
		expect(await toasts()).toEqual(["Couldn't save that"]);
		expect(phone.went).toEqual([]);
		expect(page.result().state).toMatchObject({ blocking: false });
	});

	it("blames the connection only for what it did", async () => {
		const page = await openAsh();
		const said = async () => {
			await tapBlock(page);
			await confirm(page);
			return phone.toast.mock.lastCall?.[1].description;
		};
		server.refuseBlock = () => {
			throw new Error("Connection lost");
		};
		expect(await said()).toBe("Check your connection and try again.");
		server.refuseBlock = () => {
			throw new ConvexError({ code: "chat_not_found" });
		};
		expect(await said()).toBeUndefined();
	});

	it("opens the report sheet with what brought them, once", async () => {
		const page = await openAsh("step");
		await act(() => page.result().actions.report());
		phone.covered = true;
		await act(() => page.result().actions.report());
		expect(phone.went).toEqual(["/chat/report"]);
		expect(phone.params).toEqual({ stepId: "step", xolacerProfileId: "ash" });
	});
});
