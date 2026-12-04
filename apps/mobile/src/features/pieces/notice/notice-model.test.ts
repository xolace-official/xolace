import { describe, expect, it } from "vitest";
import { nextNotice, noticeOf, type Unseen } from "./notice-model";

const ready = (id: string, title = `Piece ${id}`): Unseen => ({
	_id: id,
	state: "ready",
	title,
});
const failed = (id: string, released = 100): Unseen => ({
	_id: id,
	released,
	state: "failed",
});

describe("nextNotice", () => {
	it("announces nothing on the first load: those were told by push, or before", () => {
		const next = nextNotice(null, [ready("a")], "listen");
		expect(next.arrived).toBeNull();
		expect(next.known).toEqual(new Set(["a"]));
	});

	it("waits while the pieces are still loading", () => {
		expect(nextNotice(null, undefined, "listen")).toEqual({
			arrived: null,
			known: null,
		});
	});

	it("announces a piece that settles while the maker is elsewhere in the app", () => {
		const next = nextNotice(new Set(["a"]), [ready("b"), ready("a")], "listen");
		expect(next.arrived).toEqual(ready("b"));
		expect(next.known).toEqual(new Set(["a", "b"]));
	});

	it("announces only the newest when two settle at once", () => {
		const next = nextNotice(new Set(), [ready("c"), failed("b")], "listen");
		expect(next.arrived).toEqual(ready("c"));
		expect(next.known).toEqual(new Set(["b", "c"]));
	});

	it("never announces one that settled while away, even later", () => {
		const away = nextNotice(new Set(), [ready("b")], "away");
		expect(away.arrived).toBeNull();
		const back = nextNotice(away.known, [ready("b")], "listen");
		expect(back.arrived).toBeNull();
	});

	it("holds one that settles under a sheet, and announces it once the sheet goes", () => {
		const held = nextNotice(new Set(["a"]), [ready("b"), ready("a")], "hold");
		expect(held.arrived).toBeNull();
		const back = nextNotice(held.known, [ready("b"), ready("a")], "listen");
		expect(back.arrived).toEqual(ready("b"));
	});

	it("still takes in the first load under a sheet: those were told before", () => {
		const held = nextNotice(null, [ready("a")], "hold");
		expect(held.known).toEqual(new Set(["a"]));
		expect(nextNotice(held.known, [ready("a")], "listen").arrived).toBeNull();
	});

	it("keeps the same set when nothing new came, so a render can compare it", () => {
		const known = new Set(["a"]);
		expect(nextNotice(known, [ready("a")], "listen").known).toBe(known);
		expect(nextNotice(known, [], "listen").known).toBe(known);
	});
});

describe("noticeOf", () => {
	it("shows a ready piece by its title, and that it's ready to hear", () => {
		expect(noticeOf(ready("a", "Rain on the window"))).toEqual({
			caption: "Your piece is ready · Listen",
			content: "Rain on the window",
		});
	});

	it("shows a failed piece by the failure line and the credits it gave back", () => {
		expect(noticeOf(failed("a", 1200))).toEqual({
			caption: "Your 1,200 credits are back",
			content: "Your piece didn't come through",
		});
	});
});
