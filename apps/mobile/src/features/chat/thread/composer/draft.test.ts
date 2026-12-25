import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlockedMessage } from "./blocked-edit";
import { lastSend, leftInField, plainDraft, takenAt } from "./draft";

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
		const draft = plainDraft(corrects);
		const out: string[] = [];
		const type = (next: string, after = 0) =>
			draft.changed({ madeAt: performance.now() + after, text: next });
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

const A = { itemId: "a", text: "Call me" } as BlockedMessage;
const B = { itemId: "b", text: "Find me" } as BlockedMessage;

describe("a blocked message put back in the plain field to edit", () => {
	beforeEach(() => vi.useFakeTimers({ now: 0 }));
	afterEach(() => vi.useRealTimers());

	/** A field holding `typed`, 10 s in, with "Call me" put back in it. */
	const editing = (typed = "") => {
		vi.advanceTimersByTime(10_000);
		const draft = plainDraft(true);
		const type = (text: string, after = 0) =>
			draft.changed({ madeAt: performance.now() + after, text });
		type(typed);
		return { draft, put: draft.putBack(A), type };
	};

	it("fills an empty field, and goes ahead of what was typed there", () => {
		expect(editing().put).toBe("Call me");
		expect(editing(" ").put).toBe("Call me");
		expect(editing("Hello").put).toBe("Call me\nHello");
	});

	it("makes way for another's text, and comes back once, with what was typed kept", () => {
		for (const typed of ["", "Hello"]) {
			const { draft, put } = editing(typed);
			expect(draft.putBack(B)).toBe(put.replace("Call me", "Find me"));
			expect(draft.putBack(A)).toBe(put);
		}
	});

	it("comes back as it was reworded, and leaves nothing of itself behind", () => {
		const { draft, type } = editing("Hello");
		type("Talk to me\nHello", 200);
		expect(draft.putBack(B)).toBe("Find me\nHello");
		type("Find me\nHello there", 200);
		expect(draft.putBack(A)).toBe("Talk to me\nHello there");
		expect(draft.putBack(B)).toBe("Find me\nHello there");
	});

	it("gives back what was typed when both it and the message were changed", () => {
		const { draft, type } = editing("Hello");
		type("Talk to me\nHello", 200);
		type("Talk to me\nHello there", 300);
		type("Please talk to me\nHello there", 400);
		expect(draft.putBack(B)).toBe("Find me\nHello there");
		expect(draft.putBack(A)).toBe("Please talk to me\nHello there");
	});

	it("gives back what was typed when one change took in both it and the message", () => {
		const { draft, type } = editing("Hello");
		type("Talk to me\nHello there", 200);
		expect(draft.putBack(B)).toBe("Find me\nHello there");
		expect(draft.putBack(A)).toBe("Talk to me\nHello there");
	});

	it("comes back whole when its field was emptied, ahead of anything typed since", () => {
		const { draft, type } = editing();
		type("", 200);
		expect(draft.putBack(A)).toBe("Call me");
		type("", 200);
		type("New", 300);
		expect(draft.putBack(A)).toBe("Call me\nNew");
	});

	it("is out of the way once it is sent", async () => {
		const { draft, type } = editing();
		const sent = draft.takeOut(performance.now());
		await vi.advanceTimersByTimeAsync(60);
		expect(await sent).toBe("Call me");
		type("Next", 200);
		expect(draft.putBack(B)).toBe("Find me\nNext");
	});

	it("goes out as it is when nothing is changed", async () => {
		const { draft } = editing();
		const sent = draft.takeOut(performance.now());
		await vi.advanceTimersByTimeAsync(60);
		expect(await sent).toBe("Call me");
	});

	it.each([
		["", "k", "Call mek"],
		["Hello", "Hellok", "Call me\nHellok"],
	])(
		"keeps it and a key that landed on %j before it showed",
		(typed, heard, held) => {
			const { type } = editing(typed);
			expect(type(heard, 20)).toBe(held);
		}
	);

	it("keeps the new text and a key that landed on the one making way for it", () => {
		const { draft, type } = editing("Hello");
		vi.advanceTimersByTime(1000);
		expect(draft.putBack(B)).toBe("Find me\nHello");
		expect(type("Call me\nHellok", 20)).toBe("Find me\nHellok");
	});

	// Seen on iOS 18: the highlighted correction goes in 11 ms before Edit is heard, and is heard
	// 2 ms after. Taken as it is, the field kept A's words while the next send replaced B.
	it.each([
		["another's text", "Call me\nHello teh", "Call me\nHello the", -11],
		["another's text", "Call me\nHello teh", "Call me\nHello the", 10],
		["reworded text", "Talk to me\nHello teh", "Talk to me\nHello the", -11],
	])(
		"goes in place of %s when iOS corrects a word there as Edit is tapped",
		(_, held, corrected, after) => {
			const { draft, type } = editing("Hello teh");
			type(held, 200);
			vi.advanceTimersByTime(1000);
			expect(draft.putBack(B)).toBe("Find me\nHello teh");
			expect(type(corrected, after)).toBe("Find me\nHello the");
			expect(type("Find me\nHello the end", 200)).toBe(
				"Find me\nHello the end"
			);
		}
	);

	it("goes in when iOS corrects what was typed, or the words that made way", () => {
		const typed = editing("Hello teh");
		expect(typed.type("Hello the", -11)).toBe("Call me\nHello the");
		const { draft, type } = editing();
		type("Call teh", 200);
		vi.advanceTimersByTime(1000);
		draft.putBack(B);
		expect(type("Call the", -11)).toBe("Find me");
	});

	it.each([
		["", "Call m"],
		["Hello", "Call me\nHell"],
		["Hello", "Call me\nHllo"],
		["Hello", "Call m\nHello"],
	])("loses a letter to a delete at once, ahead of %j", (typed, heard) => {
		expect(editing(typed).type(heard, 60)).toBe(heard);
	});

	it("loses a letter to a delete at once, when as short as a key's change or as what made way", () => {
		const { draft, type } = editing();
		draft.putBack({ ...B, text: "Hi" });
		type("", 200);
		draft.putBack({ ...B, text: "Hi" });
		expect(type("H", 60)).toBe("H");
		const swapped = editing();
		vi.advanceTimersByTime(1000);
		swapped.draft.putBack(B);
		expect(swapped.type("Find m", 60)).toBe("Find m");
	});

	it("takes every change after it showed for what it is", () => {
		const { type } = editing();
		expect(type("Call mee", 20)).toBe("Call mee");
		expect(type("Call", 200)).toBe("Call");
		expect(type("", 300)).toBe("");
		expect(type("k", 400)).toBe("k");
	});
});
