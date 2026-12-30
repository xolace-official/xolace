/**
 * A fake phone whose files and key store outlive the app, and a fake server that can go away. The
 * app runs on it through the hooks its screens and hosts use. Import it before anything of chat's.
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { OptimisticLocalStore } from "convex/browser";
import { type FunctionReference, getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { afterAll, beforeEach, onTestFinished, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { WrittenReply } from "@/modules/chat-push";
import type { AccountFlag } from "@/store/account-flags-slice";
import type { Page } from "../asking/ask-model";
import type { Thread } from "../chat-model";
import type { ServerItem } from "../item-text";
import type { ReportRoute } from "../paths";
import type { Incoming } from "../requests/requests-model";
import type { FromMe } from "../waiting/waiting-model";
import { ASH, INBOX, message, NOW, THREAD } from "./fixtures";

type LeftReply = WrittenReply & { owner: string };
export interface FakeFile {
	key?: string;
	sql: DatabaseSync;
}

const phone = vi.hoisted(() => ({
	accept: vi.fn(),
	/** When the key store gives the key out. */
	accessible: undefined as string | undefined,
	/** What they asked of the server besides sending and reading. */
	acted: [] as Array<{ args: unknown; name: string }>,
	/** What they were asked, with its buttons. */
	alert: vi.fn(),
	/** What a screen reader was given to say. */
	announce: vi.fn(),
	announceAfterHelp: vi.fn(),
	/** Asks a Xolacer for a chat. */
	ask: vi.fn(),
	/** What PostHog was told. */
	capture: vi.fn(),
	/** The app's open database connections. */
	connections: new Set<unknown>(),
	/** Something has opened over the screen they are on. */
	covered: false,
	decline: vi.fn(),
	/** Runs before its key store deletes one: it can fail it. */
	deletes: null as ((name: string) => Promise<void> | void) | null,
	/** What was opened over the screen they were on, and whether it brought the screen it goes back to. */
	/** What `dismissTo` was asked. */
	dismissed: [] as { href: unknown; withAnchor?: boolean }[],
	edit: vi.fn(),
	files: new Map<string, unknown>(),
	/** What each account on it has seen, as the app's store has it. */
	flags: {} as Record<string, AccountFlag[]>,
	/** The app is the one in front of them, and what hears of it. */
	hearsFront: new Set<(status: string) => void>(),
	inFront: true,
	/** Asks for what its push code shows Xolace. */
	issue: vi.fn(),
	/** The file stays, though nothing has it open. */
	keepsFiles: false,
	/** The keyboard is up. */
	keyboard: false,
	/** What the key store gives out waits here while it is set. */
	keyWaits: null as Array<() => void> | null,
	loadMore: vi.fn(),
	/** The app lock is over it all. */
	locked: false,
	markRead: vi.fn(),
	/** What the clock of the screens that tick by the minute says. */
	minute: 0,
	/**
	 * What the phone knows of a lost connection: all of it, only that it isn't connected (the 3 s
	 * before the app says so), or nothing yet.
	 */
	notices: "all" as "all" | "nothing" | "not connected",
	/** Databases wait here to open while it is set. */
	opening: null as Array<() => void> | null,
	/** The phone's way out of the app. */
	openURL: vi.fn(),
	os: "ios",
	/** What the last screen that opened was given. */
	params: undefined as object | undefined,
	pathname: "/",
	pushed: [] as { href: unknown; withAnchor?: boolean }[],
	/** Rates a chat's Xolacer. */
	rate: vi.fn(),
	/** Puts a reaction on a message, or takes it off. */
	react: vi.fn(),
	/** What waits for the screen they are on to be in front again. */
	refocus: new Set<() => void>(),
	/** Replies its push code left, and what hears of one that ended. */
	replies: new Map<string, LeftReply>(),
	replyEnds: new Set<() => void>(),
	/** By `clientId`, the replies whose notice says that nobody knows how they ended. */
	replyNotices: new Set<string>(),
	report: vi.fn(),
	/** Where the app went by itself. */
	routes: [] as unknown[],
	secure: new Map<string, string>(),
	/** Before it is first unlocked after a restart. */
	secureLocked: false,
	send: vi.fn(),
	sqlcipher: true,
	/** A link opened the app on the screen they are on, with nothing beneath it. */
	startedHere: false,
	tap: vi.fn(),
	/** Tells Xolace of someone. */
	tell: vi.fn(),
	toast: vi.fn(),
	/** What its lock screen and tray show: the `data` of each notification, by its id. */
	tray: {} as Record<string, Record<string, unknown>>,
	/** Where `dismissTo` took them. */
	went: [] as unknown[],
	/** Whom Clerk has signed in. */
	who: undefined as string | null | undefined,
	/** Runs before each write: it can hold one up, or fail it, as on a full disk. */
	writes: null as ((sql: string) => Promise<void> | void) | null,
}));

