// PROTOTYPE (throwaway, #1290). Take C, "never leave Connect": the roster is one sheet
// over Connect, and everything happens in it.
// - Refusals come first: what stops you asking anyone (3 chats, 2 waiting) is a banner on
//   top of the roster and every ask is off; what stops you asking one person is said on
//   their card.
// - A card opens in place to the full profile and "Ask".
// - The first time, the primer is three short pages in the same sheet, the last one sends.
// - Sent, the sheet closes and the request waits in a strip pinned over Connect.
import { useState } from "react";
import { Modal, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { RefusalCard, refusalAction } from "./parts/bits";
import { ConnectMini } from "./parts/connect-mini";
import { RosterCard } from "./parts/roster-list";
import { PRIMER, refusalCopy, XOLACERS } from "./seeker-fixtures";
import {
	actions,
	blockerFor,
	requestTo,
	useSeeker,
	xolacerOf,
} from "./use-seeker-proto";

export function TakeC() {
	const s = useSeeker();
	return (
		<>
			<ConnectMini take="c" />
			<Modal
				animationType="slide"
				onRequestClose={() => actions.go("connect")}
				presentationStyle="pageSheet"
				visible={s.screen !== "connect"}
			>
				{s.primer ? <PrimerPages /> : <RosterSheet />}
			</Modal>
		</>
	);
}

/** `onOpen`: a card opens the Xolacer's page (take D) instead of opening in place. */
export function RosterSheet({
	onOpen,
}: {
	onOpen?: (id: string) => void;
} = {}) {
	const s = useSeeker();
	const [open, setOpen] = useState<string | null>(null);
	const everyone =
		s.refusal === "seekerLimit" || s.refusal === "pending" ? s.refusal : null;
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="gap-3 px-4 pt-6 pb-16"
		>
			<View className="flex-row items-center justify-between pb-1">
				<AppText variant="title">Find a Xolacer</AppText>
				<PressScale onPress={() => actions.go("connect")}>
					<AppText color="accentInk" variant="callout" weight="semibold">
						Done
					</AppText>
				</PressScale>
			</View>
			{everyone ? (
				<RefusalCard
					copy={refusalCopy(everyone, "")}
					onAction={() => actions.go("connect")}
					plusSlot={everyone === "seekerLimit" && !s.hasPlus}
				/>
			) : (
				<AppText className="px-1" color="muted" variant="footnote">
					Trained peers, not therapists or AI. Ask one; they answer when they
					can.
				</AppText>
			)}
			{XOLACERS.map((x) => (
				<Animated.View key={x.id} layout={LinearTransition}>
					<RosterCard
						onPress={() =>
							onOpen ? onOpen(x.id) : setOpen(open === x.id ? null : x.id)
						}
						x={x}
					>
						<CardFoot expanded={!onOpen && open === x.id} id={x.id} />
					</RosterCard>
				</Animated.View>
			))}
		</ScrollView>
	);
}

/** Under a card: a one-line reason when closed; opened, the rest of the profile and Ask. */
function CardFoot({ id, expanded }: { id: string; expanded: boolean }) {
	const s = useSeeker();
	const x = xolacerOf(id);
	const blocker = blockerFor(s, x);
	const status = requestTo(s, x);
	const own =
		blocker === "cooldown" || blocker === "left" || blocker === "notTaking"
			? blocker
			: null;
	if (!expanded) {
		const note =
			status === "requested"
				? "You asked · waiting"
				: own
					? refusalCopy(own, x.name).title
					: null;
		return note ? (
			<AppText color="subtle" variant="caption" weight="semibold">
				{note}
			</AppText>
		) : null;
	}
	return (
		<Animated.View className="gap-3 pt-1" entering={FadeIn.duration(180)}>
			<AppText color="muted" variant="footnote">
				{x.name} is a trained peer Xolacer, not a therapist. {x.since}. Private
				between you two.
			</AppText>
			{status === "requested" ? (
				<AppText center color="muted" variant="footnote">
					You asked {x.name}. The request waits on Connect.
				</AppText>
			) : own ? (
				<RefusalCard
					copy={refusalCopy(own, x.name)}
					onAction={refusalAction(refusalCopy(own, x.name))}
					tight
				/>
			) : (
				<CtaButton
					disabled={blocker !== null}
					label={status === "expired" ? `Ask ${x.name} again` : `Ask ${x.name}`}
					onPress={() => {
						actions.open(x.id);
						if (s.primerSeen) {
							sendAndClose();
						} else {
							actions.ask();
						}
					}}
				/>
			)}
		</Animated.View>
	);
}

export function sendAndClose() {
	actions.send();
	actions.go("connect");
}

/** The primer as three pages in the sheet. Swipe through; the last one sends. */
export function PrimerPages() {
	const { width } = useWindowDimensions();
	const [page, setPage] = useState(0);
	const ink = useTokenColor("accent-ink");
	return (
		<View className="flex-1 bg-background pt-6 pb-12">
			<View className="flex-row items-center justify-between px-5">
				<PressScale onPress={actions.closePrimer}>
					<AppText color="accentInk" variant="callout">
						Back
					</AppText>
				</PressScale>
				<AppText color="muted" variant="caption" weight="semibold">
					{page + 1} of {PRIMER.length}
				</AppText>
			</View>
			<ScrollView
				horizontal
				onMomentumScrollEnd={(e) =>
					setPage(Math.round(e.nativeEvent.contentOffset.x / width))
				}
				pagingEnabled
				showsHorizontalScrollIndicator={false}
			>
				{PRIMER.map((p) => (
					<View
						className="items-center justify-center gap-4 px-10"
						key={p.title}
						style={{ width }}
					>
						<Icon color={ink} name={p.icon} size={44} />
						<AppText center variant="title">
							{p.title}
						</AppText>
						<AppText center color="muted" variant="body">
							{p.body}
						</AppText>
					</View>
				))}
			</ScrollView>
			<View className="gap-3 px-5">
				<View className="flex-row justify-center gap-1.5">
					{PRIMER.map((p, i) => (
						<View
							className={
								i === page
									? "h-1.5 w-4 rounded-full bg-accent"
									: "h-1.5 w-1.5 rounded-full bg-separator"
							}
							key={p.title}
						/>
					))}
				</View>
				<CtaButton
					disabled={page < PRIMER.length - 1}
					label={page < PRIMER.length - 1 ? "Swipe to read on" : "Send request"}
					onPress={sendAndClose}
				/>
			</View>
		</View>
	);
}
