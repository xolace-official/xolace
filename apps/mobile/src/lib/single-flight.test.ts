import { describe, expect, it } from "vitest";
import { createSingleFlight } from "./single-flight";

const deferred = () => {
	let resolve = () => undefined as void;
	let reject: (e: Error) => void = () => undefined;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, reject, resolve };
};

describe("createSingleFlight", () => {
	it("turns a second start away while the first is still asking", async () => {
		const gate = createSingleFlight();
		const first = deferred();
		let starts = 0;
		const attempt = () => {
			starts += 1;
			return first.promise;
		};
		const a = gate.run(attempt);
		const b = gate.run(attempt);
		expect(gate.busy).toBe(true);
		expect(await b).toBe(false);
		first.resolve();
		expect(await a).toBe(true);
		expect(starts).toBe(1);
		expect(gate.busy).toBe(false);
	});
});
