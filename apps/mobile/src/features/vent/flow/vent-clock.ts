import { LIT_MS, replyPace } from "@/features/vent/vent-model";

type Timer = ReturnType<typeof setTimeout>;

export interface VentClock {
	at: (ms: number, fn: () => void) => void;
	clear: () => void;
	readonly live: boolean;
	start: () => void;
	stop: () => void;
}

export function ventClock(
	schedule: (fn: () => void, ms: number) => Timer = setTimeout,
	cancel: (t: Timer) => void = clearTimeout
): VentClock {
	let pending: Timer[] = [];
	let live = true;
	const clear = () => {
		for (const t of pending) {
			cancel(t);
		}
		pending = [];
	};
	return {
		at: (ms, fn) => {
			if (live) {
				pending.push(schedule(fn, ms));
			}
		},
		clear,
		get live() {
			return live;
		},
		start: () => {
			live = true;
		},
		stop: () => {
			live = false;
			clear();
		},
	};
}

export interface ReplySteps {
	begin: (starts: number[]) => void;
	clock: VentClock;
	end: () => void;
	say: (text: string) => void;
	speak: () => Promise<number | null>;
}

export async function playReply(
	words: string[],
	steps: ReplySteps
): Promise<void> {
	const voiceMs = await steps.speak();
	if (!steps.clock.live) {
		return;
	}
	const pace = replyPace(words, voiceMs);
	steps.begin(pace.starts);
	steps.clock.at((pace.starts.at(-1) ?? 0) + LIT_MS, () =>
		steps.say(words.join(" "))
	);
	steps.clock.at(pace.ashAt, steps.end);
}
