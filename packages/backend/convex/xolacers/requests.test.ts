// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	becomeXolacer,
	expectCode,
	requestedPair,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => {
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => vi.unstubAllEnvs();
});

describe("accepting a request", () => {
	it("opens one conversation for both, starting with who accepted", async () => {
		const { requestId, seeker, xolacer } = await requestedPair();
		expect(await seeker.t.query(api.chat.reads.inbox, {})).toEqual([]);

		const conversationId = await xolacer.t.mutation(
			api.xolacers.requests.accept,
			{ requestId }
		);

		const row = { conversationId, kind: "xolacer_chat", status: "open" };
		const accepted = { event: { kind: "accepted" }, type: "event" };
		expect(await seeker.t.query(api.chat.reads.inbox, {})).toMatchObject([
			{
				...row,
				counterpart: { nameShown: "River" },
				lastItem: { ...accepted, mine: false },
			},
		]);
		expect(await xolacer.t.query(api.chat.reads.inbox, {})).toMatchObject([
			{
				...row,
				counterpart: { nameShown: "Camper AB12" },
				lastItem: { ...accepted, mine: true },
			},
		]);
	});

	it("is only for the Xolacer who was asked, and only once", async () => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		const wren = await asNewUser(3, root);
		await becomeXolacer(wren);
		const acceptAs = (who: SeededUser) => () =>
			who.t.mutation(api.xolacers.requests.accept, { requestId });

		await expectCode(acceptAs(seeker), "chat_request_gone");
		await expectCode(acceptAs(wren), "chat_request_gone");
		await acceptAs(xolacer)();
		await expectCode(acceptAs(xolacer), "chat_request_gone");

		expect(await seeker.t.query(api.chat.reads.inbox, {})).toHaveLength(1);
		expect(await wren.t.query(api.chat.reads.inbox, {})).toEqual([]);
	});

	it("is only for an adult: a minor is refused and nothing opens", async () => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		await xolacer.t.mutation(api.age.declarations.declare, {
			dateOfBirth: "2012-05-01",
			platform: "ios",
			promptVersion: "xolacer_chat.v1",
			surface: "xolacer_chat",
		});

		await expectCode(
			() => xolacer.t.mutation(api.xolacers.requests.accept, { requestId }),
			"age_restricted"
		);

		expect(await seeker.t.query(api.chat.reads.inbox, {})).toEqual([]);
		const after = await root.run(async (ctx) => ({
			conversations: await ctx.db.query("chat_conversations").collect(),
			request: await ctx.db.get("xolacer_conversations", requestId),
		}));
		expect(after).toMatchObject({
			conversations: [],
			request: { status: "requested" },
		});
	});
});
