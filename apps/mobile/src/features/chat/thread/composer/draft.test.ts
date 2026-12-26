import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OWN, type Whose } from "../../outbox/drafts";
import { lastSend, leftInField, plainDraft, takenAt } from "./draft";
import { fieldWith, landed, swapTo } from "./swap";

describe("the field after a send", () => {
	const CLEARED = 10_000;
	const left = (sent: string, text: string, madeAt: number) =>
		leftInField({ clearedAt: CLEARED, sent }, { madeAt, text });

	it("keeps only what was typed since, when the change was made before the clear", () => {
		expect(left("Hello River", "Hello RiverI", CLEARED - 200)).toBe("I");
		expect(left("Hello River", "Hello River", CLEARED - 200)).toBe("");
	});

	it("does so for keys that arrive together", () => {
		expect(left("Hello", "Hello yo", CLEARED - 200)).toBe(" yo");
		expect(left("Hello", "Hello yo", CLEARED + 10)).toBe(" yo");
	});

	it("leaves a new word whole when it starts like the sent one", () => {
		expect(left("No", "Not", CLEARED + 300)).toBe("Not");
		expect(left("I", "In", CLEARED + 300)).toBe("In");
		expect(left("No", "Nothing", CLEARED + 300)).toBe("Nothing");
	});

	it("leaves the same message sent again alone, however soon", () => {
		expect(left("?", "?", CLEARED + 10)).toBe("?");
	});

	it("leaves text that doesn't hold the sent message alone", () => {
		expect(left("Hello River", "H", CLEARED - 200)).toBe("H");
	});

	it("still knows the sent text after a second tap on Send that took nothing", () => {
		const first = { clearedAt: CLEARED, sent: "Hello" };
		const last = lastSend(first, { clearedAt: CLEARED + 60, sent: "" });
		const late = { madeAt: CLEARED + 80, text: "HelloI" };
		expect(leftInField(last, late)).toBe("I");
	});
});

describe("taking a message out of the field", () => {
	const held = (...texts: string[]) =>
		texts.map((text, index) => ({ at: (index + 1) * 10, text }));

	it("sends what the field held when Send was pressed, and leaves the keys since", () => {
		const past = held("Hell", "Hello", "Helloy", "Helloyo");
		const { left, sent } = takenAt(past, 25);
		expect(sent).toBe("Hello");
		expect(left.at(-1)?.text).toBe("yo");
	});

	it("sends each message once when Send is pressed twice before either is heard", () => {
		const past = held("Hello", "Helloy", "Helloyo");
		const first = takenAt(past, 15);
		expect(takenAt(first.left, 16).sent).toBe("");
		const second = takenAt(first.left, 25);
		expect(second.sent).toBe("y");
		expect(second.left.at(-1)?.text).toBe("o");
	});

	it("leaves a new word whole when it starts like the sent one", () => {
		const { left } = takenAt(held("No"), 15);
		const next = takenAt([...left, { at: 20, text: "Not" }], 25);
		expect(next.sent).toBe("Not");
	});

	it("sends nothing from a field that was never typed in", () => {
		expect(takenAt([], 5)).toEqual({ left: [{ at: 5, text: "" }], sent: "" });
	});
});

