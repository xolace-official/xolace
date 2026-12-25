import { describe, expect, it } from "vitest";
import schema from "./schema";

const featureTables = import.meta.glob<Record<string, Record<string, unknown>>>(
	"./**/tables.ts",
	{ eager: true }
);

const definedTables = Object.entries(featureTables).flatMap(([file, module]) =>
	Object.values(module).flatMap((group) =>
		Object.keys(group).map((table) => ({ file, table }))
	)
);

describe("schema", () => {
	it("defines each table in one feature only", () => {
		const owners = new Map<string, string[]>();
		for (const { file, table } of definedTables) {
			owners.set(table, [...(owners.get(table) ?? []), file]);
		}
		const shared = [...owners].filter(([, files]) => files.length > 1);
		expect(shared).toEqual([]);
	});

	it("joins every feature's tables", () => {
		const joined = Object.keys(schema.tables).sort();
		const defined = definedTables.map(({ table }) => table).sort();
		expect(joined).toEqual(defined);
	});
});
