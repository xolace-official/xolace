import { describe, expect, it } from "vitest";
import {
	type ConnectInputs,
	connectState,
	readsDirectory,
	routedFilter,
	routedSegment,
} from "./connect-model";
import {
	CONVERSATIONS,
	DIRECTORY,
	NOW,
	SEEKER,
	STREAM,
	XOLACER,
	XOLACER_UNPUBLISHED,
} from "./dev/fixtures";

const inputs = (over: Partial<ConnectInputs> = {}): ConnectInputs => ({
	conversations: CONVERSATIONS,
	directory: undefined,
	filter: null,
	now: NOW,
	picked: null,
	presentSnapshot: null,
	status: SEEKER,
	stream: STREAM,
	...over,
});
const ready = (over: Partial<ConnectInputs> = {}) => {
	const s = connectState(inputs(over));
	if (s.phase !== "ready") {
		throw new Error(`expected ready, got ${s.phase}`);
	}
	return s;
};

describe("connectState", () => {
	it("loads until both status and the list are in, then honours the kill switch", () => {
		expect(connectState(inputs({ status: undefined })).phase).toBe("loading");
		expect(connectState(inputs({ conversations: undefined })).phase).toBe(
			"loading"
		);
		expect(connectState(inputs({ status: { enabled: false } })).phase).toBe(
			"disabled"
		);
	});

	it("shows the setup banner only to a Xolacer who hasn't published", () => {
		expect(ready({ status: XOLACER_UNPUBLISHED }).setupBanner).toBe(true);
		expect(ready({ status: XOLACER }).setupBanner).toBe(false);
		expect(ready({ status: SEEKER }).setupBanner).toBe(false);
	});

	it("leaves the roster loading until the directory is read", () => {
		expect(ready().roster.cards).toBeUndefined();
		const roster = ready({ directory: DIRECTORY, filter: "grief" }).roster;
		expect(roster.cards?.map((c) => c.name)).toEqual(["Kojo"]);
		expect(roster.filter).toBe("grief");
	});

	it("lands on what was picked, else Chats once there are rows", () => {
		expect(ready().segment).toBe("chats");
		expect(ready({ picked: "xolacers" }).segment).toBe("xolacers");
		expect(ready({ conversations: [] }).segment).toBe("xolacers");
	});
});

describe("the routed params", () => {
	it("takes a specialty as the roster, filtered", () => {
		const route = { specialty: "grief" };
		expect(routedSegment(route)).toBe("xolacers");
		expect(routedFilter(route, "sleep")).toBe("grief");
	});

	it("clears a leftover filter when sent to Xolacers without one", () => {
		expect(routedFilter({ view: "xolacers" }, "sleep")).toBeNull();
	});
});

describe("readsDirectory", () => {
	it("reads only on the roster while chat is on", () => {
		expect(readsDirectory(SEEKER, "xolacers")).toBe(true);
		expect(readsDirectory(SEEKER, "chats")).toBe(false);
		expect(readsDirectory({ enabled: false }, "xolacers")).toBe(false);
		expect(readsDirectory(undefined, "xolacers")).toBe(false);
	});
});
