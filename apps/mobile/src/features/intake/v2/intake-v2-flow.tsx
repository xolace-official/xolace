import type { ComponentType } from "react";
import { IntakeProvider, useIntake } from "@/features/intake/v2/intake-data";
import { IntakeStage } from "@/features/intake/v2/intake-stage";
import {
	firstAnswerToOffer,
	type PlusOutcome,
} from "@/features/intake/v2/machine";
import { useIntakeFlow } from "@/features/intake/v2/use-intake-flow";
import { useBackHandler } from "@/lib/use-back-handler";

const stay = () => undefined;

/** The Xolace+ step, which lives in `plus`; the `(intake)/flux` route passes it in. */
export interface PlusOfferProps {
	answer: string;
	busy: boolean;
	onExit: (outcome: PlusOutcome) => void;
	onSafetyExit: (outcome?: "purchased") => void;
	onStoreCall: (active: boolean) => void;
}

interface Props {
	initialName: string;
	PlusOffer: ComponentType<PlusOfferProps>;
}

export function IntakeV2Flow({ initialName, PlusOffer }: Props) {
	const intake = useIntakeFlow(initialName);
	return (
		<IntakeProvider value={intake}>
			<Steps PlusOffer={PlusOffer} />
		</IntakeProvider>
	);
}

function Steps({ PlusOffer }: Pick<Props, "PlusOffer">) {
	const { actions, state } = useIntake();
	const busy = state.step === "done";
	const offering =
		state.step === "plus" || (busy && state.plusShown && !state.safetyRouted);
	// The offer has its own way out; Android's back must not leave the intake from it.
	useBackHandler(offering, stay);
	if (!offering) {
		return <IntakeStage />;
	}
	return (
		<PlusOffer
			answer={firstAnswerToOffer(state)}
			busy={busy}
			onExit={(outcome) => busy || actions.exitPlus(outcome)}
			onSafetyExit={(outcome) => busy || actions.exitPlusToSafety(outcome)}
			onStoreCall={actions.storeCall}
		/>
	);
}