describe("the plain field, where iOS puts its highlighted correction in as Send is let go", () => {
	beforeEach(() => vi.useFakeTimers({ now: 0 }));
	afterEach(() => vi.useRealTimers());

	/** A field holding `text`, 10 s in, and what each message went out as, in order. */
	const holding = (text: string, corrects = true) => {
		vi.advanceTimersByTime(10_000);
		const draft = plainDraft(corrects, { key: OWN, text: "" });
		const out: string[] = [];
		const type = (next: string, after = 0) =>
			draft.changed({ madeAt: performance.now() + after, text: next }).text;
		const press = (liftedAt = performance.now()) =>
			draft.takeOut(liftedAt).then((sent) => out.push(sent));
		type(text);
		return { out, press, type };
	};

	it("sends the corrected word and leaves nothing", async () => {
		const { out, press, type } = holding("I left becuase");
		press();
		await vi.advanceTimersByTimeAsync(31);
		expect(type("I left because", -21)).toBe("");
		await vi.advanceTimersByTimeAsync(19);
		expect(out).toEqual(["I left because"]);
	});

	it("leaves a key pressed after Send in the field, corrected word or not", async () => {
		const { out, press, type } = holding("Becuase");
		press();
		type("Because", 10);
		expect(type("Becausey", 45)).toBe("y");
		await vi.advanceTimersByTimeAsync(60);
		expect(out).toEqual(["Because"]);
	});

	it("goes by when the finger lifted, however late Send is heard", async () => {
		const { out, press, type } = holding("Hello");
		press(performance.now() - 300);
		expect(type("Helloy", -200)).toBe("y");
		await vi.advanceTimersByTimeAsync(0);
		expect(out).toEqual(["Hello"]);
	});

	it("sends once when Send is tapped twice during the wait", async () => {
		const { out, press, type } = holding("Becuase");
		press();
		press();
		expect(type("Because", 10)).toBe("");
		await vi.advanceTimersByTimeAsync(60);
		expect(out.filter(Boolean)).toEqual(["Because"]);
	});

	it("sends both messages, in order, when a second one is sent during the wait", async () => {
		const { out, press, type } = holding("Hello");
		press(performance.now() - 40);
		expect(type("Helloyuo", -5)).toBe("yuo");
		press();
		// The first message is still in the native field when the second one is corrected.
		expect(type("Helloyou", 10)).toBe("");
		await vi.advanceTimersByTimeAsync(60);
		expect(out).toEqual(["Hello", "you"]);
	});

	it.each([
		["the field had cleared", "y"],
		["it had not", "Helloy"],
	])(
		"keeps the message and a key pressed at once, when %s",
		async (_, heard) => {
			const { out, press, type } = holding("Hello");
			press();
			expect(type(heard, 20)).toBe("y");
			await vi.advanceTimersByTimeAsync(60);
			expect(out).toEqual(["Hello"]);
		}
	);

	it.each([
		["Becuase", "Because", true],
		["Untill", "Until", true],
		["I like it alot", "I like it a lot", true],
		["so do i", "so do I", true],
		["what is ot", "what is it", true],
		["No", "n", false],
		["u", "you", false],
		["how are u", "how are ", false],
		["Hi", "😀", false],
		["I left her", "I kept her", false],
	])("takes %j to %j for a correction: %s", async (typed, heard, corrected) => {
		const { out, press, type } = holding(typed);
		press();
		expect(type(heard, 20)).toBe(corrected ? "" : heard);
		await vi.advanceTimersByTimeAsync(60);
		expect(out).toEqual([corrected ? heard : typed]);
	});

	it("sends at once, and takes nothing for a correction, on a phone that makes none", async () => {
		const { out, press, type } = holding("Becuase", false);
		await press();
		expect(out).toEqual(["Becuase"]);
		expect(type("Becuasey", 20)).toBe("y");
	});
});

const A = "a" as Whose;