export interface Sent {
	clerkUserId?: string;
	clientId: string;
	conversationId: string;
	quoteOf?: string;
	replaces?: string;
	text: string;
}
/** A report, and which of the server's functions it was given to. */
interface Told {
	args: { alsoBlock?: boolean; clientId: string };
	name: string;
}
export interface Chat {
	items: ServerItem[];
	thread: Thread;
}
type Requests = FromMe & { incoming: Incoming[] };
const server = vi.hoisted(() => ({
	/** What it knows of their age. */
	age: "adult",
	/** The chats archived, by id. */
	archived: [] as string[],
	asked: [] as string[],
	/** Xolace took chat off their account. */
	banned: false,
	/** They have blocked who they reported. */
	blockedThem: false,
	/** The edits it took of messages they have. */
	changed: [] as { itemId: string; text: string }[],
	chats: {} as Record<string, Chat>,
	/** How far its clock is ahead of the phone's. */
	clockAhead: 0,
	/** What it last gave a phone's push code to show it, by push token: only that one is good. */
	credentials: {} as Record<string, string | undefined>,
	/** What its check says at once of a message it takes. */
	decides: "released" as ServerItem["state"],
	/** The requests they sent. One of them lapses by its clock, as those to them do. */
	fromMe: { answered: [], outgoing: [] } as FromMe,
	/** Each message `send` was given, however it answered. */
	given: [] as Sent[],
	/** Answers to one-off queries wait here while it is set. */
	held: null as Array<() => void> | null,
	intro: { hadOldChats: false, seen: true },
	introFails: false,
	/** The intro's answer hasn't come, though others have. */
	introLate: false,
	/** A chat asked for as of this minute hasn't been answered yet. */
	lateMinute: undefined as number | undefined,
	live: true,
	/** Takes a message, but its answer never gets back. */
	losesAnswers: false,
	/** The chats marked unread by hand. */
	marked: [] as string[],
	/** The archived page isn't the last. */
	moreArchived: false,
	online: true,
	/** What the lists show before the server has answered (Convex's optimistic updates). */
	optimistic: [] as ((local: OptimisticLocalStore) => void)[],
	/** By chat: what they gave its Xolacer. Absent where they can't rate it. */
	ratings: {} as Record<
		string,
		{ cardCame?: boolean; rating?: number; rises: boolean }
	>,
	/** Refuses a message by throwing. */
	refuse: undefined as ((sent: Sent) => void) | undefined,
	/** Refuses an answer to a request by throwing. */
	refuseAnswer: undefined as (() => void) | undefined,
	/** Refuses to pass on a request to a Xolacer by throwing. */
	refuseAsk: undefined as (() => void) | undefined,
	/** Refuses to block someone by throwing, or takes as long as its promise. */
	refuseBlock: undefined as (() => Promise<void> | void) | undefined,
	/** Refuses an edit by throwing. */
	refuseEdit: undefined as ((text: string) => void) | undefined,
	/** Refuses a rating by throwing. */
	refuseRating: undefined as (() => void) | undefined,
	/** Refuses a report by throwing. */
	refuseReport: undefined as (() => void) | undefined,
	/** The reports it took. */
	reports: [] as Told[],
	/** To them as a Xolacer. */
	requests: [] as Incoming[],
	/** It is still to say what waits. */
	requestsLate: false,
	/** What it last said of them: like Convex, it looks again only at other rows or arguments. */
	requestsSaid: undefined as
		| { answer: Requests; asked: string; from: FromMe; rows: Incoming[] }
		| undefined,
	/** Archiving waits here for its answer while it is set. */
	stateAnswer: undefined as Promise<unknown> | undefined,
	/** A screen still has `status` and the requests, so Convex gives them to one that opens offline. */
	statusHeld: false,
	/** Asking for a chat fails. */
	threadFails: false,
	/** By chat: how many of theirs the server says are unread. */
	unread: {} as Record<string, number>,
	/** Mutations Convex holds until Xolace can be reached. */
	waiting: [] as Array<() => void>,
	/** By name, what is asked in one go: the inbox, and each chat where someone may be typing. */
	watched: [] as string[],
	/** Each hears of any news, as `watchQuery` does outside React. */
	watching: new Set<() => void>(),
	/** The Xolacers there are, by profile. */
	xolacers: {} as Record<string, Page>,
}));

/** `useQuery` throws one, and `useQueries` hands it back. */
const REFUSAL = new Error("Server Error");

const upTo = (items: ServerItem[], limit: number) => items.slice(0, limit);

const rowOf = ({ items, thread }: Chat) => ({
	...INBOX[0],
	conversationId: thread.conversationId,
	counterpart: thread.counterpart,
	kind: thread.kind,
	lastItem: items[0] ?? null,
	lastItemAt: items[0]?.createdAt ?? 0,
	lastItemRead: true,
	markedUnread: server.marked.includes(thread.conversationId),
	readThrough:
		server.unread[thread.conversationId] ||
		server.marked.includes(thread.conversationId)
			? { itemId: items[0]?.itemId, ordinal: items[0]?.ordinal }
			: undefined,
	revision: thread.revision,
	unread: server.unread[thread.conversationId] ?? 0,
});
const rowsWhere = (archived: boolean) =>
	Object.values(server.chats)
		.filter(
			({ thread }) =>
				server.archived.includes(thread.conversationId) === archived
		)
		.map(rowOf);

/** What a query says once every optimistic update still waiting has changed it. */
function atOnce(query: unknown, args: unknown) {
	let now = answer(query, args);
	if (now === undefined) {
		return;
	}
	const asked = getFunctionName(query as FunctionReference<"query">);
	const is = (other: unknown) =>
		getFunctionName(other as FunctionReference<"query">) === asked;
	const local = {
		getAllQueries: (other: unknown) =>
			is(other) ? [{ args, value: now }] : [],
		getQuery: (other: unknown) => (is(other) ? now : undefined),
		setQuery: (other: unknown, _: unknown, value: typeof now) => {
			if (is(other)) {
				now = value;
			}
		},
	};
	for (const update of server.optimistic) {
		update(local as unknown as OptimisticLocalStore);
	}
	return now;
}

/** One nobody answered in time, as the server tells its seeker. */
const ranOut = ({
	name,
	requestId,
	xolacerProfileId,
}: FromMe["outgoing"][number]): FromMe["answered"][number] => ({
	answer: "expired",
	canOpen: true,
	name,
	requestId,
	shown: false,
	xolacerProfileId,
});

/** The requests as they are by the server's clock, whatever time the phone sends. */
function requestsNow(args: unknown) {
	const asked = JSON.stringify(args);
	const { fromMe: from, requests: rows, requestsSaid: said } = server;
	if (said?.asked === asked && said.from === from && said.rows === rows) {
		return said.answer;
	}
	const waits = (one: { requestExpiresAt: number }) =>
		one.requestExpiresAt > Date.now();
	const fresh = {
		answered: [
			...from.answered,
			...from.outgoing.filter((one) => !waits(one)).map(ranOut),
		],
		incoming: rows.filter(waits),
		outgoing: from.outgoing.filter(waits),
	};
	server.requestsSaid = { answer: fresh, asked, from, rows };
	return fresh;
}

