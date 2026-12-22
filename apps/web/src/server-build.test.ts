import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { expect, test } from "vitest";

import { withServerBuild } from "../server-build.config";

const NEXT_DEFAULT = ["tsx", "ts", "jsx", "js"];
const ROUTE_FILES = ["page", "route", "layout", "default"];

/** The files under `src/app/kit` that a build makes a route of. */
function kitRoutes(output?: "export") {
	const extensions = withServerBuild({ output }).pageExtensions ?? NEXT_DEFAULT;
	const names = ROUTE_FILES.flatMap((file) =>
		extensions.map((extension) => `${file}.${extension}`)
	);
	return readdirSync(new URL("app/kit", import.meta.url), {
		encoding: "utf8",
		recursive: true,
	}).filter((path) => names.includes(basename(path)));
}

test("a kit's page is in the server build and not in the desktop export", () => {
	expect(kitRoutes()).toEqual(["[shareId]/page.server.tsx"]);
	expect(kitRoutes("export")).toEqual([]);
});
