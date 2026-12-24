import batchWorkerTest from "@convex-dev/batch-worker/test";
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import type { AnchorAnswer } from "./anchors";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));

vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	let started = 0;
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			started += 1;
			return Promise.resolve(`wf_${started}` as never);
		};
	}
	return { ...real, WorkflowManager };
});

const model = vi.hoisted(() => ({ asked: [] as string[], reply: "" }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (request: { messages: { content: string }[] }) => {
				model.asked.push(request.messages.map((m) => m.content).join("\n"));
				return Promise.resolve({
					content: [{ text: model.reply, type: "text" }],
					id: "msg_1",
					usage: { input_tokens: 1200, output_tokens: 300 },
				});
			},
		},
	}),
}));

const MINUTE = 60_000;
const NOTHING = '{"items":[]}';

const WALK = {
	importance: "medium",
	origin: "stated",
	quote: "I went for a walk round the block and it really helped",
	session: 1,
	text: "A walk round the block helps them when work gets loud.",
	tool: {
		how_to_tell: "you come back calmer",
		name: "your walk round the block",
		steps: ["Step outside", "Walk once round the block"],
		when_to_use: "when work gets loud",
	},
	type: "tool",
};

const CALL_WORDS = "Calling my sister Ama on the way home";
const CALL = {
	importance: "medium",
	origin: "stated",
	quote: "Calling my sister Ama",
	session: 1,
	text: "Calling their sister Ama helps them come down after a hard day.",
	tool: {
		how_to_tell: "you feel less alone",
		name: "calling your sister Ama",
		steps: ["Call Ama on the way home"],
		when_to_use: "after a hard day",
	},
	type: "tool",
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	model.asked = [];
	model.reply = NOTHING;
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

async function finished(
	mirrorText: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText,
		rawInput: mirrorText,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {});
	return sessionId;
}

async function told(
	proposed: Record<string, unknown>
): Promise<Id<"memory_items">> {
	model.reply = JSON.stringify({ items: [proposed] });
	const sessionId = await finished(String(proposed.quote));
	await user.root.mutation(internal.memory.items.enqueueExtraction, {
		sessionId,
	});
	await settle();
	model.reply = NOTHING;
	vi.advanceTimersByTime(MINUTE);
	const tool = (await items()).find((i) => i.text === proposed.text);
	if (!tool) {
		throw new Error("the tool was not kept");
	}
	return tool._id;
}

const items = () =>
	user.root.run((ctx) => ctx.db.query("memory_items").collect());

const cardFor = (
	sessionId: Id<"sessions">,
	fields: Partial<Doc<"follow_up_cards">> = {}
) =>
	user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "shown",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
			...fields,
		})
	);

async function answer(
	cardId: Id<"follow_up_cards">,
	response: Doc<"follow_up_cards">["userResponse"] & string,
	anchorAnswer?: AnchorAnswer
) {
	vi.advanceTimersByTime(MINUTE);
	await user.t.mutation(api.followUps.resolveCard, {
		cardId,
		response,
		...(anchorAnswer ? { anchorAnswer } : {}),
	});
	await settle();
}

const helped = (
	cardId: Id<"follow_up_cards">,
	given: AnchorAnswer,
	as: SeededUser = user
) => as.t.query(api.followUps.whatHelped.get, { answer: given, cardId });

const choices = async (cardId: Id<"follow_up_cards">, given: AnchorAnswer) =>
	(await helped(cardId, given))?.tools.map((t) => t.name);

const pick = (
	cardId: Id<"follow_up_cards">,
	toolId: Id<"memory_items">,
	as: SeededUser = user
) => as.t.mutation(api.followUps.whatHelped.pick, { cardId, toolId });

async function tell(cardId: Id<"follow_up_cards">, text: string) {
	const sent = await user.t.mutation(api.followUps.whatHelped.tell, {
		cardId,
		shareRequested: false,
		text,
	});
	await settle();
	return sent;
}

