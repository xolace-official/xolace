/** What the field holds, and what is kept of it on the phone: through the composer's hook. */
import { act } from "react";
import { describe, expect, it, onTestFinished } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { message } from "../../dev/fixtures";
import {
	type App,
	type Chat,
	launch,
	ME,
	openedRiver,
	pass,
	SOMEONE_ELSE,
	server,
	settle,
	textsIn,
} from "../../dev/phone";
import type { TimelineItem } from "../../item-text";
import type { FieldHandle } from "./composer-row-props";

const A = { itemId: "a" as TimelineItem["itemId"], text: "Call me" };
const B = { itemId: "b" as TimelineItem["itemId"], text: "Find me" };

/** River's thread, and its composer around a field that shows at once what it is given. */
async function writing(app: App) {
	const { useComposer } = await import("./use-composer");
	const thread = await app.open("river");
	const field: { current: FieldHandle | null } = { current: null };
	const composer = renderHook(
		() => useComposer(thread.result(), field),
		undefined
	);
	const { key, text } = composer.result().starts;
	const holds = { key, text };
	let waits = false;
	const put = (next: string) => {
		holds.text = next;
		composer.result().change(next, holds.key);
	};
	field.current = {
		focus: () => undefined,
		show: (next, whose, keep) => {
			const typed = keep ? holds.text : "";
			holds.key = whose;
			put(next + typed);
		},
		takeOut: () => {
			const taken = holds.text;
			put("");
			return waits ? new Promise(() => undefined) : Promise.resolve(taken);
		},
	};
	const step = async (does: () => unknown) => {
		await act(async () => {
			await does();
		});
		await settle();
		thread.rerender(null);
		composer.rerender(undefined);
	};
	const closes = () => {
		composer.unmount();
		thread.unmount();
	};
	onTestFinished(closes);
	return {
		cancel: () => step(() => composer.result().cancelEdit()),
		canSend: () => composer.result().canSend,
		closes,
		edit: (blocked: typeof A) => step(() => composer.result().edit(blocked)),
		editing: () => composer.result().editing,
		holds: () => holds.text,
		/** The field says so late of words that have left it. */
		saysLate: (words: string, whose: typeof A.itemId) =>
			step(() => composer.result().change(words, whose)),
		send: () => step(() => composer.result().send()),
		/** Send was pressed, and the field still waits for the keyboard's correction. */
		sendWaits: () =>
			step(() => {
				waits = true;
				composer.result().send();
			}),
		type: (next: string) => step(() => put(next)),
	};
}
type Writing = Awaited<ReturnType<typeof writing>>;

const given = () =>
	server.given.map(({ replaces, text }) =>
		replaces ? [text, replaces] : text
	);

describe("what someone was writing", () => {
	it("is there when the composer opens again, in that chat only", async () => {
		const app = await openedRiver();
		const first = await writing(app);
		await first.type("Hello Ri");
		first.closes();
		const again = await writing(app);
		expect([again.holds(), again.canSend()]).toEqual(["Hello Ri", true]);
		expect((await app.open("ash")).result().actions.draft().own).toBe("");
	});

	it("is there after the app closed, and after chat was off for a while", async () => {
		await (await writing(await openedRiver())).type("Hello Ri");
		server.live = false;
		await launch(ME);
		server.live = true;
		expect((await writing(await launch(ME))).holds()).toBe("Hello Ri");
	});

	it("goes with its person", async () => {
		const app = await openedRiver();
		await (await writing(app)).type("Hello Ri");
		await app.signedInAs(SOMEONE_ELSE);
		expect((await writing(app)).holds()).toBe("");
	});

	it("is gone from the field and the phone once it is sent", async () => {
		const field = await writing(await openedRiver());
		await field.type("Hello");
		await field.send();
		expect([field.holds(), given()]).toEqual(["", ["Hello"]]);
		expect((await writing(await launch(ME))).holds()).toBe("");
	});
});

