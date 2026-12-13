import type { ReactNode } from "react";
import { AppText } from "@/components/shared/app-text";
import { useCheckIn } from "../check-in-data";
import { HEAVIER_PLACES, NEXT_STEP, STILL_PLACES } from "../copy";
import type { NextStep } from "../use-next-step";
import { NotNow, PlaceRows, StepMessage } from "./places-step";
import { StepGroup, StepRow } from "./step-row";

const KICKER = { fontSize: 12.5 } as const;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A not-good answer's next step from their own memory (#1108): the tool
 * that has helped them, Talk it through and Let it out, then today's places.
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
	const heavier = answer === "heavier";
	const crisisFirst = heavier && state.careful;
	const places = heavier ? HEAVIER_PLACES : STILL_PLACES;
	const { tool } = nextStep;
	return (
		<>
			<StepMessage>
				{heavier ? NEXT_STEP.heavierMessage : NEXT_STEP.stillMessage}
			</StepMessage>
			{crisisFirst ? (
				<StepGroup>
					<PlaceRows places={["crisis_resources"]} />
				</StepGroup>
			) : null}
			<StepGroup>
				<StepRow
					icon={NEXT_STEP.tool.icon}
					onPress={actions.openTool}
					sub={tool.askedAbout ? NEXT_STEP.tool.again : cap(tool.whenToUse)}
					testID="check-in-tool"
					title={tool.name ? cap(tool.name) : NEXT_STEP.tool.unnamed}
				/>
				<StepRow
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
				<PlaceRows
					places={
						crisisFirst
							? places.filter((k) => k !== "crisis_resources")
							: places
					}
				/>
			</StepGroup>
			{offer}
			<NotNow />
		</>
	);
}
