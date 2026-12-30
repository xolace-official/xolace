import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ChatReportPage from "@/app/(console)/chat-reports/[reportId]/page";
import { ReportScreen } from "./report-screen";
import { ANSWERS_WITHIN_MS } from "./use-send";

// What can go wrong (#1316): one look at what was said is logged twice, or not at all; what was
// said is shown as it is now, or as a link; a decision is made twice, or fails and says it didn't;
// a button stays off once the line is lost; staff are offered to hide what isn't there.
// And (#1317): someone is banned by accident, or staff don't know what else a decision does; how one
// report went shows as if it were the next one's.

const NOW = Date.UTC(2026, 11, 20, 15);
const DAY = 86_400_000;

const server = vi.hoisted(() => ({
	addNote: vi.fn(),
	asked: [] as unknown[],
	connected: true,
	decide: vi.fn(),
	liftPause: vi.fn(),
	openReport: vi.fn(),
	report: undefined as unknown,
	setLock: vi.fn(),
	signedIn: true,
}));
const toast = vi.hoisted(() => ({
	error: vi.fn(),
	info: vi.fn(),
	success: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("convex/react", () => ({
	useConvex: () => ({
		connectionState: () => ({ isWebSocketConnected: server.connected }),
	}),
	useConvexAuth: () => ({ isAuthenticated: server.signedIn }),
	useMutation: (fn: never) =>
		server[
			getFunctionName(fn).split(":")[1] as
				| "addNote"
				| "decide"
				| "liftPause"
				| "openReport"
				| "setLock"
		],
	useQuery: (_: never, args: unknown) => {
		if (args === "skip") {
			return;
		}
		server.asked.push(args);
		return server.report;
	},
}));

const ACTS = {
	canBanAnew: false,
	leavesRoster: true,
	lock: {} as { lockedAt?: number } | null,
	person: "here",
	restrictsToo: false,
	tells: "reviewed" as string | null,
	warning: "can",
};
const REPORT = {
	_id: "r1",
	about: { isDeleted: false, name: "River", role: "xolacer" },
	acts: ACTS,
	createdAt: NOW - DAY / 2,
	dueAt: NOW + DAY / 2,
	history: [] as unknown[],
	message: "shown",
	notes: [] as unknown[],
	priority: "xolacer",
	profileId: "p1",
	reason: "money",
	reporter: { isDeleted: false, name: "Camper AB12", role: "seeker" },
	restrictions: [] as unknown[],
	sameMessage: [] as unknown[],
	source: "member",
	status: "open",
};
const CLOSED = {
	...REPORT,
	action: "hide",
	resolvedAt: NOW,
	resolvedBy: "user_ash",
	status: "actioned",
};
const MESSAGE = {
	by: { name: "River", role: "xolacer" },
	isReported: true,
	isSubject: true,
	revisions: [] as unknown[],
	sentAt: NOW - DAY,
	seq: 1,
	text: "Send me money at https://pay.example",
};
const copyOf = (...items: unknown[]) => ({ frozenAt: NOW - DAY / 2, items });
const evidence = (over: object = {}) => ({
	copies: [copyOf(MESSAGE)],
	hasOlder: false,
	...over,
});

beforeEach(() => {
	vi.useFakeTimers({ shouldAdvanceTime: true });
	vi.setSystemTime(NOW);
	vi.clearAllMocks();
	server.asked = [];
	server.connected = true;
	server.signedIn = true;
	server.report = REPORT;
	server.addNote.mockResolvedValue(null);
	server.decide.mockResolvedValue({ action: "hide", at: NOW, changed: true });
	server.liftPause.mockResolvedValue(null);
	server.openReport.mockResolvedValue(evidence());
	server.setLock.mockResolvedValue(null);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const page = () => <ReportScreen reportId="r1" />;
/** Opens the page. Returns what has the server say something else of the report. */
async function open(report: unknown = REPORT) {
	server.report = report;
	const { rerender, unmount } = render(page());
	await act(async () => undefined);
	return {
		now: (next: unknown) => {
			server.report = next;
			rerender(page());
		},
		unmount,
	};
}
const user = userEvent.setup({
	advanceTimers: (ms) => vi.advanceTimersByTime(ms),
});
const button = (name: string) =>
	screen.getByRole<HTMLButtonElement>("button", { name });
/** One that is off for now keeps the keyboard's place, so it isn't `disabled` to the browser. */
const isOff = (name: string) =>
	button(name).getAttribute("aria-disabled") === "true";
const press = (name: string) => user.click(button(name));
async function answer(name: string) {
	const dialog = await screen.findByRole("alertdialog");
	await user.click(within(dialog).getByRole("button", { name }));
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
}
async function confirm(name: string) {
	await press(name);
	await answer(name);
}
const section = (name: string) => within(screen.getByRole("region", { name }));
const says = (text: string) => screen.getByText(text, { exact: false });
/** Has `send` answer only once it is told to. */
function answersLater(send: typeof server.decide) {
	const reply = Promise.withResolvers<unknown>();
	send.mockReturnValue(reply.promise);
	return reply;
}
const waitItOut = () =>
	act(() => vi.advanceTimersByTimeAsync(ANSWERS_WITHIN_MS));

describe("opening a report", () => {
	it("asks for what was said once a visit, however often it draws", async () => {
		const { now, unmount } = await open();
		now({ ...REPORT, notes: [] });
		server.signedIn = false;
		now(REPORT);
		expect(says("Send me money")).toBeTruthy();
		server.signedIn = true;
		now(REPORT);
		await act(async () => undefined);
		expect(server.openReport).toHaveBeenCalledTimes(1);

		unmount();
		await open();
		const [first, second] = server.openReport.mock.calls.map(([args]) => args);
		expect(second.reportId).toBe("r1");
		expect(second.openId).not.toBe(first.openId);
	});

	it("is the same visit when React runs it twice, and when it is tried again", async () => {
		server.openReport.mockRejectedValue(new Error("lost"));
		render(<StrictMode>{page()}</StrictMode>);
		await screen.findByText("Couldn't open the copy");
		server.openReport.mockResolvedValue(evidence());
		await press("Try again");
		await screen.findByText("Send me money", { exact: false });
		const ids = server.openReport.mock.calls.map(([{ openId }]) => openId);
		expect(ids.length).toBeGreaterThan(1);
		expect(new Set(ids).size).toBe(1);
	});

	it("is another visit when one report leads to another", async () => {
		const at = (reportId: string) =>
			ChatReportPage({ params: Promise.resolve({ reportId }) });
		const { rerender } = render(await at("r1"));
		await act(async () => undefined);
		rerender(await at("r2"));
		await act(async () => undefined);
		const [first, second] = server.openReport.mock.calls.map(([args]) => args);
		expect(second.reportId).toBe("r2");
		expect(second.openId).not.toBe(first.openId);
	});

	it("opens nothing at an address that is no report's", async () => {
		await open(null);
		expect(screen.getByText("This report isn't here")).toBeTruthy();
		expect(server.openReport).not.toHaveBeenCalled();
	});
});

describe("a page left open", () => {
	it("asks again each minute, since what can be done changes with time", async () => {
		await open();
		expect(server.asked.at(-1)).toEqual({ now: NOW, reportId: "r1" });
		await act(() => vi.advanceTimersByTimeAsync(60_000));
		expect(server.asked.at(-1)).toEqual({ now: NOW + 60_000, reportId: "r1" });
		expect(server.openReport).toHaveBeenCalledTimes(1);
	});
});

describe("what was said", () => {
	it("is as it was then: which was reported, and what had happened to each", async () => {
		server.openReport.mockResolvedValue(
			evidence({
				copies: [
					copyOf(
						{
							...MESSAGE,
							editedAt: NOW - DAY / 2,
							hiddenAt: NOW,
							isCut: true,
							isMissingRevisions: true,
							revisions: [{ reason: "edited", removedAt: NOW, text: "Before" }],
						},
						{
							...MESSAGE,
							by: { name: "Camper AB12", role: "seeker" },
							deletedAt: NOW,
							isReported: false,
							seq: 2,
							text: "",
						}
					),
				],
			})
		);
		await open();
		const [first, second] = section("What was said")
			.getAllByRole("listitem")
			.filter((item) => item.parentElement?.tagName === "OL");
		for (const text of [
			"Reported",
			"Edited 20 Dec 2026, 03:00 UTC",
			"Removed by Xolace 20 Dec 2026, 15:00 UTC",
			"Cut short: it was too long to keep whole",
			"Earlier words",
			"Before",
			"Older versions weren't kept",
		]) {
			expect(first?.textContent).toContain(text);
		}
		expect(second?.textContent).toBe(
			"Camper AB12 · Seeker19 Dec 2026, 15:00 UTCIts words were no longer kept.Deleted 20 Dec 2026, 15:00 UTC"
		);
	});

	it("is plain text, written in its own direction, with nothing to press", async () => {
		await open();
		const words = says("https://pay.example");
		expect(words.getAttribute("dir")).toBe("auto");
		expect(section("What was said").queryByRole("link")).toBeNull();
		// A name written right to left doesn't turn what stands beside it.
		expect(
			screen
				.getAllByText("River", { selector: "bdi" })
				.map((name) => name.parentElement?.textContent)
		).toEqual(["River · Xolacer", "River · Xolacer"]);
	});

	it("tells several copies apart", async () => {
		server.openReport.mockResolvedValue(
			evidence({
				copies: [copyOf(MESSAGE), { ...copyOf(MESSAGE), frozenAt: NOW }],
				hasOlder: true,
			})
		);
		await open();
		expect(
			screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
		).toEqual([
			"Copy 1 of 2, from 20 Dec 2026, 03:00 UTC",
			"Copy 2 of 2, from 20 Dec 2026, 15:00 UTC",
		]);
		expect(says("Only the newest copies are here.")).toBeTruthy();
	});

	it("says why there is nothing: an empty chat, none kept, or deleted since", async () => {
		server.openReport.mockResolvedValue(evidence({ copies: [copyOf()] }));
		const empty = await open();
		expect(says("Nothing had been said yet.")).toBeTruthy();
		empty.unmount();

		server.openReport.mockResolvedValue(evidence({ copies: [] }));
		const none = await open(CLOSED);
		expect(says("No copy was kept with this report.")).toBeTruthy();
		none.now({ ...CLOSED, resolvedAt: NOW - 30 * DAY });
		expect(
			says("The copy was deleted 30 days after this was closed.")
		).toBeTruthy();
	});

	it("has the page someone was reported from, and what the reporter wrote", async () => {
		server.openReport.mockResolvedValue(
			evidence({
				copies: [
					{
						...copyOf(),
						page: { bio: "I listen", name: "River", specialties: ["Sleep"] },
					},
				],
				otherText: "They were rude",
			})
		);
		await open();
		expect(section("Their page").getByText("I listen")).toBeTruthy();
		expect(section("Their page").getByText("Sleep")).toBeTruthy();
		expect(section("What they wrote").getByText("They were rude")).toBeTruthy();
	});

	it("says that what the reporter wrote was deleted, only where they wrote something", async () => {
		const deleted = "Deleted 30 days after this report was closed.";
		server.openReport.mockResolvedValue(evidence({ copies: [] }));
		const old = { ...CLOSED, resolvedAt: NOW - 30 * DAY };
		const { now } = await open({ ...old, reason: "something_else" });
		expect(section("What they wrote").getByText(deleted)).toBeTruthy();
		now(old);
		expect(screen.queryByText("What they wrote")).toBeNull();
	});
});

describe("deciding", () => {
	it("hides the message once it is confirmed", async () => {
		await open();
		await press("Hide message");
		expect(await screen.findByText("Hide this message?")).toBeTruthy();
		expect(server.decide).not.toHaveBeenCalled();
		await answer("Cancel");
		expect(server.decide).not.toHaveBeenCalled();
		await confirm("Hide message");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "hide", reportId: "r1", restrictsToo: false }],
		]);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Report upheld")
		);
	});

	it("dismisses", async () => {
		server.decide.mockResolvedValue({
			action: "dismiss",
			at: NOW,
			changed: true,
		});
		await open();
		await confirm("Dismiss");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "dismiss", reportId: "r1" }],
		]);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Report dismissed")
		);
	});

	it("doesn't offer to hide what nobody can read, or a person", async () => {
		const { now } = await open({ ...REPORT, message: "deleted" });
		expect(button("Uphold")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Hide message" })).toBeNull();
		now({ ...REPORT, message: undefined });
		expect(screen.queryByRole("button", { name: "Hide message" })).toBeNull();
		await confirm("Uphold");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "uphold", reportId: "r1", restrictsToo: false }],
		]);
	});

	it("sends what it said would come with it, for the server to go by", async () => {
		await open({ ...REPORT, acts: { ...ACTS, restrictsToo: true } });
		await confirm("Hide message");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "hide", reportId: "r1", restrictsToo: true }],
		]);
	});

	it("tells whoever comes second how it was closed", async () => {
		server.decide.mockResolvedValue({
			action: "dismiss",
			at: NOW,
			changed: false,
		});
		await open();
		await confirm("Hide message");
		await waitFor(() =>
			expect(toast.info).toHaveBeenCalledWith("This was closed already", {
				description:
					"It was dismissed on 20 Dec 2026, 15:00 UTC. Nothing changed.",
			})
		);
		expect(toast.success).not.toHaveBeenCalled();
	});

	it("says who closed it and offers nothing more, but notes", async () => {
		await open(CLOSED);
		expect(screen.getByText("Outcome").parentElement?.textContent).toBe(
			"OutcomeUpheld by user_ash, 20 Dec 2026, 15:00 UTC"
		);
		expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
		expect(button("Add note")).toBeTruthy();
	});

	it("sends nothing without a connection, and can be tried again", async () => {
		await open();
		server.connected = false;
		await confirm("Dismiss");
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith("Couldn't close it", {
				description: "Check your connection and try again.",
			})
		);
		expect(server.decide).not.toHaveBeenCalled();
		expect(isOff("Dismiss")).toBe(false);

		// One that was refused is sent anew, not answered with the old refusal.
		server.connected = true;
		server.decide.mockRejectedValueOnce(new Error("refused"));
		await confirm("Dismiss");
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
		await confirm("Dismiss");
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(server.decide).toHaveBeenCalledTimes(2);
	});

	const NO_ANSWER = [
		"No answer yet",
		{
			description: "It may still go through. Keep this page open to see.",
		},
	];

	it("says that there is no answer yet, not that it failed, and how it went when one comes", async () => {
		const reply = answersLater(server.decide);
		await open();
		await confirm("Hide message");
		expect(isOff("Hide message")).toBe(true);
		await waitItOut();
		expect(toast.info.mock.calls).toEqual([NO_ANSWER]);
		expect(toast.error).not.toHaveBeenCalled();
		expect(isOff("Hide message")).toBe(false);

		reply.resolve({ action: "hide", at: NOW, changed: true });
		await waitFor(() =>
			expect(toast.success.mock.calls).toEqual([["Report upheld"]])
		);
	});

	it("says that it failed after all, when that is the late answer", async () => {
		const reply = answersLater(server.decide);
		await open();
		await confirm("Dismiss");
		await waitItOut();
		reply.reject(new Error("refused"));
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
	});

	it("sends nothing more, that or another, until the first is answered", async () => {
		const reply = answersLater(server.decide);
		await open();
		await confirm("Hide message");
		await waitItOut();
		for (const other of ["Dismiss", "Warn", "Restrict", "Ban from chat"]) {
			expect(isOff(other)).toBe(true);
		}
		await confirm("Hide message");
		expect(toast.info).toHaveBeenCalledTimes(1);
		reply.resolve({ action: "hide", at: NOW, changed: true });
		await waitFor(() =>
			expect(toast.success.mock.calls).toEqual([["Report upheld"]])
		);
		expect(isOff("Dismiss")).toBe(false);
		await waitItOut();
		expect(toast.info).toHaveBeenCalledTimes(1);
		expect(server.decide).toHaveBeenCalledTimes(1);
	});

	it("says of an answer that comes once they have left that it isn't of this page", async () => {
		const reply = answersLater(server.decide);
		const { unmount } = await open();
		await confirm("Dismiss");
		unmount();
		await waitItOut();
		expect(toast.info).not.toHaveBeenCalled();
		reply.reject(new Error("refused"));
		await waitFor(() =>
			expect(toast.error.mock.calls).toEqual([
				[
					"Couldn't close it",
					{
						description:
							"On the page you were on before. Check your connection and try again.",
					},
				],
			])
		);
	});

	it("says so of a pause too", async () => {
		const reply = answersLater(server.liftPause);
		await open({ ...REPORT, pausedAt: NOW });
		await confirm("Lift the pause");
		await waitItOut();
		expect(toast.info.mock.calls).toEqual([NO_ANSWER]);
		reply.resolve(null);
		await waitFor(() =>
			expect(toast.success.mock.calls).toEqual([["Pause lifted"]])
		);
	});

	it("keeps the keyboard's place: on the button, then on the outcome", async () => {
		answersLater(server.decide);
		const { now } = await open();
		button("Dismiss").focus();
		await user.keyboard("{Enter}");
		await screen.findByRole("alertdialog");
		await user.keyboard("{Tab}{Enter}");
		await waitFor(() => expect(document.activeElement).toBe(button("Dismiss")));
		expect(isOff("Dismiss")).toBe(true);
		now(CLOSED);
		await waitFor(() =>
			expect(document.activeElement?.firstChild?.textContent).toBe("Outcome")
		);
	});

	it("takes nobody's place in a note when someone else closes it", async () => {
		const { now } = await open();
		const box = screen.getByRole("textbox", { name: "Staff notes" });
		box.focus();
		now(CLOSED);
		expect(document.activeElement).toBe(box);
	});

	it("leaves the keyboard at the top of a report that was closed already", async () => {
		await open(CLOSED);
		expect(document.activeElement).toBe(document.body);
	});
});

