import { useState } from "react";
import { ScrollView, type TextInstance, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { AnswerPill } from "@/features/intake/v2/cards/answer-pill";
import {
	buttonOf,
	headingOf,
	isGuess,
	isMany,
	noteOf,
} from "@/features/intake/v2/cards/card-words";
import { InkButton } from "@/features/intake/v2/cards/ink-button";
import {
	answered,
	type Card,
	type Chip,
	type FollowUp,
	type Heard,
	isOn,
} from "@/features/intake/v2/heard";
import { cn } from "@/lib/cn";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";

const LOOSE_EXTRA = 8;

interface Props {
	card: Card;
	/** The answer just tapped, shown on while the card waits to leave. */
	chosen: Chip | null;
	followUp: FollowUp | null;
	heard: Heard;
	onChoose: (chip: Chip) => void;
	onNext: () => void;
	onToggle: (chip: Chip) => void;
	onTop: boolean;
	pill: number;
	readAs: Heard;
	suggested: Heard;
	tight: boolean;
}

/** One question. A single answer moves on by itself; topics, and an answer already there, wait for the button. */
export function AnswerCard({
	card,
	chosen,
	followUp,
	heard,
	onChoose,
	onNext,
	onToggle,
	onTop,
	pill,
	readAs,
	suggested,
	tight,
}: Props) {
	const words = { card, heard, readAs, suggested };
	const many = isMany(card);
	const heading = headingOf(card, followUp);
	const note = noteOf(words);
	const title = useScreenReaderFocus<TextInstance>(onTop);

	// Settled as the card comes to the top, so answering it doesn't move what is under the finger.
	const hasAnswer = answered(heard, card);
	const [wasOnTop, setWasOnTop] = useState(onTop);
	const [came, setCame] = useState(hasAnswer);
	if (wasOnTop !== onTop) {
		setWasOnTop(onTop);
		if (onTop) {
			setCame(hasAnswer);
		}
	}
	const button = many || came;

	return (
		<View className={cn("flex-1 px-3.5 pb-3.5", tight ? "pt-4" : "pt-7")}>
			<ScrollView
				className="-mx-3.5 flex-1 px-3.5"
				contentContainerClassName="grow justify-between pt-1"
				showsVerticalScrollIndicator={false}
			>
				<View className="px-[18px] pb-2">
					<AppText
						accessibilityRole="header"
						className="text-intake-ink"
						ref={title}
						variant={
							tight && heading.variant === "prompt" ? "title" : heading.variant
						}
					>
						{heading.text}
					</AppText>
					{note ? (
						<AppText className="mt-1 text-intake-ink-2" variant="callout">
							{note}
						</AppText>
					) : null}
				</View>
				<View
					className={cn(
						"gap-2",
						many && "flex-row flex-wrap justify-between",
						!button && "pb-1.5"
					)}
				>
					{card.chips.map((chip) => (
						<View className={many ? "w-[48.6%]" : undefined} key={chip.value}>
							<AnswerPill
								guessed={chosen === null && isGuess(words, chip)}
								height={button ? pill : pill + LOOSE_EXTRA}
								label={chip.label}
								many={many}
								on={chosen ? chosen.value === chip.value : isOn(heard, chip)}
								onPress={() => (many ? onToggle(chip) : onChoose(chip))}
							/>
						</View>
					))}
				</View>
			</ScrollView>
			{button ? (
				<InkButton
					className={tight ? "mt-2 min-h-[50px]" : "mt-3"}
					label={buttonOf(words)}
					onPress={onNext}
					outline={!hasAnswer}
				/>
			) : null}
		</View>
	);
}
