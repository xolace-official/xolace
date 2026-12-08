import { PIECES_COPY } from "../copy";

/** A settled piece its maker hasn't seen yet, as `pieces.notice.unseen` sends it. */
export type Unseen =
	| { _id: string; state: "ready"; title: string }
	| { _id: string; state: "failed"; released: number };

/**
 * Where the maker is when the unseen pieces change: `listen` (elsewhere in
 * the app, so a new one is announced), `away` (the app in the background or
 * just back, or the maker on the thread or Your pieces, where the push or
 * the card itself told them: a new one is only noted, never announced
 * later), or `hold` (a sheet is up and the banner can't draw over it: a new
 * one waits, and is announced once the sheet goes).
 */
export type NoticeMode = "listen" | "away" | "hold";

/**
 * Whether one of the maker's unseen pieces just arrived, to show in the
 * glass banner (#1005). `known` is every unseen piece already accounted
 * for, null until the first load: those were told by push or earlier, so
 * the first load announces nothing, whatever the mode. Two at once announce
 * the newest. `known` comes back the same set when nothing new came.
 */
export function nextNotice(
	known: ReadonlySet<string> | null,
	unseen: readonly Unseen[] | undefined,
	mode: NoticeMode
): { arrived: Unseen | null; known: ReadonlySet<string> | null } {
	if (unseen === undefined) {
		return { arrived: null, known };
	}
	const fresh = unseen.filter((u) => !known?.has(u._id));
	if (known !== null && (fresh.length === 0 || mode === "hold")) {
		return { arrived: null, known };
	}
	const next = new Set(known);
	for (const u of fresh) {
		next.add(u._id);
	}
	return {
		arrived: known !== null && mode === "listen" ? (fresh[0] ?? null) : null,
		known: next,
	};
}

const C = PIECES_COPY.notice;

/** What the banner says: a ready piece by its title, a failed one by its failure line. */
export function noticeOf(u: Unseen): { caption: string; content: string } {
	return u.state === "ready"
		? { caption: C.ready, content: u.title }
		: { caption: C.released(u.released), content: C.failed };
}