const BAN_RIVER = /Ban .River. from chat\?/;
const OFF_ROSTER = /They leave the roster\./;
const SAYS_7_DAYS = /they also can't send messages for 7 days/;
const TOLD_ACTED = /told that we took action/;
const TOLD_LOOKED = /told that we looked into it/;
const NOT_YET = /No answer yet/;
const UPHOLDS = /It closes as upheld/;
const TOLD = /told that we (.*?),/;

describe("doing something about the person", () => {
	/** What is asked before it is done. */
	const asked = async (name: string) => {
		await press(name);
		return within(await screen.findByRole("alertdialog"));
	};
	const pressable = (dialog: Awaited<ReturnType<typeof asked>>, name: string) =>
		dialog.getByRole<HTMLButtonElement>("button", { name });

	it("warns them, and hides the message with it unless that is unticked", async () => {
		const until = NOW + 7 * DAY;
		server.decide.mockResolvedValue({
			action: "warn",
			at: NOW,
			changed: true,
			restrictedUntil: until,
		});
		const { now } = await open();
		await confirm("Warn");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Warned", {
				description:
					"They also can't send messages until 27 Dec 2026, 15:00 UTC.",
			})
		);
		const dialog = await asked("Warn");
		await user.click(dialog.getByRole("checkbox"));
		await user.click(pressable(dialog, "Warn"));
		now({ ...REPORT, message: "deleted" });
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect((await asked("Warn")).queryByRole("checkbox")).toBeNull();
		await answer("Warn");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "warn", alsoHide: true, reportId: "r1", restrictsToo: false }],
			[{ action: "warn", reportId: "r1", restrictsToo: false }],
			[{ action: "warn", reportId: "r1", restrictsToo: false }],
		]);
	});

	it("restricts them once a length is picked, that ends after the one running", async () => {
		server.decide.mockResolvedValue({
			action: "restrict",
			at: NOW,
			changed: true,
			restrictedUntil: NOW + 7 * DAY,
		});
		await open({
			...REPORT,
			acts: { ...ACTS, restrictedUntil: NOW + 2 * DAY },
		});
		expect(
			says("They're restricted until 22 Dec 2026, 15:00 UTC.")
		).toBeTruthy();
		const dialog = await asked("Restrict");
		expect(pressable(dialog, "Restrict").disabled).toBe(true);
		expect(pressable(dialog, "24 hours").disabled).toBe(true);
		await user.click(pressable(dialog, "7 days"));
		await answer("Restrict");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "restrict", alsoHide: true, length: "week", reportId: "r1" }],
		]);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				"Restricted until 27 Dec 2026, 15:00 UTC"
			)
		);
	});

	it("bans them only once the word is typed, anew each time", async () => {
		server.decide.mockResolvedValue({ action: "ban", at: NOW, changed: true });
		await open();
		const first = await asked("Ban from chat");
		expect(first.getByText(BAN_RIVER)).toBeTruthy();
		expect(first.getByText(OFF_ROSTER)).toBeTruthy();
		expect(pressable(first, "Ban from chat").disabled).toBe(true);
		await user.type(first.getByRole("textbox"), "ba");
		expect(pressable(first, "Ban from chat").disabled).toBe(true);
		await user.type(first.getByRole("textbox"), "n");
		expect(pressable(first, "Ban from chat").disabled).toBe(false);
		await answer("Cancel");

		const second = await asked("Ban from chat");
		expect(pressable(second, "Ban from chat").disabled).toBe(true);
		await user.type(second.getByRole("textbox"), " Ban ");
		await answer("Ban from chat");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "ban", alsoHide: true, reportId: "r1" }],
		]);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Banned from chat")
		);
	});

	it("says before it is confirmed what else it does, and what the reporter is told", async () => {
		const { now } = await open({
			...REPORT,
			acts: { ...ACTS, restrictsToo: true },
		});
		for (const [name, isToo, told] of [
			["Hide message", true, TOLD_ACTED],
			["Warn", true, TOLD_ACTED],
			["Restrict", false, TOLD_ACTED],
			["Ban from chat", false, TOLD_ACTED],
			["Dismiss", false, TOLD_LOOKED],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one dialog can be open at a time
			const dialog = await asked(name);
			expect(dialog.queryByText(SAYS_7_DAYS) !== null).toBe(isToo);
			expect(dialog.getByText(told)).toBeTruthy();
			await answer("Cancel");
		}
		const told = async (over: object) => {
			now({ ...REPORT, acts: { ...ACTS, ...over }, message: undefined });
			const text = (await asked("Uphold")).getByText(UPHOLDS);
			const said = text.textContent?.match(TOLD)?.[1];
			await answer("Cancel");
			return said;
		};
		expect(await told({})).toBe("looked into it");
		// Their role in this chat has no part in it.
		now({ ...REPORT, acts: { ...ACTS, leavesRoster: false } });
		expect((await asked("Ban from chat")).queryByText(OFF_ROSTER)).toBeNull();
		await answer("Cancel");
		const about = { ...REPORT.about, role: "seeker" };
		now({ ...REPORT, about });
		expect((await asked("Ban from chat")).getByText(OFF_ROSTER)).toBeTruthy();
		await answer("Cancel");
		expect(await told({ restrictsToo: true })).toBe("took action");
		expect(await told({ tells: "acted" })).toBe("took action");
		expect(await told({ tells: "worry" })).toBe("read it");
		expect(await told({ tells: null })).toBeUndefined();
	});

	it("offers only what can be done, and says why", async () => {
		const { now } = await open();
		const offers = () =>
			section("Decide")
				.getAllByRole("button")
				.map((one) => one.textContent);
		const all = [
			"Hide message",
			"Warn",
			"Restrict",
			"Dismiss",
			"Ban from chat",
		];
		expect(offers()).toEqual(all);
		for (const [warning, why] of [
			["no_chat", "there's nowhere to show a warning"],
			["not_theirs", "a warning wouldn't reach them"],
		]) {
			now({ ...REPORT, acts: { ...ACTS, warning } });
			expect(offers()).toEqual(all.filter((one) => one !== "Warn"));
			expect(says(why ?? "")).toBeTruthy();
		}
		for (const [person, why] of [
			["worry", "This is about someone who may need help"],
			["banned", "They're banned from chat already."],
			["deleted", "there's nobody to act on"],
		]) {
			now({ ...REPORT, acts: { ...ACTS, person } });
			expect(offers()).toEqual(["Hide message", "Dismiss"]);
			expect(says(why ?? "")).toBeTruthy();
			expect(screen.queryByText("No strikes")).toBeNull();
		}
	});

	it("offers a ban, and no more, where the one they have came from another account", async () => {
		const ban = { by: "staff", createdAt: NOW, kind: "ban" };
		const restrictions = [
			{ ...ban, _id: "s1", liftedAt: NOW, until: Date.UTC(2029, 0, 1) },
			{ ...ban, _id: "s2", until: Date.UTC(2027, 10, 2) },
			{ ...ban, _id: "s3", until: Date.UTC(2027, 11, 28, 9) },
			{ ...ban, _id: "s4", kind: "restrict", until: Date.UTC(2028, 0, 1) },
		];
		const { now } = await open({
			...REPORT,
			acts: { ...ACTS, canBanAnew: true, person: "banned" },
			restrictions,
		});
		const offers = () =>
			section("Decide")
				.getAllByRole("button")
				.map((one) => one.textContent);
		expect(offers()).toEqual(["Hide message", "Dismiss", "Ban from chat"]);
		expect(
			says(
				"This ban came from an account they deleted, and it ends on 28 Dec 2027. If they've broken the rules again, you can ban them again."
			)
		).toBeTruthy();
		expect(screen.queryByText("They're banned from chat already.")).toBeNull();
		now({
			...REPORT,
			acts: { ...ACTS, canBanAnew: false, person: "banned" },
			restrictions,
		});
		expect(offers()).toEqual(["Hide message", "Dismiss"]);
		expect(says("They're banned from chat already.")).toBeTruthy();
	});

	it("counts their strikes beside it, but no ban and none that was lifted", async () => {
		const strike = (_id: string, over: object = {}) => ({
			_id,
			by: "staff",
			createdAt: NOW - DAY,
			kind: "restrict",
			until: NOW,
			...over,
		});
		const lifted = strike("s1", { liftedAt: NOW });
		const { now } = await open({
			...REPORT,
			restrictions: [lifted, strike("s2", { kind: "ban", until: undefined })],
		});
		expect(says("No strikes")).toBeTruthy();
		now({ ...REPORT, restrictions: [lifted, strike("s2")] });
		expect(says("1 strike, 19 Dec 2026, 15:00 UTC")).toBeTruthy();
		now({ ...REPORT, restrictions: [strike("s2"), strike("s3")] });
		expect(says("2 strikes, the last 19 Dec 2026, 15:00 UTC")).toBeTruthy();
	});

	it("calls a ban one, also where it ends with the record of a deleted account", async () => {
		const ban = { by: "staff", createdAt: NOW, kind: "ban" };
		await open({
			...REPORT,
			restrictions: [{ ...ban, _id: "s1", until: NOW + DAY }],
		});
		expect(section("Restrictions").getByText("Banned")).toBeTruthy();
	});

	it("says on a closed one for how long, and that the message went too", async () => {
		await open({
			...CLOSED,
			action: "restrict",
			alsoHid: true,
			length: "day",
		});
		expect(screen.getByText("Outcome").parentElement?.textContent).toBe(
			"OutcomeRestricted for 24 hours by user_ash, 20 Dec 2026, 15:00 UTCThe message was hidden too"
		);
	});

	it("shows what was sent while there is no answer, and nothing else can be picked", async () => {
		const reply = answersLater(server.decide);
		await open();
		const first = await asked("Restrict");
		await user.click(pressable(first, "7 days"));
		await user.click(first.getByRole("checkbox"));
		await answer("Restrict");
		await waitItOut();

		const again = await asked("Restrict");
		const isHiding = () =>
			again.getByRole("checkbox").getAttribute("aria-checked");
		expect(again.getByText(NOT_YET)).toBeTruthy();
		expect(isHiding()).toBe("false");
		await user.click(again.getByRole("checkbox"));
		expect(isHiding()).toBe("false");
		const isPicked = (name: string) =>
			pressable(again, name).getAttribute("aria-pressed") === "true";
		expect(isPicked("7 days")).toBe(true);
		expect(pressable(again, "30 days").disabled).toBe(true);

		// It failed after all: they stay as they were, and can be changed.
		await act(async () => reply.reject(new Error("refused")));
		expect(again.queryByText(NOT_YET)).toBeNull();
		expect(isHiding()).toBe("false");
		expect(isPicked("7 days")).toBe(true);
		await user.click(pressable(again, "30 days"));
		await answer("Restrict");
		expect(server.decide.mock.calls).toEqual([
			[{ action: "restrict", length: "week", reportId: "r1" }],
			[{ action: "restrict", length: "month", reportId: "r1" }],
		]);
	});

	it("says nothing of a missing answer while it is being sent", async () => {
		const reply = answersLater(server.decide);
		await open();
		const seen: string[] = [];
		const watch = new MutationObserver(() => {
			seen.push(document.body.textContent ?? "");
		});
		watch.observe(document.body, { childList: true, subtree: true });
		await confirm("Dismiss");
		await act(async () =>
			reply.resolve({ action: "dismiss", at: NOW, changed: true })
		);
		watch.disconnect();
		expect(seen.length).toBeGreaterThan(0);
		expect(seen.filter((text) => NOT_YET.test(text))).toEqual([]);
	});

	it("asks for the word again when a ban failed after all", async () => {
		const reply = answersLater(server.decide);
		const { now } = await open();
		const first = await asked("Ban from chat");
		await user.type(first.getByRole("textbox"), "ban");
		await answer("Ban from chat");
		await waitItOut();
		// Someone else hid it since: what was sent is still what is shown.
		now({ ...REPORT, message: "hidden" });

		const again = await asked("Ban from chat");
		const box = again.getByRole<HTMLInputElement>("textbox");
		expect([box.value, box.disabled]).toEqual(["ban", true]);
		expect(again.getByRole("checkbox").getAttribute("aria-checked")).toBe(
			"true"
		);
		expect(pressable(again, "Ban from chat").disabled).toBe(false);
		await act(async () => reply.reject(new Error("refused")));
		expect([box.value, box.disabled]).toEqual(["", false]);
		expect(again.queryByRole("checkbox")).toBeNull();
		expect(pressable(again, "Ban from chat").disabled).toBe(true);
	});

	it("doesn't take Unlock for an answer to a lock that has none yet", async () => {
		const reply = answersLater(server.setLock);
		const { now } = await open();
		await confirm("Lock chat");
		await waitItOut();
		expect(isOff("Lock chat")).toBe(false);
		now({ ...REPORT, acts: { ...ACTS, lock: { lockedAt: NOW } } });
		expect(isOff("Unlock")).toBe(true);
		await act(async () => reply.resolve(null));
		expect(isOff("Unlock")).toBe(false);
		await confirm("Unlock");
		expect(server.setLock.mock.calls).toEqual([
			[{ locked: true, reportId: "r1" }],
			[{ locked: false, reportId: "r1" }],
		]);
	});

	it("says why when the server refuses", async () => {
		server.decide.mockRejectedValue(
			new ConvexError({ code: "x", message: "They are restricted already." })
		);
		await open();
		await confirm("Warn");
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith("Couldn't close it", {
				description: "They are restricted already.",
			})
		);
	});

	it("locks the chat and lets it go on, on an open report and a closed one", async () => {
		const { now } = await open();
		await confirm("Lock chat");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Chat locked")
		);
		now({ ...CLOSED, acts: { ...ACTS, lock: { lockedAt: NOW } } });
		expect(says("Locked since 20 Dec 2026, 15:00 UTC")).toBeTruthy();
		server.setLock.mockRejectedValueOnce(new Error("lost"));
		await confirm("Unlock");
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				"Couldn't unlock it",
				expect.anything()
			)
		);
		await confirm("Unlock");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Chat unlocked")
		);
		expect(server.setLock.mock.calls).toEqual([
			[{ locked: true, reportId: "r1" }],
			[{ locked: false, reportId: "r1" }],
			[{ locked: false, reportId: "r1" }],
		]);
		expect(server.decide).not.toHaveBeenCalled();
		now({ ...REPORT, acts: { ...ACTS, lock: null } });
		expect(screen.queryByRole("button", { name: "Lock chat" })).toBeNull();
	});
});

