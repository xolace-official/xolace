import { describe, expect, test, vi } from "vitest";

describe("the adapter registry", () => {
	test.each([
		["email", "./email/adapter"],
		["telegram", "./telegram/adapter"],
		["push", "./push"],
	] as const)(
		"is whole when %s's adapter loads first",
		async (_channel, path) => {
			vi.resetModules();
			await import(path);
			const { ADAPTERS } = await import("./adapters");
			for (const adapter of Object.values(ADAPTERS)) {
				expect(adapter?.configured).toBeTypeOf("function");
				expect(adapter?.send).toBeTypeOf("function");
			}
		}
	);
});
