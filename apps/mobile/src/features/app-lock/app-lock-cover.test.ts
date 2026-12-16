import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SRC } from "@/features/import-graph";

const SOURCE = /\.tsx?$/;
const IMPORTS_COVER = /from\s+["'][^"']*\/app-lock-cover["']/;

describe("the app lock cover", () => {
	it("is imported only by the protected layout, which wraps the whole signed-in app", () => {
		const importers = fs
			.readdirSync(SRC, { encoding: "utf8", recursive: true })
			.filter((file) => SOURCE.test(file))
			.filter((file) =>
				IMPORTS_COVER.test(fs.readFileSync(path.join(SRC, file), "utf8"))
			);
		expect(importers).toEqual([path.join("app", "(protected)", "_layout.tsx")]);
	});
});