describe("beside it", () => {
	it("says who reported it, and that it is not to be told", async () => {
		await open({
			...REPORT,
			reporter: { isDeleted: true, name: "Camper AB12", role: "seeker" },
		});
		const who = screen.getByText("Who reported it").parentElement;
		expect(who?.textContent).toContain("Camper AB12 · Seeker");
		expect(who?.textContent).toContain("They deleted their account.");
		expect(who?.textContent).toContain(
			"Never tell the person reported who this was."
		);
	});

	it("names the check when nobody reported it", async () => {
		await open({
			...REPORT,
			reason: "threat",
			reporter: undefined,
			source: "classifier",
		});
		expect(screen.queryByText("Who reported it")).toBeNull();
		expect(screen.getByText("The safety check")).toBeTruthy();
	});

	it("links the escalation, the same message's reports, and the others about them", async () => {
		const other = { ...REPORT, _id: "r2", reason: "harassment" };
		await open({
			...REPORT,
			escalationId: "e1",
			history: [{ ...CLOSED, _id: "r3", action: "dismiss" }],
			sameMessage: [other],
		});
		expect(
			screen
				.getByRole("link", { name: "Open the escalation" })
				.getAttribute("href")
		).toBe("/escalations/e1");
		const same = section("Also reported about this message");
		expect(same.getByRole("link").getAttribute("href")).toBe(
			"/chat-reports/r2"
		);
		expect(same.getByText("· Open", { exact: false })).toBeTruthy();
		const others = section("Other reports about them");
		expect(others.getByText("· Dismissed", { exact: false })).toBeTruthy();
		expect(section("Restrictions").getByText("None")).toBeTruthy();
	});

	it("lifts a pause once it is confirmed, and only when there is one", async () => {
		const { now } = await open({ ...REPORT, pausedAt: NOW });
		expect(says("Paused since 20 Dec 2026, 15:00 UTC")).toBeTruthy();
		await confirm("Lift the pause");
		expect(server.liftPause.mock.calls).toEqual([[{ reportId: "r1" }]]);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Pause lifted")
		);
		now(REPORT);
		expect(screen.queryByRole("button", { name: "Lift the pause" })).toBeNull();
		await waitFor(() =>
			expect(document.activeElement?.firstChild?.textContent).toBe(
				"Who it's about"
			)
		);
	});
});

