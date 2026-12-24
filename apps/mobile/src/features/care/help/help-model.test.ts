import {
	COUNTRY_RESOURCES,
	IASP_DIRECTORY_URL,
	type Resource,
} from "@xolace/backend/convex/lib/crisisResources";
import { describe, expect, it } from "vitest";
import { COPY } from "@/features/care/help/copy";
import { ELSEWHERE, GHANA } from "@/features/care/help/dev/fixtures";
import { helpView, lineOf } from "@/features/care/help/help-model";

const phone = (over: Partial<Resource> = {}): Resource => ({
	label: "Lifeline",
	priority: 1,
	source: "crisis_line",
	type: "phone",
	value: "116-123",
	...over,
});

describe("helpView", () => {
	it("leads with the country's emergency number and lists every line in order", () => {
		const view = helpView(GHANA);
		expect(view.emergency).toBe("112");
		expect(view.lines.map((l) => l.title)).toEqual(
			COUNTRY_RESOURCES.GH.resources.map((r) => r.label)
		);
	});

	it("gives a country the list doesn't cover IASP's directory and no number", () => {
		const view = helpView(ELSEWHERE);
		expect(view.emergency).toBeNull();
		expect(view.lines).toHaveLength(1);
		expect(view.lines[0]?.action?.url).toBe(IASP_DIRECTORY_URL);
	});
});

describe("a line", () => {
	it("calls a phone line and shows its number, with the note under it", () => {
		const line = lineOf(phone({ description: "Free, any hour" }));
		expect(line.action).toEqual({
			kind: "call",
			label: COPY.actions.call,
			url: "tel:116-123",
		});
		expect(line.sub).toBe("116-123");
		expect(line.detail).toBe("Free, any hour");
	});
});