function threadNow(at: Chat | undefined, now: number | undefined) {
	if (server.threadFails) {
		throw REFUSAL;
	}
	const late = now !== undefined && now === server.lateMinute;
	return late ? undefined : (at?.thread ?? null);
}

/** What Convex still has of an answer while the connection is down: only to the same question. */
function heldOf(name: string | undefined, args: unknown) {
	if (!server.statusHeld) {
		return;
	}
	const { requestsSaid: said } = server;
	if (name === "requests" && said?.asked === JSON.stringify(args)) {
		return said.answer;
	}
	return name === "status" ? statusNow() : undefined;
}

const statusNow = () =>
	server.banned && server.live
		? { banned: true, live: true }
		: { live: server.live };

/** What it says to someone banned: that there is nothing. */
const TO_BANNED: Partial<Record<string, unknown>> = {
	archived: { isDone: true, page: [] },
	archivedCount: { count: 0 },
	inbox: [],
	intro: { hadOldChats: false, seen: true },
	items: { isDone: true, page: [] },
	mine: null,
	profile: null,
	requests: { answered: [], incoming: [], outgoing: [] },
	thread: null,
};

/** What the server says now; it throws at anything but `status` while chat is off. */
function answer(query: unknown, args: unknown) {
	if (args === "skip") {
		return;
	}
	const [module, name] = getFunctionName(
		query as FunctionReference<"query">
	).split(":");
	if (!server.online) {
		return heldOf(name, args);
	}
	if (module === "age/declarations") {
		return { status: server.age };
	}
	if (name === "status") {
		return statusNow();
	}
	return server.live && server.banned
		? TO_BANNED[name ?? ""]
		: answerLive(name, args);
}

function answerLive(name: string | undefined, args: unknown) {
	if (!server.live) {
		throw new Error(`${name} was asked while chat is off`);
	}
	const {
		conversationId = "",
		now,
		paginationOpts,
		xolacerProfileId = "",
	} = args as {
		conversationId?: string;
		now?: number;
		paginationOpts?: { numItems: number };
		xolacerProfileId?: string;
	};
	const chat = server.chats[conversationId];
	switch (name) {
		case "inbox":
			return rowsWhere(false);
		case "archived":
			return { isDone: !server.moreArchived, page: rowsWhere(true) };
		case "archivedCount":
			return { count: server.archived.length };
		case "items":
			if (!chat) {
				throw new ConvexError({ code: "chat_not_found" });
			}
			return {
				isDone: (chat?.items.length ?? 0) <= (paginationOpts?.numItems ?? 0),
				page: upTo(chat?.items ?? [], paginationOpts?.numItems ?? 0),
			};
		case "intro":
			if (server.introFails) {
				throw REFUSAL;
			}
			return server.introLate ? undefined : server.intro;
		case "mine":
			return server.ratings[conversationId]
				? { cardCame: false, ...server.ratings[conversationId] }
				: null;
		case "profile":
			return server.xolacers[xolacerProfileId] ?? null;
		case "requests":
			return server.requestsLate ? undefined : requestsNow(args);
		case "thread":
			return threadNow(chat, now);
		default:
			return;
	}
}

/** What the server says a reply quotes. An edit of a blocked reply quotes the same. */
function quoteFor(items: ServerItem[], { quoteOf, replaces }: Sent) {
	const original = items.find(({ itemId }) => itemId === quoteOf);
	return original
		? {
				itemId: original.itemId,
				mine: original.mine,
				text: original.fallbackText,
			}
		: items.find(({ itemId }) => itemId === replaces)?.quote;
}

/** One key makes one message, as on the server. */
function take(sent: Sent) {
	server.given.push(sent);
	server.refuse?.(sent);
	const at = server.chats[sent.conversationId] as Chat;
	const before = at.items.find(({ clientId }) => clientId === sent.clientId);
	const item = before ?? {
		...message(at.items.length + 1, true, sent.text, Date.now()),
		clientId: sent.clientId,
		quote: quoteFor(at.items, sent),
		state: server.decides,
	};
	if (!before) {
		at.items = [item, ...at.items];
	}
	return { createdAt: item.createdAt, itemId: item.itemId, state: item.state };
}

interface Changed {
	conversationId: string;
	itemId: string;
	text: string;
}

/** Another text for a message they have. */
function change({ conversationId, itemId, text }: Changed) {
	server.refuseEdit?.(text);
	server.changed.push({ itemId, text });
	const at = server.chats[conversationId] as Chat;
	at.items = at.items.map((item) =>
		item.itemId === itemId
			? { ...item, edited: true, parts: [{ text, type: "text" as const }] }
			: item
	);
	return null;
}

/** An answer to a request, which takes it out of theirs. */
function answered({ requestId }: { requestId: string }) {
	server.refuseAnswer?.();
	server.requests = server.requests.filter(
		(one) => one.requestId !== requestId
	);
}

/** What became of requests they sent has been in front of them, or they have opened it. */
function fromMeSeen(name: string, args: unknown) {
	const { requestId, requestIds = [] } = args as {
		requestId?: string;
		requestIds?: string[];
	};
	const { fromMe } = server;
	if (name === "answersShown") {
		const rows = fromMe.answered.map((one) =>
			requestIds.includes(one.requestId) ? { ...one, shown: true } : one
		);
		server.fromMe = { ...fromMe, answered: rows };
	}
	if (name === "answerSeen") {
		const rows = fromMe.answered.filter((one) => one.requestId !== requestId);
		server.fromMe = { ...fromMe, answered: rows };
	}
}