describe("staff notes", () => {
	const box = () =>
		screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Staff notes" });
	const type = (value: string) =>
		fireEvent.change(box(), { target: { value } });

	it("say who wrote each and when, and take another", async () => {
		await open({
			...REPORT,
			notes: [{ _id: "n1", at: NOW, by: "user_fern", text: "Asked Ash" }],
		});
		expect(says("Asked Ash").parentElement?.textContent).toBe(
			"Asked AshBy user_fern, 20 Dec 2026, 15:00 UTC"
		);
		expect(says("Asked Ash").getAttribute("dir")).toBe("auto");
		expect(isOff("Add note")).toBe(true);
		type("  Second time ");
		await press("Add note");
		expect(server.addNote.mock.calls).toEqual([
			[{ reportId: "r1", text: "Second time" }],
		]);
		await waitFor(() => expect(box().value).toBe(""));
	});

	it("keep what was typed when it fails, and say why", async () => {
		server.addNote.mockRejectedValueOnce(
			new ConvexError({ code: "x", message: "This note is too long." })
		);
		await open();
		type("Kept");
		await press("Add note");
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith("Couldn't add it", {
				description: "This note is too long.",
			})
		);
		expect(box().value).toBe("Kept");
	});

	it("are never saved twice when the answer is late", async () => {
		const reply = Promise.withResolvers<null>();
		server.addNote.mockReturnValue(reply.promise);
		await open();
		type("Once");
		await press("Add note");
		await act(() => vi.advanceTimersByTimeAsync(ANSWERS_WITHIN_MS));
		expect(toast.info).toHaveBeenCalledWith("No answer yet", expect.anything());
		expect(box().value).toBe("Once");
		// Changed or not, nothing goes while the first may still land.
		type("Once more");
		await press("Add note");
		type("Once ");
		reply.resolve(null);
		await waitFor(() => expect(box().value).toBe(""));
		expect(server.addNote).toHaveBeenCalledTimes(1);
	});

	it("keep what was written since, when the first lands late", async () => {
		const reply = Promise.withResolvers<null>();
		server.addNote.mockReturnValueOnce(reply.promise);
		await open();
		type("First");
		await press("Add note");
		await act(() => vi.advanceTimersByTimeAsync(ANSWERS_WITHIN_MS));
		type("Second");
		await act(async () => reply.resolve(null));
		expect(box().value).toBe("Second");
		await press("Add note");
		expect(server.addNote.mock.calls.map(([{ text }]) => text)).toEqual([
			"First",
			"Second",
		]);
	});

	it("are 2,000 characters at most", async () => {
		await open();
		type("a".repeat(2001));
		expect(isOff("Add note")).toBe(true);
		expect(screen.getByRole("alert").textContent).toBe(
			"2,000 characters at most."
		);
	});
});
