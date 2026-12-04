import { PIECES_COPY } from "../copy";

/** A settled piece its maker hasn't seen yet, as `pieces.notice.unseen` sends it. */
export type Unseen =
	| { _id: string; state: "ready"; title: string }
	| { _id: string; state: "failed"; released: number };

/**
 * Whether one of the maker's unseen pieces just arrived, to show in the
 * glass banner (#1005). `known` is every unseen piece already accounted
 * for, null until the first load: those were told by push or earlier, so
 * the first load announces nothing. While not `listening` (the app away,
 * the maker on the thread or Your pieces, a sheet up) a new one is only
 * noted, never announced later. Two at once announce the newest. `known`
 * comes back the same set when nothing new came.
 */
export function nextNotice(
	known: ReadonlySet<string> | null,
	unseen: readonly Unseen[] | undefined,
	listening: boolean
): { arrived: Unseen | null; known: ReadonlySet<string> | null } {
	if (unseen === undefined) {
		return { arrived: null, known };
	}
	const fresh = unseen.filter((u) => !known?.has(u._id));
	if (known !== null && fresh.length === 0) {
		return { arrived: null, known };
	}
	const next = new Set(known);
	for (const u of fresh) {
		next.add(u._id);
	}
	return {
		arrived: known !== null && listening ? (fresh[0] ?? null) : null,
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
