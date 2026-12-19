/**
 * `.xolace/setup-{running,done,failed}`: which `setup:worktree` run holds this
 * worktree. `setup-running` names its PID and is created exclusively, so a second
 * run waits for a live one instead of racing its `bun install`. A PID that no
 * longer runs (a killed or crashed setup) frees the worktree.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { STATE_DIR } from "./workspace";

const MARKERS = ["setup-running", "setup-done", "setup-failed"] as const;
export type Marker = (typeof MARKERS)[number];

/** How long a run waits for another before giving up; an install takes minutes. */
const WAIT_MS = 15 * 60 * 1000;
const POLL_MS = 1000;
/** A synchronous sleep: setup runs start to end without an event loop turn. */
const PAUSE = new Int32Array(new SharedArrayBuffer(4));

const PID_LINE = /^pid (\d+)$/m;

const pidOf = (body: string): number | undefined => {
	const match = PID_LINE.exec(body);
	return match ? Number(match[1]) : undefined;
};

/** EPERM: the process exists but belongs to someone else, so it still runs. */
const isAlive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
};

const readOrEmpty = (file: string): string => {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return "";
	}
};

const markerBody = (body: string) => `${new Date().toISOString()}\n${body}\n`;

/** Replaces whichever marker is there; only the run holding the worktree calls it. */
export const writeMarker = (root: string, marker: Marker, body: string) => {
	const dir = join(root, STATE_DIR);
	mkdirSync(dir, { recursive: true });
	for (const other of MARKERS) {
		rmSync(join(dir, other), { force: true });
	}
	writeFileSync(join(dir, marker), markerBody(body));
};

/**
 * Takes the worktree for this process: creates `setup-running` unless a live run
 * holds it, waiting up to 15 minutes for that run to end. Throws on timeout and
 * leaves the other run's marker alone.
 */
export const holdWorktree = (root: string, log: (line: string) => void) => {
	const dir = join(root, STATE_DIR);
	const running = join(dir, "setup-running");
	mkdirSync(dir, { recursive: true });
	const deadline = Date.now() + WAIT_MS;
	let waitingOn: number | undefined;
	for (;;) {
		try {
			writeFileSync(running, markerBody(`pid ${process.pid}`), { flag: "wx" });
			break;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
				throw error;
			}
		}
		const body = readOrEmpty(running);
		const pid = pidOf(body);
		if (pid === undefined || !isAlive(pid)) {
			// Re-read first: another waiter may have just taken it.
			if (readOrEmpty(running) === body) {
				rmSync(running, { force: true });
				log(
					`setup: cleared a stale ${STATE_DIR}/setup-running (pid ${pid ?? "?"})`
				);
			}
			continue;
		}
		if (Date.now() > deadline) {
			throw new Error(
				`setup:worktree (pid ${pid}) still holds this worktree after 15 minutes; check it, or stop it and run again`
			);
		}
		if (waitingOn !== pid) {
			log(`setup: waiting for setup:worktree (pid ${pid}) to finish here`);
			waitingOn = pid;
		}
		Atomics.wait(PAUSE, 0, 0, POLL_MS);
	}
	for (const other of MARKERS) {
		if (other !== "setup-running") {
			rmSync(join(dir, other), { force: true });
		}
	}
};
