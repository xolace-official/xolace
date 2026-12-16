// Makes the app's next followUpResponses:record call reject once, through
// Metro's inspector (Hermes), with no app code: it patches
// ConvexReactClient.prototype.mutation, which restores itself on first use.
// Used by e2e/follow-up-save-failure.yaml. Argent runs it with apps/mobile as
// the working directory; Metro's port is this worktree's (.xolace/ports.json),
// else RCT_METRO_PORT, else 8081.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const APP_ID = "com.xolaceincorg.xolace.dev";

const EXPRESSION = `(() => {
  let proto;
  for (const [, m] of __r.getModules()) {
    const e = m && m.publicModule && m.publicModule.exports;
    if (e && e.ConvexReactClient) { proto = e.ConvexReactClient.prototype; break; }
  }
  if (!proto) return "no ConvexReactClient";
  const orig = proto.mutation;
  proto.mutation = function (ref, ...rest) {
    const name = typeof ref === "string" ? ref : ref[Symbol.for("functionName")];
    if (name === "followUpResponses:record") {
      proto.mutation = orig;
      return Promise.reject(new Error("forced by follow-up-save-failure e2e"));
    }
    return orig.call(this, ref, ...rest);
  };
  return "armed";
})()`;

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

const port = metroPort();
const targets = (
	await (await fetch(`http://localhost:${port}/json/list`)).json()
).filter((t) => t.appId === APP_ID);
if (targets.length !== 1) {
	throw new Error(
		`Expected one ${APP_ID} on Metro ${port}, found ${targets.length}: ${targets.map((t) => t.title).join(", ")}`
	);
}

// Expo's dev server drops an inspector socket whose Origin is not its own.
const socket = new WebSocket(targets[0].webSocketDebuggerUrl, {
	headers: { Origin: `http://127.0.0.1:${port}` },
});
const value = await new Promise((resolve, reject) => {
	socket.addEventListener("error", () =>
		reject(new Error("inspector socket failed"))
	);
	socket.addEventListener("open", () =>
		socket.send(
			JSON.stringify({
				id: 1,
				method: "Runtime.evaluate",
				params: { expression: EXPRESSION, returnByValue: true },
			})
		)
	);
	socket.addEventListener("message", (event) => {
		const message = JSON.parse(String(event.data));
		if (message.id === 1) {
			resolve(message.result?.result?.value ?? JSON.stringify(message));
		}
	});
});
socket.close();
if (value !== "armed") {
	throw new Error(`Patch not armed: ${value}`);
}
console.log(`armed on Metro ${port} (${targets[0].title})`);
