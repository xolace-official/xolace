// PROTOTYPE (throwaway, #1290). Take A, "the profile is home": today's shape, redrawn.
// Roster → a full profile page with one button pinned at the bottom. Everything about
// asking this person happens in that button's place:
// - can ask: "Ask to talk"; the first time, a primer sheet sits between it and the send;
// - can't: the refusal, said before you tap, with the one thing to do instead;
// - asked: the request's state (waiting with the time left, declined, ran out, accepted).
// The Connect row ("Waiting") opens this same profile.
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import {
	BACK,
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
	type Take,
	useSeeker,
	xolacerOf,
} from "./use-seeker-proto";

export function TakeA() {
	const s = useSeeker();
	if (s.screen === "roster") {
		return <RosterList onOpen={(x) => actions.go("profile", x.id)} />;
	}
	if (s.screen === "profile" || s.screen === "request") {
		return <Profile />;
	}
	return <ConnectMini take="a" />;
}

/**
 * `sheet`: drawn inside take D's roster sheet, which already sits below the status bar
 * and covers the switcher. `onAsk` replaces the ask button's action there.
 */
export function Profile({
	take = "a",
	sheet,
	onAsk,
}: {
	take?: Take;
	sheet?: boolean;
	onAsk?: () => void;
} = {}) {
	const s = useSeeker();
	const x = xolacerOf(s.xolacerId);
	const insets = useSafeAreaInsets();
	const muted = useTokenColor("muted");
	return (
		<View className="flex-1 bg-background">
			{sheet ? <SheetBack /> : <TopBar onBack={() => actions.go("roster")} />}
			<ScrollView contentContainerClassName="items-center gap-5 px-6 pt-4 pb-72">
				<Head x={x} />
				<Tags tags={x.tags} />
				<AppText center className="px-2" italic variant="quote">
					“{x.bio}”
				</AppText>
				<View className="w-full gap-3 rounded-[24px] bg-surface p-4">
					<View className="flex-row gap-3">
						<Icon color={muted} name="person" size={15} />
						<AppText className="flex-1" color="muted" variant="footnote">
							{x.name} is a trained peer Xolacer, not a therapist. No diagnoses,
							no clinical advice.
						</AppText>
					</View>
					<View className="flex-row gap-3">
						<Icon color={muted} name="lock" size={15} />
						<AppText className="flex-1" color="muted" variant="footnote">
							Private between you two. Never linked to your reflections.
						</AppText>
					</View>
				</View>
				<AppText color="subtle" variant="caption">
					{x.since}
				</AppText>
			</ScrollView>
			<View
				className="absolute right-0 bottom-0 left-0 gap-2 border-separator border-t bg-background px-5 pt-4"
				style={{ paddingBottom: insets.bottom + (sheet ? 12 : 72) }}
			>
				<Answer onAsk={onAsk} take={take} />
			</View>
			{sheet ? null : <PrimerSheet />}
		</View>
	);
}

/** The pinned area: ask, a refusal, or the request's state. */
function Answer({ take, onAsk }: { take: Take; onAsk?: () => void }) {
	const s = useSeeker();
	const x = xolacerOf(s.xolacerId);
	const status = requestTo(s, x);
	const blocker = blockerFor(s, x);
	if (status === "requested") {
		return (
			<>
				<CtaButton
					disabled
					label={`Request sent · ${LEFT_TO_ANSWER}`}
					onPress={() => undefined}
				/>
				<AppText center color="muted" variant="footnote">
					{x.name} has it and can accept when they're ready. We'll let you know
					either way.
				</AppText>
			</>
		);
	}
	if (status === "accepted") {
		return (
			<>
				<CtaButton label="Open chat" onPress={() => openThread(take)} />
				<AppText center color="muted" variant="footnote">
					{x.name} accepted. Say hello when you're ready.
				</AppText>
			</>
		);
	}
	if (status === "declined") {
		const copy = refusalCopy("cooldown", x.name);
		return <RefusalCard copy={copy} onAction={refusalAction(copy)} />;
	}
	if (blocker) {
		const copy = refusalCopy(blocker, x.name);
		return (
			<RefusalCard
				copy={copy}
				onAction={refusalAction(copy)}
				plusSlot={blocker === "seekerLimit" && !s.hasPlus}
			/>
		);
	}
	return (
		<>
			<CtaButton
				label={status === "expired" ? "Ask again" : "Ask to talk"}
				onPress={onAsk ?? actions.ask}
			/>
			<AppText center color="muted" variant="footnote">
				{status === "expired"
					? `Your last request ran out without an answer. ${x.name} may just have been busy.`
					: "They'll get a request and can accept when they're ready."}
			</AppText>
		</>
	);
}

/** Back to the roster, inside take D's sheet. */
function SheetBack() {
	const ink = useTokenColor("accent-ink");
	return (
		<View className="flex-row px-4 pt-5 pb-1">
			<PressScale
				className="flex-row items-center gap-1"
				hitSlop={10}
				onPress={() => actions.go("roster")}
			>
				<Icon color={ink} name={BACK} size={17} />
				<AppText color="accentInk" variant="callout">
					Xolacers
				</AppText>
			</PressScale>
		</View>
	);
}

/** The first time only: today's primer, three lines, the send at the bottom. */
function PrimerSheet() {
	const s = useSeeker();
	const insets = useSafeAreaInsets();
	return (
		<Modal
			animationType="slide"
			onRequestClose={actions.closePrimer}
			transparent
			visible={s.primer}
		>
			<Pressable className="flex-1 bg-black/30" onPress={actions.closePrimer} />
			<View
				className="gap-6 rounded-t-[32px] bg-background px-6 pt-7"
				style={{ borderCurve: "continuous", paddingBottom: insets.bottom + 8 }}
			>
				<View className="gap-1">
					<AppText variant="title">Before you ask</AppText>
					<AppText color="muted" variant="footnote">
						How talking with a Xolacer works. You'll see this once.
					</AppText>
				</View>
				<PrimerLines />
				<CtaButton label="Send request" onPress={actions.send} />
			</View>
		</Modal>
	);
}