describe("a text shown in the plain field in place of another", () => {
	beforeEach(() => vi.useFakeTimers({ now: 0 }));
	afterEach(() => vi.useRealTimers());

	/**
	 * A field where their own words were `before` until, 10 s in, `after` was shown to edit. A change
	 * gives what the field holds then, and their own words if it was to those.
	 */
	const showing = (before: string, after: string) => {
		const draft = plainDraft(true, { key: OWN, text: before });
		vi.advanceTimersByTime(10_000);
		expect(draft.show(after, A, false)).toEqual({ key: A, text: after });
		const change = (text: string, later: number) => {
			const heard = draft.changed({
				madeAt: performance.now() + later,
				text,
			});
			return heard.late ? [heard.text, heard.late.text] : [heard.text];
		};
		return { change, draft };
	};

	it.each([
		["", "Call me", "k", "Call mek"],
		["Hello", "Call me", "Hellok", "Call mek"],
		["Hello", "", "Hellok", "k"],
		["Call me", "Call", "Call mek", "Callk"],
	])(
		"from %j to %j: a key that lands on the first, %j, goes after the second",
		(before, after, heard, held) => {
			expect(showing(before, after).change(heard, 60)).toEqual([held]);
		}
	);

	it("takes the keys that follow it too, and none of them twice", () => {
		const { change } = showing("Hello", "Call me");
		expect(change("Hellok", 50)).toEqual(["Call mek"]);
		expect(change("Hellokl", 80)).toEqual(["Call mekl"]);
		expect(change("Call meklm", 90)).toEqual(["Call meklm"]);
	});

	// Seen on iOS 18: the highlighted correction goes in 11 ms before Edit is heard, and is heard
	// 2 ms after.
	it.each([-11, 10])(
		"leaves a correction iOS makes as Edit is tapped (%i ms) to the words it was made in",
		(later) => {
			const { change } = showing("Hello teh", "Call me");
			expect(change("Hello the", later)).toEqual(["Call me", "Hello the"]);
			expect(change("Call me now", 200)).toEqual(["Call me now"]);
		}
	);

	it.each([
		["", "Call me", "Call m"],
		["Hello", "Call me", "Cal me"],
		["", "No", "N"],
		["", "k", ""],
		["Hi", "Ho", "H"],
		["Find me", "Call me", "Call m"],
	])(
		"from %j to %j: loses a letter to a delete at once, to %j",
		(before, after, heard) => {
			expect(showing(before, after).change(heard, 60)).toEqual([heard]);
		}
	);

	it("takes every change after it showed for what it is", () => {
		const { change } = showing("Hello", "Call me");
		for (const text of ["Call", "", "Hello", "Hellok"]) {
			expect(change(text, 200)).toEqual([text]);
		}
	});

	it("goes out as it is when nothing is changed", async () => {
		const { draft } = showing("Hello", "Call me");
		const sent = draft.takeOut(performance.now());
		await vi.advanceTimersByTimeAsync(60);
		expect(await sent).toBe("Call me");
	});

	describe("once an edit is sent, and their own words come back", () => {
		const returned = (own = "Hello") => {
			const { change, draft } = showing(own, "Call me");
			vi.advanceTimersByTime(1000);
			const sent = draft.takeOut(performance.now());
			return { change, draft, sent };
		};

		it("keeps a key pressed since, without what was sent", async () => {
			const { change, draft, sent } = returned();
			expect(change("Call mek", 5)).toEqual(["k"]);
			expect(draft.show("Hello", OWN, true).text).toBe("Hellok");
			expect(change("Call mekl", 45)).toEqual(["Hellokl"]);
			await vi.advanceTimersByTimeAsync(60);
			expect(await sent).toBe("Call me");
		});

		it.each(["Call mek", "k"])(
			"adds a key that lands as they show, heard as %j",
			(heard) => {
				const { change, draft } = returned();
				draft.show("Hello", OWN, true);
				expect(change(heard, 60)).toEqual(["Hellok"]);
			}
		);

		it("corrects the sent message, and not them", async () => {
			const { change, draft, sent } = returned();
			draft.show("Hello", OWN, true);
			expect(change("Call men", 10)).toEqual(["Hellon"]);
			expect(change("Hellon", 20)).toEqual(["Hellon"]);
			await vi.advanceTimersByTimeAsync(60);
			expect(await sent).toBe("Call me");
			const next = showing("Hello", "Call em");
			vi.advanceTimersByTime(1000);
			const corrected = next.draft.takeOut(performance.now());
			next.draft.show("Hello", OWN, true);
			expect(next.change("Call me", 10)).toEqual(["Hello"]);
			await vi.advanceTimersByTimeAsync(60);
			expect(await corrected).toBe("Call me");
		});

		it("leaves them whole when they start like what was sent", () => {
			const { change, draft } = returned("Call me later");
			draft.show("Call me later", OWN, true);
			expect(change("Call me late", 60)).toEqual(["Call me late"]);
			expect(change("Call me laten", 90)).toEqual(["Call me laten"]);
			const late = returned("Call me later");
			late.draft.show("Call me later", OWN, true);
			expect(late.change("Call mek", 60)).toEqual(["Call me laterk"]);
		});
	});
});

/** `composer-row.ios.tsx` calls these there. Without the mark the press stops short, in silence. */
it.each([fieldWith, landed, lastSend, leftInField, swapTo, takenAt])(
	"%o can run on the UI thread",
	(called) => {
		expect(String(called)).toContain('"worklet"');
	}
);