/** The stars they gave a chat's Xolacer. */
function rated(args: { conversationId: string; rating: number }) {
	server.refuseRating?.();
	server.ratings = {
		...server.ratings,
		[args.conversationId]: { rating: args.rating, rises: false },
	};
}

/** Their request reaches the Xolacer, once. */
function askedFor({ xolacerProfileId }: { xolacerProfileId: string }) {
	server.refuseAsk?.();
	const page = server.xolacers[xolacerProfileId] as Page;
	server.xolacers = {
		...server.xolacers,
		[xolacerProfileId]: { ...page, ask: { state: "requested" } } as Page,
	};
}

/** One key makes one report, as on the server, which says whether they have blocked them. */
function told(report: Told): { blocked: boolean } {
	server.refuseReport?.();
	const same = ({ args }: Told) => args.clientId === report.args.clientId;
	if (!server.reports.some(same)) {
		server.reports.push(report);
	}
	server.blockedThem ||= report.args.alsoBlock === true;
	return { blocked: server.blockedThem };
}

/** A new one each time, to a phone it knows. */
function issued({ pushToken }: { pushToken: string }) {
	if (server.credentials[pushToken] === undefined) {
		return null;
	}
	const credential = globalThis.crypto.randomUUID();
	server.credentials[pushToken] = credential;
	return { credential, url: "https://xolace.test" };
}

/** An action as Convex's client makes it: lost with the connection, never sent later. */
const inOneGo = <A>(does: (args: A) => unknown) =>
	vi.fn((args: A) => {
		if (!server.online) {
			return Promise.reject(new Error("Connection lost"));
		}
		try {
			const said = does(args) ?? null;
			return server.losesAnswers
				? Promise.reject(new Error("Connection lost"))
				: Promise.resolve(said);
		} catch (error) {
			return Promise.reject(error);
		}
	});

/** A mutation as Convex's client makes it: held while the server can't be reached, never lost. */
const mutate = <A, R>(run: (args: A) => R) =>
	vi.fn(
		(args: A) =>
			new Promise<R>((resolve, reject) => {
				const go = () => {
					try {
						const result = run(args);
						if (!server.losesAnswers) {
							resolve(result);
						}
					} catch (error) {
						reject(error);
					}
				};
				if (server.online) {
					go();
				} else {
					server.waiting.push(go);
				}
			})
	);

const statusOf = (page?: { isDone: boolean }) => {
	if (!page) {
		return "LoadingFirstPage";
	}
	return page.isDone ? "Exhausted" : "CanLoadMore";
};

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("convex/react", async () => {
	const { useMemo, useState } = await import("react");
	/** The same answer keeps its identity, as Convex's does, and stays when the connection drops. */
	const useAnswer = (query: unknown, args: unknown) => {
		const asked = JSON.stringify(args);
		const [last, setLast] = useState({ asked, now: "{}" });
		const fresh = JSON.stringify({ is: atOnce(query, args) });
		const kept = !server.online && last.asked === asked && last.now !== "{}";
		const now = kept ? last.now : fresh;
		if (last.asked !== asked || last.now !== now) {
			setLast({ asked, now });
		}
		// biome-ignore lint/plugin/no-manual-memo: the compiler skips tests, and an answer keeps its identity.
		return useMemo(() => JSON.parse(now).is, [now]);
	};
	const client = {
		query: (query: unknown, args: { conversationId?: string }) => {
			server.asked.push(args.conversationId ?? "");
			const now = answer(query, args);
			return new Promise((resolve) => {
				if (server.held) {
					server.held.push(() => resolve(now));
				} else if (server.online) {
					resolve(now);
				}
			});
		},
		watchQuery: (query: unknown, args: unknown) => ({
			localQueryResult: () => answer(query, args),
			onUpdate: (tell: () => void) => {
				const now = () => {
					try {
						return JSON.stringify(answer(query, args));
					} catch {
						return "refused";
					}
				};
				let last = now();
				// Only of a change, so not of an answer that was there before.
				const heard = () => {
					const next = now();
					if (next !== last) {
						last = next;
						tell();
					}
				};
				server.watching.add(heard);
				return () => server.watching.delete(heard);
			},
		}),
	};
	return {
		useAction: (action: FunctionReference<"action">) => {
			const [, name = ""] = getFunctionName(action).split(":");
			if (name.startsWith("report")) {
				return (args: Told["args"]) => phone.tell({ args, name });
			}
			if (name === "issuePreviewCredential") {
				return phone.issue;
			}
			return name === "rateNow" ? phone.rate : phone.ask;
		},
		useConvex: () => client,
		useMutation: (mutation: FunctionReference<"mutation">) => {
			const [, name = ""] = getFunctionName(mutation).split(":");
			const ask = (args: unknown) => {
				// The time is the app's own question.
				if (name !== "clock") {
					phone.acted.push({ args, name });
				}
				fromMeSeen(name, args);
				if (name.startsWith("block")) {
					return Promise.resolve().then(() => server.refuseBlock?.());
				}
				if (name === "introSeen") {
					if (server.losesAnswers) {
						return Promise.reject(new Error("Server Error"));
					}
					server.intro = { ...server.intro, seen: true };
				}
				const said = () =>
					name === "clock" ? Date.now() + server.clockAhead : null;
				return name === "clock" && !server.online
					? new Promise((resolve) => {
							server.waiting.push(() => resolve(said()));
						})
					: Promise.resolve(said());
			};
			const withOptimisticUpdate =
				(update: (local: OptimisticLocalStore, args: unknown) => void) =>
				async (args: { conversationId: string }) => {
					const here = (local: OptimisticLocalStore) => update(local, args);
					server.optimistic.push(here);
					try {
						await ask(args);
						await server.stateAnswer;
						if (name === "archive") {
							server.archived.push(args.conversationId);
						}
					} finally {
						server.optimistic = server.optimistic.filter((on) => on !== here);
					}
				};
			// The same one each time, as Convex's is.
			const [asks] = useState(() =>
				Object.assign(ask, { withOptimisticUpdate })
			);
			return (
				{
					accept: phone.accept,
					decline: phone.decline,
					edit: phone.edit,
					markRead: phone.markRead,
					react: phone.react,
					send: phone.send,
				}[name] ?? asks
			);
		},
		usePaginatedQuery: (
			query: unknown,
			args: unknown,
			{ initialNumItems }: { initialNumItems: number }
		) => {
			const page = useAnswer(
				query,
				args === "skip"
					? args
					: {
							...(args as object),
							paginationOpts: { numItems: initialNumItems },
						}
			);
			return {
				loadMore: phone.loadMore,
				results: page?.page ?? [],
				status: statusOf(page),
			};
		},
		useQueries: (
			queries: Partial<Record<string, { args: unknown; query: unknown }>>
		) => {
			server.watched.push(...Object.keys(queries));
			const inbox = useAnswer(
				queries.inbox?.query,
				queries.inbox?.args ?? "skip"
			);
			const fails = queries.intro !== undefined && server.introFails;
			const intro = useAnswer(
				queries.intro?.query,
				fails ? "skip" : (queries.intro?.args ?? "skip")
			);
			return { inbox, intro: fails ? REFUSAL : intro };
		},
		useQuery: (query: unknown, args: unknown = {}) => useAnswer(query, args),
	};
});

