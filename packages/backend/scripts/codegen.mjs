/**
 * `bun run codegen`: regenerate convex/_generated when a deployment is set.
 *
 * `convex codegen` has to evaluate the app (components, auth config) against a
 * deployment, so it fails on a fresh clone with no CONVEX_DEPLOYMENT. Turbo
 * runs `codegen` before every `check-types` and `test`, and convex/_generated
 * is committed, so without a deployment this skips instead of failing.
 *
 * Pass `--require` (the CI codegen-drift check does) to fail rather than skip.
 *
 * Pass `--local` to run, when no deployment is set, against a throwaway local
 * backend instead: no account, nothing in the cloud, state in the gitignored
 * `.convex/`. It gets placeholder values for the variables auth.config.ts
 * reads (`PLACEHOLDERS`; add one when codegen names a new one), and
 * `.env.local`, which the CLI rewrites, is put back as it was, so
 * setup:worktree and check:changed still see no deployment here.
 *
 * A prod deployment is refused: agents never run commands against it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";

const packageDir = new URL("..", import.meta.url);
const envLocalPath = new URL(".env.local", packageDir);
const required = process.argv.includes("--require");
const local = process.argv.includes("--local");

/** Only for the throwaway local backend; never set on a real deployment. */
const PLACEHOLDERS = {
	CLERK_JWT_ISSUER_DOMAIN: "https://codegen.invalid",
	CLERK_OAUTH_CLIENT_ID: "codegen-placeholder",
};

/** The file's text, or undefined when there is none. */
const readEnvLocal = () =>
	existsSync(envLocalPath) ? readFileSync(envLocalPath, "utf8") : undefined;

const convex = (args, env = process.env, quiet = false) =>
	spawnSync("bunx", ["--no-install", "convex", ...args], {
		cwd: packageDir,
		encoding: "utf8",
		env,
		stdio: quiet ? "pipe" : "inherit",
	});

const savedEnvLocal = readEnvLocal();
const deployment =
	process.env.CONVEX_DEPLOYMENT ||
	parseEnv(savedEnvLocal ?? "").CONVEX_DEPLOYMENT;
const hasDeployment = Boolean(
	deployment ||
		process.env.CONVEX_DEPLOY_KEY ||
		process.env.CONVEX_SELF_HOSTED_URL
);

if (deployment?.startsWith("prod:")) {
	process.stderr.write(
		`convex codegen refused: ${deployment} is a prod deployment. Use this worktree's own dev deployment, or unset it and pass --local.\n`
	);
	process.exit(1);
}

/** Codegen against a throwaway local backend; returns the exit code. */
const codegenLocally = () => {
	const env = { ...process.env, CONVEX_AGENT_MODE: "anonymous" };
	try {
		// Creates the local deployment. Its upload fails until the placeholders
		// are set, so only the .env.local it writes is checked.
		const created = convex(
			["dev", "--once", "--typecheck", "disable"],
			env,
			true
		);
		if (!parseEnv(readEnvLocal() ?? "").CONVEX_DEPLOYMENT) {
			process.stderr.write(`${created.stdout}${created.stderr}`);
			process.stderr.write(
				"convex codegen --local: no local backend started\n"
			);
			return 1;
		}
		for (const [name, value] of Object.entries(PLACEHOLDERS)) {
			const set = convex(["env", "set", name, value], env, true);
			if (set.status !== 0) {
				process.stderr.write(`${set.stdout}${set.stderr}`);
				return 1;
			}
		}
		return convex(["codegen"], env).status ?? 1;
	} finally {
		if (savedEnvLocal === undefined) {
			rmSync(envLocalPath, { force: true });
		} else {
			writeFileSync(envLocalPath, savedEnvLocal);
		}
	}
};

if (!hasDeployment && local) {
	process.exit(codegenLocally());
}

if (!hasDeployment) {
	const message =
		"convex codegen skipped: no Convex deployment configured (set one up with `bun run dev:setup`, or pass --local for a throwaway local backend). Using the committed convex/_generated.\n";
	if (required) {
		process.stderr.write(message);
		process.exit(1);
	}
	process.stdout.write(message);
	process.exit(0);
}

process.exit(convex(["codegen"]).status ?? 1);
