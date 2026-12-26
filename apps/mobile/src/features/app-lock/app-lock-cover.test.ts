import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SRC } from "@/features/import-graph";

const SOURCE = /\.tsx?$/;
const IMPORTS_COVER = /from\s+["'][^"']*\/app-lock-cover["']/;

describe("the app lock cover", () => {
	it("is imported only by the two layouts it wraps: the signed-in app, and the chats open without it", () => {
		const importers = fs
			.readdirSync(SRC, { encoding: "utf8", recursive: true })
			.filter((file) => SOURCE.test(file))
			.filter((file) =>
				IMPORTS_COVER.test(fs.readFileSync(path.join(SRC, file), "utf8"))
			);
		expect(importers.sort()).toEqual([
			path.join("app", "(cant-reach)", "saved-chats", "_layout.tsx"),
			path.join("app", "(protected)", "_layout.tsx"),
		]);
	});
});