export const KEYED = /^PRAGMA key = "x'[0-9a-f]{64}'"$/;

vi.mock("expo-sqlite", () => ({
	defaultDatabaseDirectory: "/SQLite",
	deleteDatabaseAsync: (name: string) => {
		// Neither platform deletes a database that is still open.
		if (
			phone.connections.size > 0 ||
			phone.keepsFiles ||
			!phone.files.delete(name)
		) {
			return Promise.reject(new Error("E_SQLITE_DELETE_DATABASE"));
		}
		return Promise.resolve();
	},
	openDatabaseAsync: async (name: string) => {
		await new Promise<void>((resolve) => {
			if (phone.opening) {
				phone.opening.push(resolve);
			} else {
				resolve();
			}
		});
		const file = (phone.files.get(name) ?? {
			sql: new DatabaseSync(":memory:"),
		}) as FakeFile;
		phone.files.set(name, file);
		let key: string | undefined;
		const connection = {};
		phone.connections.add(connection);
		const unlocked = () => {
			if (!phone.connections.has(connection)) {
				throw new Error("the database is closed");
			}
			// SQLCipher would go on in the clear.
			if (!key) {
				throw new Error("the database was used before it had its key");
			}
			file.key ??= key;
			if (file.key !== key) {
				throw new Error("file is not a database");
			}
			return file.sql;
		};
		return {
			closeAsync: () => {
				phone.connections.delete(connection);
				return Promise.resolve();
			},
			execAsync: async (sql: string) => {
				if (KEYED.test(sql)) {
					key = sql;
				} else {
					await unlocked().exec(sql);
				}
			},
			getAllAsync: async (sql: string) => await unlocked().prepare(sql).all(),
			getFirstAsync: async (sql: string) => {
				if (sql === "PRAGMA cipher_version") {
					return phone.sqlcipher ? { cipher_version: "4" } : null;
				}
				return (await unlocked().prepare(sql).get()) ?? null;
			},
			runAsync: async (sql: string, ...values: SQLInputValue[]) => {
				await phone.writes?.(sql);
				return await unlocked()
					.prepare(sql)
					.run(...values);
			},
			withTransactionAsync: async (task: () => Promise<void>) => {
				unlocked().exec("BEGIN");
				try {
					await task();
					unlocked().exec("COMMIT");
				} catch (error) {
					file.sql.exec("ROLLBACK");
					throw error;
				}
			},
		};
	},
}));
interface Where {
	accessGroup?: string;
	keychainService?: string;
}
/** What is kept in one place isn't found in another. */
const placeOf = (name: string, { accessGroup, keychainService }: Where = {}) =>
	[accessGroup, keychainService, name].filter(Boolean).join(" ");

