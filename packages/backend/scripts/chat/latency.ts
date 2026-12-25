/**
 * How long the chat check before delivery takes to decide. Asks OpenAI for real: the
 * 100 rounds it does are 240 Decisions requests, 50 cents at most, and 240 moderation
 * requests, which are free. `--rounds 10` to try it.
 *
 * From this machine, with OPENAI_API_KEY in `.env.test.local`:
 *   bun run latency:chat
 * From where the app runs, on that deployment's key and network. A person runs this, never
 * an agent: CONVEX_DEPLOY_KEY names the deployment (staging).
 *   bun run latency:chat --deploy-key
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { latencyTable } from "../../convex/chat/moderation/__evals__/report.eval";
import {
	MOST_ROUNDS,
	measureRounds,
	type Sample,
} from "../../convex/chat/moderation/latency";
import { targetFromArgs } from "../target";

const OUT = path.join(
	import.meta.dirname,
	"../../node_modules/.cache/chat-eval"
);

const args = process.argv.slice(2);
const flag = args.indexOf("--rounds");
const rounds = flag === -1 ? 100 : Number(args[flag + 1]);
if (!(Number.isInteger(rounds) && rounds > 0)) {
	throw new Error("--rounds takes a whole number");
}

const onDeployment = (convexArgs: string[], count: number): Sample[] =>
	JSON.parse(
		execFileSync(
			"bunx",
			[
				"--no-install",
				"convex",
				"run",
				"chat/moderation/latency:measure",
				JSON.stringify({ rounds: count }),
				...convexArgs,
			],
			{ encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }
		)
	);

const remote = args.includes("--deploy-key") ? targetFromArgs(args) : null;
if (!(remote || process.env.OPENAI_API_KEY)) {
	throw new Error("OPENAI_API_KEY isn't set: this asks OpenAI for real");
}

const now = new Date().toISOString();
const file = path.join(OUT, `latency-${now.replaceAll(":", "-")}`);
mkdirSync(OUT, { recursive: true });

const samples: Sample[] = [];
for (let done = 0; done < rounds; done += MOST_ROUNDS) {
	const count = Math.min(MOST_ROUNDS, rounds - done);
	samples.push(
		...(remote
			? onDeployment(remote.convexArgs, count)
			: await measureRounds(count))
	);
	// Saved as it goes, so a call that fails late doesn't lose what was paid for.
	writeFileSync(`${file}.json`, JSON.stringify(samples));
	console.error(`${done + count} of ${rounds} rounds`);
}

const report = `Measured from ${remote?.label ?? "this machine"}, ${now}.\n\n${latencyTable(samples)}\n`;
writeFileSync(`${file}.md`, report);
console.log(`${report}\nSaved: ${file}.md`);
