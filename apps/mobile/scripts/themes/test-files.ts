import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const SOURCE_FILE = /\.tsx?$/;
/** Flux's vendored engine isn't the app's code: its DOM renderer writes CSS strings. */
const VENDORED = join(root, "src/components/xolace-face/volume/engine");

export const read = (path: string) => readFileSync(join(root, path), "utf8");

export function sourceFiles(dir = join(root, "src")): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			return name === "sample-codes" || path === VENDORED
				? []
				: sourceFiles(path);
		}
		return SOURCE_FILE.test(name) ? [path] : [];
	});
}