vi.mock("expo-application", () => ({ applicationId: "com.xolace.test" }));
vi.mock("@/lib/push-token", () => ({ PUSH_BUILD: {} }));
vi.mock("expo-secure-store", () => ({
	AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: "once unlocked, on this phone only",
	deleteItemAsync: async (name: string, options?: Where) => {
		await phone.deletes?.(name);
		phone.secure.delete(placeOf(name, options));
	},
	getItemAsync: (name: string, options?: Where) =>
		phone.secureLocked
			? Promise.reject(new Error("Interaction is not allowed"))
			: new Promise((resolve) => {
					const saved = phone.secure.get(placeOf(name, options)) ?? null;
					const give = () => resolve(saved);
					if (phone.keyWaits) {
						phone.keyWaits.push(give);
					} else {
						give();
					}
				}),
	setItemAsync: (
		name: string,
		value: string,
		options?: Where & { keychainAccessible?: string }
	) => {
		phone.secure.set(placeOf(name, options), value);
		phone.accessible = options?.keychainAccessible;
		return Promise.resolve();
	},
}));
vi.mock("expo-file-system", () => ({
	File: class {
		readonly exists: boolean;
		constructor(_: string, name: string) {
			this.exists = phone.files.has(name);
		}
	},
}));
vi.mock("react-native", () => ({
	Alert: { alert: phone.alert },
	AppState: {
		addEventListener: (_: string, heard: (status: string) => void) => {
			phone.hearsFront.add(heard);
			return { remove: () => phone.hearsFront.delete(heard) };
		},
		get currentState() {
			return phone.inFront ? "active" : "background";
		},
	},
	Linking: { openURL: phone.openURL },
	Platform: {
		get OS() {
			return phone.os;
		},
	},
}));
vi.mock("expo-notifications", () => ({
	dismissNotificationAsync: (id: string) => {
		delete phone.tray[id];
		return Promise.resolve();
	},
	getPresentedNotificationsAsync: () =>
		Promise.resolve(
			Object.entries(phone.tray).map(([identifier, data]) => ({
				request: { content: { data }, identifier },
			}))
		),
}));
vi.mock("@/modules/chat-push", () => ({
	clearReplyNotices: (clientIds: string[]) => {
		for (const clientId of clientIds) {
			phone.replyNotices.delete(clientId);
		}
	},
	dropReplies: (clientIds: string[]) => {
		for (const clientId of clientIds) {
			phone.replies.delete(clientId);
		}
	},
	onReplyEnded: (then: () => void) => {
		phone.replyEnds.add(then);
		return () => phone.replyEnds.delete(then);
	},
	repliesLeftBy: (owner: string) => {
		for (const reply of [...phone.replies.values()]) {
			if (reply.owner !== owner) {
				phone.replies.delete(reply.clientId);
			}
		}
		return [...phone.replies.values()];
	},
	setOpenChat: () => undefined,
	showsMessages: () => false,
	wipeReplies: () => {
		phone.replies.clear();
		phone.replyNotices.clear();
	},
}));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn() }));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));
vi.mock("expo-router/react-navigation", () => ({
	useIsFocused: () => !phone.covered,
}));
vi.mock("@/lib/navigation-gate", () => ({
	sendRoute: ({ href }: { href: unknown }) => phone.routes.push(href),
	useNavigationHeld: () => phone.locked,
}));
vi.mock("expo-router", async () => {
	const { useEffect } = await import("react");
	return {
		useFocusEffect: (cameToFront: () => void) => {
			// biome-ignore lint/plugin/no-unreasoned-effect: only as it mounts, since the last to is the one in front.
			useEffect(cameToFront, []);
		},
		useNavigation: () => ({
			addListener: (_event: "focus", then: () => void) => {
				phone.refocus.add(then);
				return () => phone.refocus.delete(then);
			},
			getParent: () => ({
				canGoBack: () => !phone.startedHere,
				goBack: () => phone.went.push("closed the sheet"),
			}),
			isFocused: () => !phone.covered,
		}),
		usePathname: () => phone.pathname,
		useRoute: () => ({ key: ROUTE }),
		useRouter: () => ({
			back: () => phone.went.push("back"),
			canGoBack: () => !phone.startedHere,
			dismissTo: (href: unknown, options?: { withAnchor?: boolean }) => {
				phone.dismissed.push({ href, ...options });
				phone.went.push(href);
			},
			push: (
				href: string | { params?: object; pathname: string },
				options?: { withAnchor?: boolean }
			) => {
				phone.pushed.push({ href, ...options });
				phone.went.push(typeof href === "string" ? href : href.pathname);
				phone.params = typeof href === "string" ? undefined : href.params;
			},
		}),
	};
});
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: phone.capture }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/lib/haptics", () => ({ tap: phone.tap }));
vi.mock("@/lib/announce", () => ({
	announce: phone.announce,
	announceAfterHelp: phone.announceAfterHelp,
}));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => !server.online && phone.notices === "all",
	useConnected: () =>
		phone.notices === "nothing" ||
		(server.online && phone.notices !== "not connected"),
	useReach: () =>
		!server.online && phone.notices === "all" ? "offline" : "reachable",
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	MINUTE_MS: 60_000,
	useQueryNow: () => phone.minute,
}));
vi.mock("@/lib/keyboard/use-keyboard-shown", () => ({
	useKeyboardShown: () => phone.keyboard,
}));
vi.mock("@/lib/day-clock", () => ({ useLocalNow: () => NOW }));
vi.unmock("@/features/chat/cache/chat-db");
vi.unmock("@/features/chat/push/credential");
vi.mock("expo-crypto", () => ({
	getRandomBytes: (size: number) =>
		globalThis.crypto.getRandomValues(new Uint8Array(size)),
	randomUUID: () => globalThis.crypto.randomUUID(),
}));
vi.mock("@sentry/react-native", () => ({ captureMessage: phone.report }));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: phone.who }) }));
vi.mock("@/store/store", async () => {
	const { createAccountFlagsSlice } = await import(
		"@/store/account-flags-slice"
	);
	const now = () => ({ ...slice, accountFlags: phone.flags });
	const slice = createAccountFlagsSlice((update) => {
		phone.flags = update(now()).accountFlags ?? phone.flags;
	});
	return { useAppStore: (pick: (state: object) => unknown) => pick(now()) };
});
vi.mock("@/lib/chat-v1", () => ({ CHAT_V1: true }));
vi.mock("../mounted", () => ({ CHAT_V1_MOUNTED: true }));

/** Time goes by on the phone and the server, which share a clock. */
export const pass = (ms: number) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

/** Lets everything on its way land: nothing here waits for a clock. */
export const settle = () =>
	act(() => new Promise<void>((resolve) => setImmediate(resolve)));

/**
 * Starts the app for this person, signed out (null), or where Clerk can't say (undefined). Files
 * and keys are as the last run left them.
 */
