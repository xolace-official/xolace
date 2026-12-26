/** The Read receipts switch: it never looks saved before the server has it. */
import { type FunctionReference, getFunctionName } from "convex/server";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useReadReceipts } from "./use-read-receipts";

const world = vi.hoisted(() => ({
	cantReach: false,
	live: true,
	mounted: true,
	on: true,
	save: vi.fn(),
	toast: vi.fn(),
}));

vi.mock("../mounted", () => ({
	get CHAT_V1_MOUNTED() {
		return world.mounted;
	},
}));
vi.mock("convex/react", () => ({
	useMutation: () => world.save,
	useQuery: (query: FunctionReference<"query">, args: unknown) => {
		if (args === "skip") {
			return;
		}
		return getFunctionName(query).endsWith("status")
			? { live: world.live }
			: { readReceipts: world.on };
	},
}));
vi.mock("@/components/shared/toast", () => ({ toast: world.toast }));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => world.cantReach,
}));

const open = () => renderHook(useReadReceipts, undefined);

/** A tap, which waits for nothing. */
const turnOff = (receipts: ReturnType<typeof open>) =>
	act(() => {
		receipts.result()?.set(false);
	});

/** A save the test answers by hand. */
function saving() {
	const answer = {
		refuse: (_: Error): void => undefined,
		take: (_: null): void => undefined,
	};
	world.save.mockReturnValue(
		new Promise<null>((resolve, reject) => {
			answer.take = resolve;
			answer.refuse = reject;
		})
	);
	return {
		done: () => act(async () => answer.take(null)),
		refuse: () => act(async () => answer.refuse(new Error("Server Error"))),
	};
}

beforeEach(() => {
	vi.resetAllMocks();
	Object.assign(world, {
		cantReach: false,
		live: true,
		mounted: true,
		on: true,
	});
});

describe("the Read receipts switch", () => {
	it.each(["mounted", "live"] as const)(
		"isn't there while Chat v1 isn't %s",
		(gate) => {
			world[gate] = false;
			expect(open().result()).toBeNull();
		}
	);

	it("holds what was picked, and takes no other tap, until the server has it", async () => {
		const save = saving();
		const receipts = open();
		turnOff(receipts);
		expect(world.save).toHaveBeenCalledWith({ on: false });
		expect(receipts.result()).toMatchObject({ disabled: true, on: false });

		world.on = false;
		await save.done();
		expect(receipts.result()).toMatchObject({ disabled: false, on: false });
	});

	it("goes back, and says so, when it couldn't be saved", async () => {
		const save = saving();
		const receipts = open();
		turnOff(receipts);
		await save.refuse();
		expect(receipts.result()).toMatchObject({ disabled: false, on: true });
		expect(world.toast).toHaveBeenCalledOnce();
	});

	it("can't be changed while Xolace can't be reached, and shows what the server last had", () => {
		saving();
		const receipts = open();
		turnOff(receipts);
		world.cantReach = true;
		receipts.rerender(undefined);
		expect(receipts.result()).toMatchObject({
			disabled: true,
			needs: "Needs a connection",
			on: true,
		});
	});
});
