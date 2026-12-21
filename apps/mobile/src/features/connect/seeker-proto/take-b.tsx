// PROTOTYPE (throwaway, #1290). Take B, "the chat is home": Signal's message request,
// turned round for the one asking. A roster card opens a short peek; "Message request"
// opens the chat's own screen before it exists. Its empty timeline holds who they are and,
// the first time, the primer as a card. Where the composer will be, a bar: send the request,
// then how it stands. A request has no timeline (ADR 0015), so nothing here is written by
// the seeker; on accept the same place becomes the thread.
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import {
	Head,
	openThread,
	PrimerLines,
	RefusalCard,
	refusalAction,
	Tags,
	TopBar,
} from "./parts/bits";
import { ConnectMini } from "./parts/connect-mini";
import { RosterList } from "./parts/roster-list";
import { LEFT_TO_ANSWER, refusalCopy } from "./seeker-fixtures";
import {
	actions,
	blockerFor,
	requestTo,
	useSeeker,
	xolacerOf,
} from "./use-seeker-proto";

export function TakeB() {
	const s = useSeeker();
	let body = <ConnectMini take="b" />;
	if (s.screen === "roster" || s.screen === "profile") {
		body = <RosterList onOpen={(x) => actions.peek(x.id)} />;
	} else if (s.screen === "request") {
		body = <RequestThread />;
	}
	return (
		<>
			{body}
			<Peek />
		</>
	);
}

/** The roster's peek: enough to decide, and the way into the request. */
function Peek() {
	const s = useSeeker();
	const x = xolacerOf(s.xolacerId);
	const insets = useSafeAreaInsets();
	return (
		<Modal
			animationType="slide"
			onRequestClose={actions.closeSheet}
			transparent
			visible={s.sheet === "peek"}
		>
			<Pressable className="flex-1 bg-black/30" onPress={actions.closeSheet} />
			<View
				className="items-center gap-4 rounded-t-[32px] bg-background px-6 pt-7"
				style={{ borderCurve: "continuous", paddingBottom: insets.bottom + 8 }}
			>
				<Head size={72} x={x} />
				<Tags tags={x.tags} />
				<AppText center color="muted" italic variant="quote">
					“{x.bio}”
				</AppText>
				<View className="w-full pt-2">
					<CtaButton
						label="Message request"
						onPress={() => actions.go("request", x.id)}
					/>
				</View>
			</View>
		</Modal>
	);
}

function RequestThread() {
	const s = useSeeker();
	const x = xolacerOf(s.xolacerId);
	const status = requestTo(s, x);
	const insets = useSafeAreaInsets();
	// The primer shows as a card in the empty thread, the first time, until the request goes.
	const primer = !s.primerSeen && status === null;
	return (
		<View className="flex-1 bg-background">
			<TopBar
				onBack={() => actions.go(status ? "connect" : "roster")}
				title={x.name}
			/>
			<ScrollView contentContainerClassName="grow items-center gap-6 px-6 pt-8 pb-72">
				<Head x={x} />
				<Tags tags={x.tags} />
				<AppText center color="muted" variant="footnote">
					A trained peer Xolacer, not a therapist. {x.since}.
				</AppText>
				{primer ? (
					<View
						className="w-full gap-4 rounded-[24px] bg-surface p-5"
						style={{ borderCurve: "continuous" }}
					>
						<AppText variant="callout" weight="semibold">
							Before you ask
						</AppText>
						<PrimerLines compact />
					</View>
				) : null}
				{status === "requested" ? <SentBubble name={x.name} /> : null}
			</ScrollView>
			<View
				className="absolute right-0 bottom-0 left-0 gap-2 border-separator border-t bg-background px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 72 }}
			>
				<Bar />
			</View>
		</View>
	);
}

/** The request, drawn where the first message will go: a quiet system line, not a bubble. */
function SentBubble({ name }: { name: string }) {
	const muted = useTokenColor("muted");
	return (
		<View className="mt-6 flex-row items-center gap-2 rounded-full bg-surface-secondary px-4 py-2">
			<Icon color={muted} name="clock" size={13} />
			<AppText color="muted" variant="caption">
				You asked {name} to talk · just now
			</AppText>
		</View>
	);
}

/** Where the composer will be. */
function Bar() {
	const s = useSeeker();
	const x = xolacerOf(s.xolacerId);
	const status = requestTo(s, x);
	const blocker = blockerFor(s, x);
	if (status === "requested") {
		return (
			<View className="items-center gap-1 py-1">
				<AppText variant="callout" weight="semibold">
					Waiting for {x.name} · {LEFT_TO_ANSWER}
				</AppText>
				<AppText center color="muted" variant="caption">
					You can write once they accept. We'll let you know either way.
				</AppText>
			</View>
		);
	}
	if (status === "accepted") {
		return <CtaButton label="Say hello" onPress={() => openThread("b")} />;
	}
	if (status === "declined") {
		const copy = refusalCopy("cooldown", x.name);
		return <RefusalCard copy={copy} onAction={refusalAction(copy)} tight />;
	}
	if (blocker) {
		const copy = refusalCopy(blocker, x.name);
		return (
			<RefusalCard
				copy={copy}
				onAction={refusalAction(copy)}
				plusSlot={blocker === "seekerLimit" && !s.hasPlus}
				tight
			/>
		);
	}
	return (
		<>
			<CtaButton
				label={status === "expired" ? "Ask again" : "Send request"}
				onPress={actions.send}
			/>
			<AppText center color="muted" variant="caption">
				{status === "expired"
					? "Your last request ran out after 2 days without an answer."
					: `${x.name} can accept when they're ready. Nothing is sent until then.`}
			</AppText>
		</>
	);
}