export async function launch(userId: string | null | undefined) {
	vi.resetModules();
	phone.who = userId;
	// What the last run had open closed with it.
	phone.connections.clear();
	phone.replyEnds.clear();
	const { useChatLocalData } = await import("../cache/use-chat-local-data");
	const { useCatchUp } = await import("../cache/use-catch-up");
	const { useOutbox } = await import("../outbox/use-outbox");
	const { useReadPoints } = await import("../outbox/use-read-points");
	const { useChatList } = await import("../list/use-chat-list");
	const { useWhatsNew } = await import("../intro/use-intro");
	const { useArchived } = await import("../list/use-archived");
	const { useRequest } = await import("../requests/use-request");
	const { useWaiting } = await import("../waiting/use-waiting");
	const { useRating } = await import("../rating/use-rating");
	const { useReport } = await import("../report/use-report");
	const { usePrimer } = await import("../asking/use-primer");
	const { useXolacer } = await import("../asking/use-xolacer");
	const { useRoster } = await import("../asking/use-roster");
	const { useThread } = await import("../thread/use-thread");
	const { useOnlyHere } = await import("../outbox/use-only-here");
	const { useSavedChats, useSavedChatsOpen, useSavedHost } = await import(
		"../saved/use-saved-chats"
	);
	const { useReopen, useSavedPlace } = await import("../saved/place");
	const { usePreviewCredential } = await import(
		"../push/use-preview-credential"
	);
	const { useReplies } = await import("../push/use-replies");
	const { registerPhone, unregisterPhone } = await import(
		"@/lib/push-registration"
	);

	const root = renderHook(useChatLocalData, userId);
	onTestFinished(root.unmount);
	const mountHost = () =>
		renderHook(() => {
			useCatchUp();
			useOutbox();
			useReadPoints();
			useReopen();
			usePreviewCredential();
			useReplies();
		}, null);
	let host = userId ? mountHost() : null;
	onTestFinished(() => host?.unmount());
	await settle();
	const mounted = async <R>(hook: () => R) => {
		const screen = renderHook(hook, null);
		onTestFinished(screen.unmount);
		await settle();
		return screen;
	};
	return {
		/** The message that Xolace can't be reached, and what opens from it. */
		cantReach: async () => {
			const gate = await mounted(useSavedChats);
			return {
				offers: gate.result,
				open: async (id: string) => {
					await mounted(useSavedHost);
					return mounted(() => {
						useSavedPlace({ conversationId: id });
						return useThread(id, { saved: true });
					});
				},
				openList: async () => {
					await mounted(useSavedHost);
					return mounted(() => {
						useSavedPlace({});
						return useChatList({ saved: true });
					});
				},
			};
		},
		/** Xolace can be reached again: Convex sends what it held, and the screens hear. */
		comesBack: async (...screens: Array<{ rerender: (p: null) => void }>) => {
			server.online = true;
			phone.notices = "all";
			for (const go of server.waiting.splice(0)) {
				go();
			}
			for (const screen of [host, ...screens]) {
				screen?.rerender(null);
			}
			toWatchers();
			await settle();
		},
		connect: async () => (await mounted(() => useChatList())).result().state,
		/** The app moves on by itself to this path. */
		goes: async (pathname: string) => {
			phone.pathname = pathname;
			host?.rerender(null);
			await settle();
		},
		/** The archived chats, for as long as they stay there. */
		inArchived: () => mounted(useArchived),
		/** Connect, for as long as they stay there. */
		inConnect: () => mounted(() => useChatList()),
		/** The Xolacers they could ask. */
		inRoster: () => mounted(() => useRoster({})),
		/** The intro, opened again from the list's menu. */
		inWhatsNew: () => mounted(useWhatsNew),
		/** Whether the routes of the saved chats are open. */
		linksOpen: async () => (await mounted(useSavedChatsOpen)).result(),
		/** What the question before a sign-out goes by. */
		onlyHere: async () => (await mounted(useOnlyHere)).result(),
		open: (id: string, how: { covered?: boolean; reopened?: boolean } = {}) =>
			mounted(() => useThread(id, how)),
		/** What they read before their first ask, over a Xolacer's page. */
		openPrimer: (profileId: string, stepId?: string) =>
			mounted(() => usePrimer({ profileId, stepId })),
		/** The stars for a chat's Xolacer. */
		openRating: (id: string, roseItself = false) =>
			mounted(() => useRating(id, { roseItself })),
		/** The report sheet, opened on a message, someone in a chat, a request or a Xolacer's page. */
		openReport: (about: ReportRoute) => mounted(() => useReport(about)),
		/** A request's card. */
		openRequest: (id: string) => mounted(() => useRequest(id)),
		/** What a request of theirs in the strip opens. */
		openWaiting: (id: string) => mounted(() => useWaiting(id)),
		/** A Xolacer's page. */
		openXolacer: (profileId: string, stepId?: string, writing?: string) =>
			mounted(() => useXolacer({ profileId, stepId, writing })),
		/** They leave Xolace for another app, or come back to it. */
		putInFront: async (inFront: boolean) => {
			phone.inFront = inFront;
			act(() => {
				for (const heard of [...phone.hearsFront]) {
					heard(inFront ? "active" : "background");
				}
			});
			await settle();
		},
		/** The phone registers for pushes, as it does at each start. */
		registers: async (pushToken = "token") => {
			await act(() =>
				registerPhone(
					vi.fn(() => {
						server.credentials[pushToken] ??= "";
						return Promise.resolve(null);
					}) as unknown as Parameters<typeof registerPhone>[0],
					{ pushToken }
				)
			);
			await settle();
		},
		/** The server has taken a new session's token: the root gate mounts everything anew. */
		reopened: async (first = "/today") => {
			host?.unmount();
			phone.pathname = "/";
			host = mountHost();
			await settle();
			// The first screen goes there with `dismissTo`, which takes away what opened before.
			phone.routes = [];
			phone.pathname = first;
			host.rerender(null);
			await settle();
		},
		/** Its push code is done with a reply, sent or not. */
		replyEnds: async () => {
			act(() => {
				for (const heard of [...phone.replyEnds]) {
					heard();
				}
			});
			await settle();
		},
		signedInAs: async (next: string | null | undefined) => {
			phone.who = next;
			root.rerender(next);
			await settle();
		},
		/** They log out: Clerk forgets them at once, and asks its server after that. */
		signsOut: async (clerk: () => Promise<unknown>) => {
			const { clearingWidget } = await import("@/lib/widgets/widget-store");
			// The widget is cleared first, by modules that load as they are needed.
			await act(
				() =>
					new Promise<void>((asked) => {
						clearingWidget(() => {
							asked();
							return clerk();
						})().catch(() => undefined);
					})
			);
			await settle();
			root.rerender(undefined);
			await settle();
		},
		/** They turn notifications off, or log out. */
		unregisters: async (pushToken = "token") => {
			await act(() =>
				unregisterPhone(
					vi.fn(() => {
						server.credentials[pushToken] = undefined;
						return Promise.resolve(null);
					}) as unknown as Parameters<typeof unregisterPhone>[0],
					pushToken
				)
			);
			await settle();
		},
		/** The server's news reaches what is mounted. */
		update: async () => {
			host?.rerender(null);
			toWatchers();
			await settle();
		},
	};
}
const toWatchers = () => {
	for (const heard of [...server.watching]) {
		heard();
	}
};
export type App = Awaited<ReturnType<typeof launch>>;