it("is still on the phone when the app dies between Send and the outbox", async () => {
	const field = await writing(await openedRiver());
	await field.type("Hello");
	await field.sendWaits();
	expect([field.holds(), field.canSend()]).toEqual(["", false]);
	expect((await writing(await launch(ME))).holds()).toBe("Hello");
});

describe("a blocked message being edited", () => {
	/** Someone who had written `own` when they tapped Edit on "Call me". */
	const editing = async (own = "Hello"): Promise<Writing> => {
		const field = await writing(await openedRiver());
		await field.type(own);
		await field.edit(A);
		return field;
	};

	it("has the field to itself, and their own words come back once it is sent", async () => {
		const field = await editing();
		expect([field.holds(), field.editing()]).toEqual(["Call me", true]);
		await field.type("Talk to me");
		await field.send();
		expect(given()).toEqual([["Talk to me", "a"]]);
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
	});

	it("leaves their own words alone, whatever is cut, pasted or broken into lines", async () => {
		const field = await editing("Hello\nRiver");
		for (const text of [
			"Call me\n",
			"Call me",
			"",
			"Mine\nalso mine\nand this",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one change after another.
			await field.type(text);
		}
		await field.edit(B);
		expect(field.holds()).toBe("Find me");
		await field.cancel();
		expect(field.holds()).toBe("Hello\nRiver");
		await field.edit(A);
		expect(field.holds()).toBe("Mine\nalso mine\nand this");
	});

	it("is given up with a tap, and starts from the message the next time", async () => {
		const field = await editing();
		await field.type("Talk to me");
		await field.cancel();
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
		await field.edit(A);
		expect(field.holds()).toBe("Call me");
	});

	it("starts from the message again when its field was emptied, and not when it wasn't", async () => {
		const field = await editing();
		await field.type("Call");
		await field.edit(A);
		expect(field.holds()).toBe("Call");
		await field.type("");
		await field.edit(A);
		expect(field.holds()).toBe("Call me");
	});

	it("is still being edited after the app closed, with their own words behind it", async () => {
		await (await editing()).type("Talk to me");
		const field = await writing(await launch(ME));
		expect([field.holds(), field.editing()]).toEqual(["Talk to me", true]);
		await field.send();
		expect(given()).toEqual([["Talk to me", "a"]]);
		expect(field.holds()).toBe("Hello");
	});

	it("keeps its new words on the phone when the app dies between Send and the outbox", async () => {
		const field = await editing();
		await field.type("Talk to me");
		await field.sendWaits();
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
		const again = await writing(await launch(ME));
		expect([again.holds(), again.editing()]).toEqual(["Hello", false]);
		await again.edit(A);
		expect(again.holds()).toBe("Talk to me");
	});

	it("doesn't light Send for what the field says late of it", async () => {
		const field = await editing("");
		await field.send();
		expect(field.canSend()).toBe(false);
		await field.saysLate("Call me now", A.itemId);
		expect(field.canSend()).toBe(false);
	});

	it("is over once sent, whatever the field says late of it", async () => {
		const field = await editing();
		await field.send();
		await field.saysLate("Call me now", A.itemId);
		await field.edit(A);
		expect(field.holds()).toBe("Call me");
	});

	it("shows once while it waits: in its new words, not as blocked too", async () => {
		const river = server.chats.river as Chat;
		const blocked = message(3, true, "Call me");
		river.items = [
			{ ...blocked, blocked: { reason: "contact_details", text: "No." } },
			...river.items,
		];
		const app = await openedRiver();
		server.online = false;
		await app.update();
		const field = await writing(app);
		await field.edit({ itemId: blocked.itemId, text: "Call me" });
		await field.type("Talk to me");
		await field.send();
		expect((await textsIn(app, "river")).slice(-2)).toEqual([
			"Now is good.",
			"Talk to me",
		]);
	});

	it("doesn't take their own words along on the second tap of a double tap", async () => {
		const field = await editing();
		await field.send();
		await field.send();
		expect(given()).toEqual([["Call me", "a"]]);
		await pass(500);
		await field.send();
		expect(given()).toEqual([["Call me", "a"], "Hello"]);
	});
});
