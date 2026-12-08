import { describe, expect, it } from "vitest";
import {
	arrivalPlan,
	mayArrive,
	type UnseenBadge,
} from "@/features/achievements/arrival/arrival-model";
import {
	BACKFILL,
	DAY_7,
	DAY_7_BEFORE_B14,
	DAY_7_FREEZE,
	DAY_7_KEPT,
	DAY_7_NOTHING,
	ONE,
} from "@/features/achievements/dev/fixtures";

const NONE = new Set<string>();
const plan = (over: Partial<Parameters<typeof arrivalPlan>[0]>) =>
	arrivalPlan({
		opened: NONE,
		summary: null,
		unseen: [],
		...over,
	});

describe("arrivalPlan", () => {
	it("leads with the milestone and its streak badge on a milestone day", () => {
		const p = plan({ unseen: [...ONE, ...DAY_7] });
		expect(p?.kind === "badges" && p.badges[0]?.id).toBe("streak-7");
		expect(p?.kind === "badges" && p.milestone).toMatchObject({
			day: 7,
			from: 6,
		});
	});

	it("claims no card and lights no week for a badge from before B14 (#811 review)", () => {
		const p = plan({ unseen: DAY_7_BEFORE_B14 });
		expect(p?.kind === "badges" && p.milestone).toMatchObject({
			added: null,
			week: null,
		});
	});

	it("shows what the day added: a saver, a freeze, or no card (B14)", () => {
		const added = (unseen: readonly UnseenBadge[]) => {
			const p = plan({ unseen });
			return p?.kind === "badges" ? p.milestone?.added : undefined;
		};
		expect(added(DAY_7)).toBe("saver");
		expect(added(DAY_7_FREEZE)).toBe("freeze");
		expect(added(DAY_7_NOTHING)).toBeNull();
	});

	it("leaves a day a freeze kept unlit (B14)", () => {
		const p = plan({ unseen: DAY_7_KEPT });
		const week = p?.kind === "badges" ? p.milestone?.week : null;
		expect(week?.map((d) => d.lit)).toEqual([
			true,
			true,
			false,
			true,
			true,
			true,
			true,
		]);
	});

	it("puts the backfill summary first", () => {
		expect(plan({ summary: BACKFILL, unseen: ONE })?.kind).toBe("backfill");
	});

	it("leaves out what this run already showed", () => {
		const opened = new Set<string>([...BACKFILL.ids, ...ONE.map((b) => b.id)]);
		expect(plan({ opened, summary: BACKFILL, unseen: ONE })).toBeNull();
	});
});

describe("mayArrive (the quiet-moment gate, #693)", () => {
	it("opens on a calm home screen and over ordinary screens", () => {
		expect(
			mayArrive({ homeBusy: false, pathname: "/today", presented: false })
		).toBe(true);
		expect(
			mayArrive({
				homeBusy: false,
				pathname: "/achievements",
				presented: false,
			})
		).toBe(true);
		expect(
			mayArrive({ homeBusy: true, pathname: "/explore", presented: false })
		).toBe(true);
	});

	it("waits while a native sheet or modal is up, wherever it is (#811 review)", () => {
		expect(
			mayArrive({ homeBusy: false, pathname: "/achievements", presented: true })
		).toBe(false);
	});

	it("waits while home or Reflect is busy", () => {
		for (const pathname of ["/today", "/reflect"]) {
			expect(mayArrive({ homeBusy: true, pathname, presented: false })).toBe(
				false
			);
		}
	});

	it.each([
		"/crisis-resources/call",
		"/voice-vent",
		"/talk",
		"/session-end",
		"/chat/conversation_1",
		"/check-in",
		"/player",
	])("never interrupts %s", (pathname) => {
		expect(mayArrive({ homeBusy: false, pathname, presented: false })).toBe(
			false
		);
	});
});
