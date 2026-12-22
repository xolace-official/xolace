// Opens the newest kit share link in the app, as tapping it would (#1240): the
// phone's Copy keeps it as a URL, which no Argent step can read back. Used by
// e2e/kits-share-by-link.yaml. Argent runs it with apps/mobile as the working
// directory. It only reads, and only this worktree's own dev deployment; the
// simulator is the booted one whose app is on this worktree's Metro.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const APP_ID = "com.xolaceincorg.xolace.dev";
const SHARE_ID = /^[a-z0-9]{24}$/;

function metroPort() {
	for (let dir = process.cwd(); ; dir = dirname(dir)) {
		const file = join(dir, ".xolace", "ports.json");
		if (existsSync(file)) {
			return JSON.parse(readFileSync(file, "utf8")).metro;
		}
		if (dirname(dir) === dir) {
			break;
		}
	}
	return Number(process.env.RCT_METRO_PORT) || 8081;
}

const backend = join(process.cwd(), "..", "..", "packages", "backend");
const env = readFileSync(join(backend, ".env.local"), "utf8");
if (!/^CONVEX_DEPLOYMENT=dev:/m.test(env)) {
	throw new Error("packages/backend/.env.local names no dev deployment");
}
const rows = execFileSync(
	"bunx",
	["convex", "data", "kit_links", "--limit", "1", "--format", "jsonLines"],
	{ cwd: backend, encoding: "utf8" }
);
const { shareId } = JSON.parse(rows.trim().split("\n").at(-1) ?? "{}");
if (!SHARE_ID.test(shareId ?? "")) {
	throw new Error("No kit link on this deployment");
}

const port = metroPort();
const names = new Set(
	(await (await fetch(`http://localhost:${port}/json/list`)).json())
		.filter((target) => target.appId === APP_ID)
		.map((target) => target.deviceName)
);
const { devices } = JSON.parse(
	execFileSync("xcrun", ["simctl", "list", "devices", "booted", "-j"], {
		encoding: "utf8",
	})
);
const booted = Object.values(devices)
	.flat()
	.filter((device) => names.has(device.name));
if (booted.length !== 1) {
	throw new Error(
		`Expected one booted simulator on Metro ${port}, found ${booted.length}`
	);
}
execFileSync("xcrun", [
	"simctl",
	"openurl",
	booted[0].udid,
	`xolace://kit/${shareId}`,
]);