export async function textsIn(app: App, id: string) {
	const thread = await app.open(id);
	const { state } = thread.result();
	thread.unmount();
	return state.phase === "ready"
		? state.rows.flatMap((row) => (row.kind === "message" ? [row.text] : []))
		: state.phase;
}
export const namesIn = async (app: App) => {
	const state = await app.connect();
	return state.phase === "ready"
		? state.rows.map((row) => row.name)
		: state.phase;
};

export const chat = (id: string, name: string, ...texts: string[]): Chat => ({
	items: texts.map((text, n) => message(n + 1, false, text)).reverse(),
	thread: {
		...THREAD,
		conversationId: id as typeof THREAD.conversationId,
		counterpart: { nameShown: name },
	},
});

/** Someone else writes: the chat's newest item, and its `revision`, move on. */
export function arrives(id: string, text: string) {
	const { items, thread } = server.chats[id] ?? chat(id, id);
	server.chats[id] = {
		items: [message(items.length + 1, false, text), ...items],
		thread: { ...thread, revision: thread.revision + 1 },
	};
}

export const ME = "user_me";
/** The key of whichever screen is open. */
export const ROUTE = "route-1";
export const SOMEONE_ELSE = "user_else";

/** They open Connect and River's chat, then close the app. */
export async function openedRiver() {
	const app = await launch(ME);
	await app.connect();
	await textsIn(app, "river");
	return app;
}

// The next file shares this worker's modules, and would get those that hold this phone's mocks.
afterAll(() => {
	vi.resetModules();
});

beforeEach(() => {
	vi.resetAllMocks();
	vi.useFakeTimers({
		now: NOW,
		toFake: ["Date", "performance", "setTimeout", "clearTimeout"],
	});
	onTestFinished(() => {
		vi.useRealTimers();
	});
	phone.files.clear();
	phone.secure.clear();
	phone.accessible = undefined;
	phone.acted = [];
	phone.connections.clear();
	phone.keepsFiles = false;
	phone.keyWaits = null;
	phone.notices = "all";
	phone.deletes = null;
	phone.opening = null;
	phone.secureLocked = false;
	phone.flags = { [ME]: ["askPrimerSeen"] };
	phone.refocus.clear();
	phone.replies.clear();
	phone.replyNotices.clear();
	phone.replyEnds.clear();
	phone.startedHere = false;
	phone.tray = {};
	phone.went = [];
	phone.dismissed = [];
	phone.pushed = [];
	phone.sqlcipher = true;
	phone.os = "ios";
	phone.pathname = "/";
	phone.routes = [];
	phone.writes = null;
	phone.minute = 0;
	phone.covered = false;
	phone.inFront = true;
	phone.locked = false;
	phone.accept.mockImplementation(
		mutate((args: { requestId: string }) => {
			answered(args);
			return "river";
		})
	);
	phone.ask.mockImplementation(inOneGo(askedFor));
	phone.issue.mockImplementation(inOneGo(issued));
	phone.rate.mockImplementation(inOneGo(rated));
	phone.tell.mockImplementation(inOneGo(told));
	phone.decline.mockImplementation(
		mutate((args: { requestId: string }) => {
			answered(args);
			return null;
		})
	);
	phone.edit.mockImplementation(mutate(change));
	phone.markRead.mockImplementation(mutate(() => null));
	phone.send.mockImplementation(mutate(take));
	server.credentials = {};
	server.age = "adult";
	server.archived = [];
	server.banned = false;
	server.clockAhead = 0;
	server.decides = "released";
	server.changed = [];
	server.refuseAnswer = undefined;
	server.refuseAsk = undefined;
	server.refuseBlock = undefined;
	server.refuseRating = undefined;
	server.refuseReport = undefined;
	server.reports = [];
	server.blockedThem = false;
	server.ratings = {};
	phone.keyboard = false;
	server.xolacers = { ash: ASH };
	server.requests = [];
	server.requestsLate = false;
	server.requestsSaid = undefined;
	server.fromMe = { answered: [], outgoing: [] };
	server.refuseEdit = undefined;
	server.moreArchived = false;
	server.given = [];
	server.optimistic = [];
	server.stateAnswer = undefined;
	server.introFails = false;
	server.threadFails = false;
	server.watching.clear();
	server.introLate = false;
	server.lateMinute = undefined;
	server.losesAnswers = false;
	server.refuse = undefined;
	server.marked = [];
	server.unread = {};
	server.waiting = [];
	server.watched = [];
	server.asked = [];
	server.held = null;
	server.intro = { hadOldChats: false, seen: true };
	server.live = true;
	server.online = true;
	server.statusHeld = false;
	server.chats = {
		ash: chat("ash", "Ash", "Morning."),
		river: chat("river", "River", "Hi.", "Now is good."),
	};
});

/** What the next person to hold the phone could find: the database, or a key to one. */
export const leftBehind = () => [...phone.files.keys(), ...phone.secure.keys()];

/** The app closes, and opens where nothing can be reached. */
export async function offlineAs(userId?: string) {
	server.online = false;
	return await launch(userId);
}
export { phone, server };