const card = (cardId: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

const outcomes = () =>
	user.root.run((ctx) => ctx.db.query("memory_outcome_events").collect());

const weightOf = async (id: Id<"memory_items">) =>
	(await user.root.run((ctx) => ctx.db.get("memory_items", id)))?.importance;

const onScreen = async () =>
	(await user.t.query(api.memory.remember.list, {})).items.map((i) => i.text);

const memoryOff = async () => {
	await user.t.mutation(api.preferences.update, {
		personalMemoryEnabled: false,
	});
	await settle();
};

describe("What helped?'s choices", () => {
	it("are nothing for an acute check-in, a crisis session, memory off, or someone else", async () => {
		await told(WALK);
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const ordinary = await cardFor(await finished("It was a lot."));
		expect(await choices(ordinary, "lighter")).toEqual([
			"your walk round the block",
		]);

		expect(await helped(acute, "lighter")).toBeNull();
		expect(await helped(crisis, "lighter")).toBeNull();
		expect(
			await helped(ordinary, "lighter", await asNewUser(2, user.root))
		).toBeNull();
		await memoryOff();
		expect(await helped(ordinary, "lighter")).toBeNull();
	});
});

describe("a pick", () => {
	it("is refused before a good answer, on an acute or crisis check-in, and with memory off", async () => {
		const walk = await told(WALK);
		const unanswered = await cardFor(await finished("Work got loud."));
		const heavier = await cardFor(await finished("Work got loud."));
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const ordinary = await cardFor(await finished("Work got loud."));
		await answer(heavier, "heavier", "heavier");
		for (const cardId of [acute, crisis, ordinary]) {
			await answer(cardId, "lighter", "lighter");
		}

		for (const cardId of [unanswered, heavier, acute, crisis]) {
			expect(await pick(cardId, walk)).toBe("refused");
		}
		await memoryOff();
		expect(await pick(ordinary, walk)).toBe("refused");
		expect(await outcomes()).toEqual([]);
	});

	it("is refused for someone else's check-in, someone else's tool, a guess, or on a tool check-in", async () => {
		const walk = await told(WALK);
		const mine = await cardFor(await finished("Work got loud."));
		await answer(mine, "lighter", "lighter");
		const other = await asNewUser(2, user.root);
		const theirs = await other.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: other.profileId,
				importance: 0.9,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Swimming helps them.",
				tool: { name: "your swim", steps: [], whenToUse: "always" },
				type: "tool",
				version: 1,
			})
		);
		const guess = await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				importance: 0.9,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "inferred",
				sightings: 1,
				source: { kind: "user" },
				status: "suggested",
				text: "Music seems to help them.",
				tool: { name: "your music", steps: [], whenToUse: "always" },
				type: "tool",
				version: 1,
			})
		);
		const toolCheckIn = await cardFor(await finished("Work got loud."), {
			anchorItemId: walk,
			anchorKind: "tool",
			anchorQuestion: "Did your walk round the block help?",
		});
		await answer(toolCheckIn, "lighter", "helped");
		const credited = await outcomes();

		expect(await pick(mine, walk, other)).toBe("refused");
		expect(await pick(mine, theirs)).toBe("refused");
		expect(await pick(mine, guess)).toBe("refused");
		expect(await pick(toolCheckIn, walk)).toBe("refused");
		expect((await card(mine))?.helpedPick).toBeUndefined();
		expect(await outcomes()).toEqual(credited);
	});
});

