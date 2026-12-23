import type { ReactNode } from "react";
import { AppText } from "@/components/shared/app-text";
import { offerSub } from "@/lib/kit-offer/kit-offer";
import { useCheckIn } from "../check-in-data";
import { NEXT_STEP } from "../copy";
import { ownStepOf, sentence, toolTitle } from "../next-step-model";
import type { NextStep } from "../use-next-step";
import { NotNow, PlaceRows, StepMessage } from "./places-step";
import { StepGroup, StepRow } from "./step-row";

const KICKER = { fontSize: 12.5 } as const;

/**
 * A not-good answer's next step from their own memory (#1108): the tool
 * that has helped them (when there is one besides the one that just didn't),
 * or one kit item to try in its place (#1251), Talk it through and Let it
 * out, then today's places.
 * A careful check-in (acute or from an escalation) answered heavier puts
 * crisis resources first.
 */
export function OwnStep({
	answer,
	nextStep,
	offer,
}: {
	answer: "still_here" | "heavier";
	nextStep: NonNullable<NextStep>;
	offer?: ReactNode;
}) {
	const { state, actions } = useCheckIn();
	const { kitItem, tool } = nextStep;
	const { crisisFirst, message, places } = ownStepOf(
		answer,
		state.careful,
		nextStep
	);
	return (
		<>
			<StepMessage>{message}</StepMessage>
			{crisisFirst ? (
				<StepGroup>
					<PlaceRows places={["crisis_resources"]} />
				</StepGroup>
			) : null}
			<StepGroup>
				{kitItem ? (
					<StepRow
						icon={NEXT_STEP.kitItem.icon}
						onPress={actions.tryKitItem}
						sub={offerSub(kitItem)}
						tag={NEXT_STEP.kitItem.tag}
						testID="check-in-kit-item"
						title={sentence(kitItem.name)}
					/>
				) : null}
				{tool && !kitItem ? (
					<StepRow
						icon={NEXT_STEP.tool.icon}
						onPress={actions.openTool}
						sub={
							tool.askedAbout ? NEXT_STEP.tool.again : sentence(tool.whenToUse)
						}
						testID="check-in-tool"
						title={toolTitle(tool)}
					/>
				) : null}
				<StepRow
					busy={state.talking}
					icon={NEXT_STEP.talk.icon}
					onPress={actions.talk}
					sub={NEXT_STEP.talk.sub}
					testID="check-in-talk"
					title={NEXT_STEP.talk.title}
				/>
				<StepRow
					icon={NEXT_STEP.vent.icon}
					onPress={actions.letItOut}
					sub={NEXT_STEP.vent.sub}
					testID="check-in-step-vent"
					title={NEXT_STEP.vent.title}
				/>
			</StepGroup>
			<AppText
				className="mt-1"
				color="subtle"
				style={KICKER}
				variant="footnote"
			>
				{NEXT_STEP.others}
			</AppText>
			<StepGroup>
				<PlaceRows places={places} />
			</StepGroup>
			{offer}
			<NotNow />
		</>
	);
}
