import { createContext, type ReactNode, use } from "react";
import type { Chip } from "@/features/intake/v2/heard";
import type { IntakeV2State, PlusOutcome } from "@/features/intake/v2/machine";
import type { MicFailure } from "@/lib/speech/use-listen-take";

export interface Intake {
	actions: {
		/** Gives a one-answer card its answer and moves on. */
		answerCard: (chip: Chip) => void;
		openFailed: (label: string) => void;
		back: () => void;
		continueFromSafety: () => void;
		draft: (text: string) => void;
		exitPlus: (outcome: PlusOutcome) => void;
		exitPlusToSafety: (outcome?: "purchased") => void;
		keepName: () => void;
		listened: (transcript: string) => void;
		micFailed: (reason: MicFailure) => void;
		nextCard: () => void;
		pick: (chip: Chip) => void;
		rename: (name: string) => void;
		reply: (text: string) => void;
		send: () => void;
		skip: () => void;
		skipCard: () => void;
		storeCall: (active: boolean) => void;
		talk: () => void;
		type: () => void;
	};
	state: IntakeV2State;
}

const IntakeContext = createContext<Intake | null>(null);

export function IntakeProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: Intake;
}) {
	return <IntakeContext value={value}>{children}</IntakeContext>;
}

export function useIntake(): Intake {
	const intake = use(IntakeContext);
	if (!intake) {
		throw new Error("useIntake needs an IntakeProvider above it");
	}
	return intake;
}
