import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "@/components/shared/toast";
import { addWriter, KEPT } from "./kept-words";
import { makeWay } from "./make-way";
import { addBox } from "./open-boxes";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));

const SHEETS = [
	{ source: "report-1", target: "stack" },
	{ source: "xolacers-1", target: "stack" },
];
const done: string[] = [];
const leave: (() => void)[] = [];
const pop = ({ source }: { source?: string }) => {
	done.push(`closed ${source}`);
};
const writes = (had: boolean) =>
	leave.push(
		addWriter("report-1", () => ({
			keep: () => {
				done.push("kept");
				return had;
			},
			stays: false,
		}))
	);

beforeEach(() => {
	vi.mocked(toast).mockClear();
	done.length = 0;
});
afterEach(() => {
	for (const gone of leave.splice(0)) {
		gone();
	}
});

it("keeps their words before it closes the sheets, the lowest first", () => {
	writes(true);
	makeWay(SHEETS, pop);
	expect(done).toEqual(["kept", "closed xolacers-1", "closed report-1"]);
	expect(toast).toHaveBeenCalledExactlyOnceWith(KEPT.title, {
		description: KEPT.body,
	});
});

it("says nothing where there were no words", () => {
	writes(false);
	makeWay(SHEETS, pop);
	makeWay([], pop);
	expect(toast).not.toHaveBeenCalled();
});

it("closes the box that is open inside a screen, and not one that has gone", () => {
	const [open, gone] = [vi.fn(), vi.fn()];
	leave.push(addBox(open));
	addBox(gone)();
	makeWay([], pop);
	expect(open).toHaveBeenCalledOnce();
	expect(gone).not.toHaveBeenCalled();
});
