import type { ReactNode } from "react";
import { Presets } from "react-native-pulsar";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { useCheckIn } from "../check-in-data";
import { CHECK_IN, HEAVIER_PLACES, PLACES, STILL_PLACES } from "../copy";
import { StepGroup, StepRow } from "./step-row";

const MESSAGE = { fontSize: 14.5, lineHeight: 21 } as const;
const BUTTON = { fontSize: 16 } as const;

export function PlacesStep({
	answer,
	offer,
}: {
	answer: "still_here" | "heavier";
	offer?: ReactNode;
}) {
	const heavier = answer === "heavier";
	return (
		<>
			<StepMessage>
				{heavier ? CHECK_IN.heavierMessage : CHECK_IN.stillMessage}
			</StepMessage>
			<StepGroup>
				<PlaceRows places={heavier ? HEAVIER_PLACES : STILL_PLACES} />
			</StepGroup>
			{offer}
			<NotNow />
		</>
	);
}

/** The step's message, over its rows. */
export function StepMessage({ children }: { children: string }) {
	return (
		<AppText color="muted" style={MESSAGE} variant="callout">
			{children}
		</AppText>
	);
}

/** Today's places, as rows. */
export function PlaceRows({
	places,
}: {
	places: readonly (keyof typeof PLACES)[];
}) {
	const { actions } = useCheckIn();
	return places.map((k) => (
		<StepRow
			care={k === "crisis_resources"}
			icon={PLACES[k].icon}
			key={k}
			onPress={() => actions.go(k)}
			sub={PLACES[k].sub}
			testID={`check-in-place-${k}`}
			title={PLACES[k].title}
		/>
	));
}

/** Not now: closes the check-in, answered. */
export function NotNow() {
	const { actions } = useCheckIn();
	return (
		<PressScale
			className="mt-0.5 h-13.5 items-center justify-center rounded-full bg-surface-secondary"
			haptic={Presets.System.selection}
			onPress={actions.close}
			testID="check-in-not-now"
		>
			<AppText style={BUTTON} variant="body" weight="medium">
				{CHECK_IN.notNow}
			</AppText>
		</PressScale>
	);
}
