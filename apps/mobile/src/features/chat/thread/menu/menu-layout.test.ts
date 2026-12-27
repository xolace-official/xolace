import { describe, expect, it } from "vitest";
import {
	type Asked,
	aroundBubble,
	menuLayout,
	sixWith,
	spotAt,
	spotOnMoving,
} from "./menu-layout";

/** An iPhone 17, with a message of yours halfway down. */
const HALFWAY: Asked = {
	actions: 2,
	bottom: 34,
	frame: { height: 40, width: 200, x: 186, y: 420 },
	mine: true,
	note: false,
	panelTakes: 250,
	picking: false,
	reacts: true,
	rowHeight: 46,
	screen: { height: 874, width: 402 },
	top: 62,
};
const TALL = { height: 1900, width: 300, x: 16, y: -400 };

describe("where the menu goes", () => {
	it("leaves a message with room around it where it is", () => {
		const { bubble, panel, strip } = menuLayout(HALFWAY);
		expect(bubble).toEqual(HALFWAY.frame);
		expect((strip?.y ?? 0) + (strip?.height ?? 0)).toBeLessThan(bubble.y);
		expect(panel.y).toBeGreaterThan(bubble.y + bubble.height);
		expect(panel.x + panel.width).toBe(386);
	});

	it.each<[string, Partial<Asked>]>([
		[
			"the first message, half under the header",
			{ frame: { ...HALFWAY.frame, y: 70 } },
		],
		["the last message", { frame: { ...HALFWAY.frame, y: 760 } }],
		["one half under the composer", { frame: { ...HALFWAY.frame, y: 850 } }],
		[
			"one over the keyboard",
			{ bottom: 336, frame: { ...HALFWAY.frame, y: 470 } },
		],
		["a message taller than the screen", { frame: TALL, mine: false }],
		[
			"a tall one, with the grid, over the keyboard",
			{ bottom: 336, frame: TALL, mine: false, picking: true },
		],
		[
			"a phone 320 points wide",
			{
				frame: { height: 60, width: 250, x: 54, y: 300 },
				screen: { height: 568, width: 320 },
				top: 20,
			},
		],
		[
			"a phone 320 points wide, with large text, over the keyboard",
			{
				bottom: 336,
				frame: { height: 60, width: 250, x: 54, y: 150 },
				rowHeight: 65.2,
				screen: { height: 568, width: 320 },
				top: 20,
			},
		],
		[
			"large text",
			{
				actions: 5,
				apart: 3,
				frame: { ...HALFWAY.frame, y: 700 },
				rowHeight: 65,
			},
		],
	])("fits on screen for %s", (_, changed) => {
		const asked = { ...HALFWAY, ...changed };
		const { bubble, panel, strip } = menuLayout(asked);
		const { bottom, screen, top } = asked;
		if (!strip) {
			throw new Error("no strip");
		}
		expect(strip.y).toBeGreaterThanOrEqual(top);
		expect(strip.y + strip.height).toBeLessThan(bubble.y);
		expect(bubble.height).toBeGreaterThan(0);
		expect(bubble.y + bubble.height).toBeLessThan(panel.y);
		expect(panel.y + panel.height).toBeLessThanOrEqual(screen.height - bottom);
		for (const { width, x } of [strip, panel]) {
			expect(x).toBeGreaterThanOrEqual(12);
			expect(x + width).toBeLessThanOrEqual(screen.width - 12);
		}
	});
});

describe("what the finger is on", () => {
	const layout = menuLayout(HALFWAY);
	const strip = layout.strip ?? layout.panel;
	const { panel } = layout;

	it.each([
		[
			"the first emoji",
			strip.x + 20,
			strip.y + 20,
			{ index: 0, zone: "strip" },
		],
		[
			"the last emoji",
			strip.x + 6 + 44 * 5 + 20,
			strip.y + 20,
			{ index: 5, zone: "strip" },
		],
		[
			"the smiley",
			strip.x + strip.width - 20,
			strip.y + 20,
			{ index: 6, zone: "strip" },
		],
		[
			"just over the strip",
			strip.x + 20,
			strip.y - 8,
			{ index: 0, zone: "strip" },
		],
		["the first row", panel.x + 20, panel.y + 20, { index: 0, zone: "panel" }],
		["the second row", panel.x + 20, panel.y + 70, { index: 1, zone: "panel" }],
	] as const)("%s", (_, x, y, spot) => {
		expect(spotAt(layout, x, y)).toEqual(spot);
	});

	it("is the row it shows on, past the line that sets the last ones apart, and nothing on the line", () => {
		const menu = menuLayout({ ...HALFWAY, actions: 4, apart: 3 });
		const { panel: four } = menu;
		const bottomOf = four.y + four.height;
		const rowAt = (y: number) => spotAt(menu, four.x + 20, y)?.index;
		// 6 of padding, three rows of 46, the line, the last row, and 6 of padding.
		expect(rowAt(four.y + 6 + 46 * 3 - 2)).toBe(2);
		expect(rowAt(four.y + 6 + 46 * 3 + 6)).toBeUndefined();
		expect(rowAt(bottomOf - 6 - 44)).toBe(3);
		expect(rowAt(bottomOf - 8)).toBe(3);
	});

	it("is never a row that is mostly cut off, Delete for everyone least of all", () => {
		// Large text on a phone 320 points wide, as the keyboard leaves less and less room.
		const picks = new Set<number>();
		for (let bottom = 0; bottom <= 336; bottom += 4) {
			const cut = menuLayout({
				...HALFWAY,
				actions: 4,
				apart: 3,
				bottom,
				frame: { height: 60, width: 250, x: 54, y: 150 },
				rowHeight: 65,
				screen: { height: 568, width: 320 },
				top: 20,
			});
			const lowest = cut.panel.y + cut.panel.height;
			const index = spotAt(cut, cut.panel.x + 20, lowest + 8)?.index;
			if (index !== undefined) {
				picks.add(index);
				const middle = 6 + 65 * (index + 0.5) + (index === 3 ? 13 : 0);
				expect(middle).toBeLessThanOrEqual(cut.panel.height);
			}
		}
		expect(picks).toContain(3);
	});

	it("is what shows there while the menu is still on its way up", () => {
		const low = menuLayout({
			...HALFWAY,
			frame: { ...HALFWAY.frame, y: 760 },
		});
		expect(low.bubble.y).toBeLessThan(700);
		// The strip shows from 678 to 730 now, where the panel is going to be.
		expect(spotAt(low, 230, 728)?.zone).toBe("panel");
		expect(spotOnMoving(aroundBubble(low), 740, 230, 728)?.zone).toBe("strip");
	});

	it("is on nothing over the message, or away from it all", () => {
		expect(spotAt(layout, 280, HALFWAY.frame.y + 20)).toBeNull();
		expect(spotAt(layout, 20, 800)).toBeNull();
	});

	it("takes nothing from a strip that is greyed, or rows that made way for the grid", () => {
		const greyed = menuLayout({ ...HALFWAY, note: true });
		expect(spotAt(greyed, strip.x + 20, strip.y + 20)).toBeNull();
		const grid = menuLayout({ ...HALFWAY, picking: true });
		expect(spotAt(grid, grid.panel.x + 20, grid.panel.y + 20)).toBeNull();
	});
});

describe("the six in the strip", () => {
	it("have my reaction among them, whatever it is, so that a tap takes it off", () => {
		expect(sixWith("😮")).toEqual(["❤️", "👍", "😂", "😮", "😢", "🙏"]);
		expect(sixWith("🔥")).toEqual(["❤️", "👍", "😂", "😮", "😢", "🔥"]);
	});
});
