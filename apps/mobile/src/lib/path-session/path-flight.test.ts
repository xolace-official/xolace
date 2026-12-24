import { describe, expect, it } from "vitest";
import { createPathFlight } from "./path-flight";

const deferred = () => {
	let resolve: () => void = () => undefined;
	let reject: (e: Error) => void = () => undefined;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, reject, resolve };
};

describe("createPathFlight", () => {
	it("completes after a start that is still in flight, instead of dropping it", async () => {
		const flight = createPathFlight();
		const start = deferred();
		const calls: string[] = [];
		const started = flight.start(() => {
			calls.push("start");
			return start.promise;
		});
		const completed = flight.complete(() => {
			calls.push("complete");
			return Promise.resolve();
		});
		await Promise.resolve();
		expect(calls).toEqual(["start"]);
		start.resolve();
		expect(await started).toBe(true);
		expect(await completed).toBe(true);
		expect(calls).toEqual(["start", "complete"]);
	});
});
