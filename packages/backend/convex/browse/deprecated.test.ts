// @vitest-environment edge-runtime
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asUnauthed } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

const NOT_AUTHENTICATED = /not_authenticated/;

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../ai/paths/audioTracks", () => ({
	r2: { getUrl: async (key: string) => `https://r2.test/${key}` },
}));
afterEach(() => vi.restoreAllMocks());

describe("the old browse paths", () => {
	it("refuse a signed-out caller at every path", async () => {
		const t = asUnauthed();
		const slug = { slug: "sleep" };
		const page = {
			family: "support" as const,
			paginationOpts: { cursor: null, numItems: 2 },
		};
		for (const call of [
			() => t.query(api.browse.getNewShelf, {}),
			() => t.query(api.browse.hub.getNewShelf, {}),
			() => t.query(api.browse.getFeatured, {}),
			() => t.query(api.browse.hub.getFeatured, {}),
			() => t.query(api.browse.listByFamily, page),
			() => t.query(api.browse.family.listByFamily, page),
			() => t.query(api.browse.getTopics, {}),
			() => t.query(api.browse.topics.getTopics, {}),
			() => t.query(api.browse.getTopic, slug),
			() => t.query(api.browse.topics.getTopic, slug),
			() => t.query(api.browse.getTopicTitle, slug),
		]) {
			await expect(call()).rejects.toThrow(NOT_AUTHENTICATED);
		}
	});
});
