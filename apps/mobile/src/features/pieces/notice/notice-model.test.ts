import { describe, expect, it } from "vitest";
import { nextNotice, type Unseen } from "./notice-model";

const ready = (id: string, title = `Piece ${id}`): Unseen => ({
	_id: id,
	state: "ready",
	title,
});

describe("nextNotice", () => {
	it("announces nothing on the first load: those were told by push, or before", () => {
		const next = nextNotice(null, [ready("a")], "listen");
		expect(next.arrived).toBeNull();
		expect(next.known).toEqual(new Set(["a"]));
	});

	it("announces a piece that settles while the maker is elsewhere in the app", () => {
		const next = nextNotice(new Set(["a"]), [ready("b"), ready("a")], "listen");
		expect(next.arrived).toEqual(ready("b"));
		expect(next.known).toEqual(new Set(["a", "b"]));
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
});
