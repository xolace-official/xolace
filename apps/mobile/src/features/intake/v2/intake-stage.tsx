import { useEffect, useEffectEvent, useState } from "react";
import { View } from "react-native";
import {
	useSafeAreaFrame,
	useSafeAreaInsets,
} from "react-native-safe-area-context";
import { SafetyStep } from "@/components/shared/safety-step";
import { ScreenStatusBar } from "@/components/shared/screen-status-bar";
import type { Mood } from "@/components/xolace-face/pose";
import { ideaAt, ideaIndex } from "@/features/intake/name-ideas";
import { AskStep } from "@/features/intake/v2/ask-step";
import { AnswerCard } from "@/features/intake/v2/cards/answer-card";
import { Deck, type DeckPlace } from "@/features/intake/v2/cards/deck";
import {
	type FluxPlace,
	intakeLayout,
} from "@/features/intake/v2/cards/layout";
import { SortingWords } from "@/features/intake/v2/cards/sorting-words";
import { TakeCard } from "@/features/intake/v2/cards/take-card";
import { TypeCard } from "@/features/intake/v2/cards/type-card";
import { CARDS, type Chip } from "@/features/intake/v2/heard";
import { useIntake } from "@/features/intake/v2/intake-data";
import { IntakeTop } from "@/features/intake/v2/intake-top";
import {
	canGoBack,
	type IntakeV2State,
	type IntakeV2Step,
	micOn,
} from "@/features/intake/v2/machine";
import { NamePhotos } from "@/features/intake/v2/name/name-photos";
import { NameStep } from "@/features/intake/v2/name/name-step";
import { StageFlux } from "@/features/intake/v2/stage-flux";
import { useOpening } from "@/features/intake/v2/use-opening";
import { useBackHandler } from "@/lib/use-back-handler";
import { useTokenColor } from "@/lib/use-token-color";

/** Long enough to see the answer taken before the card leaves. */
const CHOSEN_MS = 430;

const FLUX_AT: Partial<Record<IntakeV2Step, FluxPlace>> = {
	ask: "ask",
	done: "name",
	interpret: "sorting",
	name: "name",
	type: "typing",
};

const naming = ({ step }: IntakeV2State) => step === "name" || step === "done";

function deckPlace(state: IntakeV2State): DeckPlace {
	switch (state.step) {
		case "listen":
		case "heard":
			return "open";
		case "type":
			return "typing";
		case "interpret":
			return "sorting";
		case "name":
		case "done":
			// Dealt away one by one, unless the cards were never out.
			return state.mode === "skipped" || state.safetyRouted ? "away" : "open";
		default:
			return "away";
	}
}

function topCard(state: IntakeV2State): number {
	if (state.step === "heard") {
		return state.card;
	}
	return naming(state) && deckPlace(state) === "open" ? CARDS.length : 0;
}

function countAt(state: IntakeV2State): number | null {
	if (state.step === "heard") {
		return state.card + 1;
	}
	return naming(state) ? CARDS.length + 1 : null;
}

/** Everything but the Xolace+ step, on one page, so Flux and the cards carry over between steps. */
export function IntakeStage() {
	const { actions, state } = useIntake();
	const layout = intakeLayout(useSafeAreaFrame(), useSafeAreaInsets());
	const photoInk = useTokenColor("intake-photo-ink");
	const opening = useOpening();
	const [idea, setIdea] = useState(() => ideaIndex(state.name));
	const { step } = state;

	const [chosen, setChosen] = useState<Chip | null>(null);
	const onChosen = useEffectEvent((chip: Chip) => {
		setChosen(null);
		actions.answerCard(chip);
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that shows the tapped answer on before its card leaves.
	useEffect(() => {
		if (!chosen) {
			return;
		}
		const timer = setTimeout(() => onChosen(chosen), CHOSEN_MS);
		return () => clearTimeout(timer);
	}, [chosen]);

	const canBack = canGoBack(state);
	const back = () => {
		setChosen(null);
		opening.setReply(null);
		actions.back();
	};
	// Android's back never leaves the intake: it goes a step back, or does nothing.
	useBackHandler(true, () => {
		if (canBack) {
			back();
		}
	});

	const mood = (): Mood => {
		if (step === "ask") {
			return opening.mood;
		}
		if (step === "listen" || step === "interpret") {
			return step === "listen" ? "listening" : "thinking";
		}
		return chosen || naming(state) ? "happy" : "idle";
	};

	const written = (index: number) => {
		const card = CARDS[index];
		if (index === 0 && step === "listen") {
			return (
				<TakeCard onDone={actions.listened} onUnavailable={actions.micFailed} />
			);
		}
		if (index === 0 && step === "type") {
			return (
				<TypeCard
					draft={state.draft}
					listenFailed={state.listenFailed}
					onChange={actions.draft}
					onSend={actions.send}
					onTalk={micOn(state) ? actions.talk : null}
					tight={layout.tight}
				/>
			);
		}
		if (card && step === "heard" && index <= state.card) {
			const onTop = index === state.card;
			return (
				<AnswerCard
					card={card}
					chosen={onTop ? chosen : null}
					followUp={state.followUp}
					heard={state.heard}
					onChoose={setChosen}
					onNext={() => {
						// A pill just tapped is about to move on by itself.
						if (!chosen) {
							actions.nextCard();
						}
					}}
					onToggle={actions.pick}
					onTop={onTop}
					pill={layout.pill}
					readAs={state.readAs}
					suggested={state.suggested}
					tight={layout.tight}
				/>
			);
		}
		return null;
	};

	return (
		<View className="flex-1 bg-background">
			{naming(state) ? (
				<>
					<ScreenStatusBar style="light" />
					<NamePhotos at={idea} />
				</>
			) : null}
			<StageFlux
				mood={mood()}
				shown={step !== "safety"}
				spot={layout.flux[FLUX_AT[step] ?? "open"]}
			/>
			<View className="absolute inset-0" pointerEvents="box-none">
				{step === "ask" ? (
					<AskStep flux={layout.flux.ask} opening={opening} />
				) : null}
				{step === "interpret" ? (
					<SortingWords top={layout.sortingWords} />
				) : null}
				{step === "safety" ? <Safety /> : null}
				{naming(state) ? (
					<NameStep
						flux={layout.flux.name}
						onShift={(by) => {
							setIdea(idea + by);
							actions.rename(ideaAt(idea + by));
						}}
					/>
				) : null}
			</View>
			<Deck layout={layout} place={deckPlace(state)} top={topCard(state)}>
				{written}
			</Deck>
			<IntakeTop
				at={countAt(state)}
				onBack={canBack ? back : null}
				onSkip={step === "heard" && !chosen ? actions.skipCard : null}
				tint={naming(state) ? photoInk : undefined}
			/>
		</View>
	);
}

function Safety() {
	const { actions, state } = useIntake();
	const insets = useSafeAreaInsets();
	return (
		<View
			className="flex-1 bg-background"
			style={{ paddingBottom: insets.bottom, paddingTop: insets.top }}
		>
			<SafetyStep
				onContinue={actions.continueFromSafety}
				onOpenFailed={actions.openFailed}
				resources={state.resources}
			/>
		</View>
	);
}
