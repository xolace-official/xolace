import { usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { GlassBanner } from "@/components/shared/glass-banner";
import { useAppActive } from "@/components/shared/use-app-active";
import { sendRoute } from "@/lib/navigation-gate";
import { PIECES_COPY } from "../copy";
import {
	type NoticeMode,
	nextNotice,
	noticeOf,
	type Unseen,
} from "./notice-model";
import { useNoticeShown, useUnseenPieces } from "./use-notice";

/** Your pieces and the thread: there the card itself changes, so no banner. */
const OWN_PATHS: ReadonlySet<string> = new Set(["/make", "/pieces/compose"]);
/**
 * Back from the background, pieces that settled meanwhile were told by push;
 * the query may deliver them a moment after the app is active again.
 */
const RESUME_GRACE_MS = 3000;

function modeOf(away: boolean, sheet: boolean): NoticeMode {
	if (away) {
		return "away";
	}
	return sheet ? "hold" : "listen";
}

/**
 * The glass banner for a piece that became ready, or didn't come through,
 * while the maker was elsewhere in the app (#1005); the push is suppressed
 * in the foreground. A tap opens the thread at that piece; nothing plays.
 */
export function PieceNoticeHost({
	isPresented,
}: {
	isPresented: (pathname: string) => boolean;
}) {
	const unseen = useUnseenPieces();
	const pathname = usePathname();
	const active = useAppActive();
	const own = OWN_PATHS.has(pathname);
	// Hosts can't draw over a presented screen: the banner waits for it to go.
	const sheet = !own && isPresented(pathname);
	const covered = own || sheet;

	const [wasActive, setWasActive] = useState(active);
	const [settling, setSettling] = useState(false);
	if (active !== wasActive) {
		setWasActive(active);
		setSettling(active);
	}
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that ends the grace after the app resumes.
	useEffect(() => {
		if (!settling) {
			return;
		}
		const timer = setTimeout(() => setSettling(false), RESUME_GRACE_MS);
		return () => clearTimeout(timer);
	}, [settling]);

	const [known, setKnown] = useState<ReadonlySet<string> | null>(null);
	const [shown, setShown] = useState<Unseen | null>(null);
	const next = nextNotice(
		known,
		unseen,
		modeOf(!active || settling || own, sheet)
	);
	if (next.known !== known) {
		setKnown(next.known);
		if (next.arrived) {
			setShown(next.arrived);
		}
	}
	if (shown && covered) {
		setShown(null);
	}
	useNoticeShown(shown);

	if (!shown) {
		return null;
	}
	const { caption, content } = noticeOf(shown);
	const piece = shown._id;
	return (
		<GlassBanner
			caption={caption}
			content={content}
			hint={PIECES_COPY.notice.listen}
			key={piece}
			onDismiss={() => setShown(null)}
			onPress={() =>
				sendRoute({
					action: "navigate",
					href: {
						params: { from: "banner", notice: shown.state, piece },
						pathname: "/pieces/compose",
					},
				})
			}
		/>
	);
}