describe("their own words", () => {
	it("reach extraction as told words, and a tool they name is kept as stated", async () => {
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		model.reply = JSON.stringify({ items: [CALL] });

		expect(await tell(cardId, `  ${CALL_WORDS}  `)).toBe("learning");

		expect(model.asked.at(-1)).toContain(CALL_WORDS);
		expect(model.asked.at(-1)).toContain('asked "What helped?"');
		const kept = (await items()).find((i) => i.text === CALL.text);
		expect(kept).toMatchObject({
			origin: "stated",
			quote: "Calling my sister Ama",
			tool: { name: "calling your sister Ama" },
			type: "tool",
		});
		expect((await card(cardId))?.helpedNote?.kept).toEqual([kept?._id]);
		expect(await helped(cardId, "lighter")).toMatchObject({
			kept: { name: "calling your sister Ama" },
			told: true,
		});
		expect(await onScreen()).toContain(CALL.text);
		const response = await user.t.query(api.followUpResponses.getForCard, {
			cardId,
		});
		expect(response?.reflectionText).toBe(CALL_WORDS);
	});

	it("never reach memory from an acute check-in, a crisis session, an elevated Talk, or with memory off", async () => {
		const acute = await cardFor(await finished("It was a lot."), {
			tier: "acute",
		});
		const crisis = await cardFor(
			await finished("It was a lot.", { safeguardLevel: "crisis" })
		);
		const elevated = await cardFor(
			await finished("It was a lot.", {
				entryType: "talk",
				safeguardLevel: "elevated",
			})
		);
		const ordinary = await cardFor(await finished("Work got loud."));
		for (const cardId of [acute, crisis, elevated, ordinary]) {
			await answer(cardId, "lighter", "lighter");
		}
		model.asked = [];
		model.reply = JSON.stringify({ items: [CALL] });

		for (const cardId of [acute, crisis, elevated]) {
			expect(await tell(cardId, CALL_WORDS)).toBe("saved");
			expect((await card(cardId))?.helpedNote).toBeUndefined();
		}
		expect(model.asked).toEqual([]);
		await memoryOff();
		expect(await tell(ordinary, CALL_WORDS)).toBe("saved");
		expect((await card(ordinary))?.helpedNote).toBeUndefined();
		expect(model.asked).toEqual([]);
		expect((await items()).some((i) => i.text === CALL.text)).toBe(false);
	});

	it("are someone's own: no one else may send them or undo what they kept", async () => {
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		model.reply = JSON.stringify({ items: [CALL] });
		await tell(cardId, CALL_WORDS);
		const other = await asNewUser(2, user.root);

		expect(
			await other.t.mutation(api.followUps.whatHelped.forgetTold, { cardId })
		).toBe("gone");
		expect(
			await other.t.mutation(api.followUps.whatHelped.tell, {
				cardId,
				shareRequested: false,
				text: "mine now",
			})
		).toBe("refused");
		expect(await onScreen()).toContain(CALL.text);
	});
});

describe("Undo on I'll remember that…", () => {
	it("forgets exactly what their words kept: it leaves What Xolace remembers", async () => {
		const walk = await told(WALK);
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		model.reply = JSON.stringify({ items: [CALL] });
		await tell(cardId, CALL_WORDS);
		expect(await onScreen()).toContain(CALL.text);

		expect(
			await user.t.mutation(api.followUps.whatHelped.forgetTold, { cardId })
		).toBe("forgotten");

		const screen = await onScreen();
		expect(screen).not.toContain(CALL.text);
		expect(screen).toContain(WALK.text);
		expect((await helped(cardId, "lighter"))?.kept).toBeUndefined();
		expect(await weightOf(walk)).toBeDefined();
		expect(
			await user.t.mutation(api.followUps.whatHelped.forgetTold, { cardId })
		).toBe("gone");
	});
});

describe("turning memory off", () => {
	it("clears the pick and what their words kept from the check-in", async () => {
		const walk = await told(WALK);
		const cardId = await cardFor(await finished("Work got loud."));
		await answer(cardId, "lighter", "lighter");
		await pick(cardId, walk);
		model.reply = JSON.stringify({ items: [CALL] });
		await tell(cardId, CALL_WORDS);
		await user.t.mutation(api.followUps.whatHelped.undoPick, { cardId });
		await pick(cardId, walk);
		expect((await card(cardId))?.helpedPick).toBeDefined();
		expect((await card(cardId))?.helpedPickUndone).toBeDefined();
		expect((await card(cardId))?.helpedNote).toBeDefined();

		await memoryOff();

		const after = await card(cardId);
		expect(after).toMatchObject({ _id: cardId, status: "resolved" });
		expect(after?.helpedPick).toBeUndefined();
		expect(after?.helpedPickUndone).toBeUndefined();
		expect(after?.helpedNote).toBeUndefined();
	});
});
