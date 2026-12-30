import { type ChatReportReason, ERROR_CODES } from "@xolace/backend/shared";
import { randomUUID } from "expo-crypto";
import { useNavigation, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { useConnected } from "@/lib/connection/use-connection";
import {
	NEEDS_CONNECTION,
	useNeedsConnection,
} from "@/lib/connection/use-needs-connection";
import { convexErrorCode } from "@/lib/convex-error-code";
import { useKeepsWords, useWordsBack } from "@/lib/use-kept-words";
import { keptIn } from "../asking/use-sheet";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { COPY } from "../copy";
import { leave } from "../leave";
import { pathsIn, type ReportRoute } from "../paths";
import { reportAnswered, reportGoes } from "../rating/report-hold";
import { REPORT } from "./copy";
import type { ReportScreenData } from "./report-data";
import {
	askedOf,
	blockBody,
	goneFrom,
	isComplete,
	leftOf,
	notHeldOf,
	type Refused,
	type Reported,
	reasonsFor,
	refusedBy,
	type Sent,
	sentOf,
} from "./report-model";
import { useReported } from "./use-reported";
import { useTell } from "./use-tell";

function sayFailed(code: string | undefined) {
	if (code === ERROR_CODES.rateLimited) {
		toast(REPORT.tooMany.title, {
			description: REPORT.tooMany.body,
			variant: "danger",
		});
		return;
	}
	toast(REPORT.failed.title, {
		// A code is the server's no, which a better connection wouldn't change.
		description: code ? undefined : REPORT.failed.body,
		variant: "danger",
	});
}

interface Try {
	/** This one, or one before it, asked for the block: they can turn that off once its answer is lost. */
	blocks: boolean;
	/** One for the same report sent again, so that it is one report. */
	id: string;
	of: string;
}

const nextTry = (last: Try, { blocks, of }: Omit<Try, "id">): Try => ({
	blocks: last.blocks || blocks,
	id: last.of === of ? last.id : randomUUID(),
	of,
});

/** What they had put in a sheet that a tapped notification closed. */
interface Unsent {
	/** So that one whose answer was lost, sent again from the next sheet, is still one report. */
	lastTry: Try;
	ofPerson: boolean;
	reason: ChatReportReason | undefined;
	text: string;
	wantsBlock: boolean;
}

/** Longer than a toast stays: for reading that nobody can go to them, and reaching for help. */
const CONCERN_MS = 12_000;

/** In a toast, where they closed the sheet before its answer. */
function thank({ also, concern }: Sent, openHelp: () => void) {
	if (!concern) {
		toast(REPORT.sent.title, also ? { description: also } : {});
		return;
	}
	toast(REPORT.sent.title, {
		action: { label: COPY.help, onPress: openHelp },
		description: also ? `${also}. ${REPORT.sent.concern}` : REPORT.sent.concern,
		ms: CONCERN_MS,
	});
}

/** Reporting someone: what the sheet asks, and what came of it. */
export function useReport(route: ReportRoute): ReportScreenData {
	const router = useRouter();
	const navigation = useNavigation();
	const mine = useChatGeneration();
	const connected = useConnected();
	const needs = useNeedsConnection();
	const found = useReported(route);
	const tell = useTell();
	const sheet = `chat/report|${JSON.stringify(route)}`;
	const back = useWordsBack<Unsent>(sheet);
	/** They report the person, now that the message can't be. */
	const [ofPerson, setOfPerson] = useState(back?.ofPerson ?? false);
	const [reason, setReason] = useState(back?.reason);
	const [text, setText] = useState(back?.text ?? "");
	const [wantsBlock, setWantsBlock] = useState(back?.wantsBlock ?? false);
	/** Held as it was, for a block changes the chat before the answer comes. */
	const [sending, setSending] = useState<Reported | undefined>(undefined);
	const [refused, setRefused] = useState<Refused | undefined>(undefined);
	const [sent, setSent] = useState<Sent | null>(null);
	/** From the first tap: a second can come before the button has drawn that one. */
	const busy = useRef<boolean>(false);
	const lastTry = useRef<Try>(
		back?.lastTry ?? { blocks: false, id: "", of: "" }
	);
	const reported = sending ?? found;
	/** What it was about is gone, so nothing opens this sheet again. */
	const gone = refused === "gone" || reported === null;
	/** Under that reason, or once sent, it says where to find help for whoever they worry about. */
	const showsHelp = sent
		? sent.concern
		: reason === "safety_concern" && Boolean(reported) && !refused;
	useKeepsWords<Unsent>(
		sheet,
		() =>
			// One taken from them can't be opened on again.
			!(sent || gone || reported?.taken) &&
			(reason || text.trim() || wantsBlock)
				? { lastTry: lastTry.current, ofPerson, reason, text, wantsBlock }
				: undefined,
		{ stays: sending !== undefined || showsHelp }
	);
	const isHere = useRef<boolean>(true);
	// biome-ignore lint/plugin/no-unreasoned-effect: remembers that the native sheet has gone, for an answer that comes after it.
	useEffect(() => {
		isHere.current = true;
		return () => {
			isHere.current = false;
		};
	}, []);

	const itemId = ofPerson ? undefined : route.itemId;
	const alsoBlock = wantsBlock && !(reported?.blocked || reported?.taken);

	const close = () => {
		// A second tap comes while the sheet is on its way out.
		if (!navigation.isFocused()) {
			return;
		}
		if (!sent?.blocked || route.conversationId) {
			leave(router);
		} else if (route.requestId) {
			// The request went with the block, so there is nothing beneath to go back to.
			router.dismissTo("/connect");
		} else {
			router.dismissTo({ params: keptIn(route), pathname: "/xolacers" });
		}
	};

	const failed = (error: unknown) => {
		const code = convexErrorCode(error);
		const why = refusedBy(code);
		if (why && isHere.current) {
			setRefused(why);
		} else {
			sayFailed(code);
		}
	};

	const answered = (now: Sent) => {
		setSent(now);
		if (!isHere.current) {
			thank(now, openHelp);
		}
	};

	/** One on its way is as it went: more would be lost, or make another report. */
	const whenStill = (change: () => void) => {
		if (!busy.current) {
			change();
		}
	};

	const openHelp = () => router.push(pathsIn(false).help);
	const chat = route.conversationId ?? "";
	const send = async () => {
		const clerkUserId = ownerOf(mine);
		if (
			!(clerkUserId && reported && isComplete(reason, text)) ||
			busy.current
		) {
			return;
		}
		if (!connected) {
			toast(NEEDS_CONNECTION);
			return;
		}
		const said = {
			alsoBlock,
			otherText: reason === "something_else" ? text.trim() : undefined,
			reason,
		};
		// Not `alsoBlock`, which turns off by itself once a try whose answer was lost has blocked them.
		const of = JSON.stringify([
			said.reason,
			said.otherText,
			wantsBlock,
			itemId,
		]);
		lastTry.current = nextTry(lastTry.current, { blocks: alsoBlock, of });
		const undone = lastTry.current.blocks && !alsoBlock;
		busy.current = true;
		reportGoes(chat);
		setSending(reported);
		try {
			const { blocked } = await tell(
				{ ...route, itemId },
				{ ...said, clerkUserId, clientId: lastTry.current.id }
			);
			if (ownerOf(mine) !== null) {
				answered(sentOf({ blocked, name: reported.name, reason, undone }));
			}
		} catch (error) {
			if (ownerOf(mine) !== null) {
				failed(error);
			}
		}
		reportAnswered(chat, !isHere.current && ownerOf(mine) !== null);
		busy.current = false;
		setSending(undefined);
	};

	const stateNow = (): ReportScreenData["state"] => {
		if (sent) {
			return {
				also: sent.also,
				body: sent.concern ? REPORT.sent.concern : REPORT.sent.body,
				phase: "sent",
			};
		}
		if (gone) {
			return { phase: "gone", ...goneFrom(route) };
		}
		if (!reported) {
			return { phase: "loading" };
		}
		const { blocked, name, place, taken } = reported;
		if (refused === "not held") {
			return {
				...notHeldOf(reported, itemId !== undefined),
				phase: "not held",
			};
		}
		return {
			...askedOf(reported, itemId !== undefined),
			block:
				blocked || taken
					? undefined
					: { body: blockBody(name, place), on: wantsBlock },
			canSend: isComplete(reason, text),
			left: leftOf(text),
			name,
			needs,
			phase: "asking",
			reason,
			reasons: reasonsFor(reported),
			sending: sending !== undefined,
			text,
		};
	};

	return {
		actions: {
			block: (on) => whenStill(() => setWantsBlock(on)),
			choose: (one) => whenStill(() => setReason(one)),
			close,
			openHelp,
			reportThem: () => {
				setOfPerson(true);
				setRefused(undefined);
			},
			send,
			write: (words) => whenStill(() => setText(words)),
		},
		state: stateNow(),
	};
}
