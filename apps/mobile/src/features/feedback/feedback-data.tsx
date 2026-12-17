import { createContext, type ReactNode, use } from "react";
import type {
	FeedbackKind,
	FeedbackStart,
	FeedbackStep,
} from "./feedback-model";
import { useFeedback } from "./use-feedback";

export interface FeedbackState {
	canGoBack: boolean;
	error: string | null;
	kind: FeedbackKind;
	limited: boolean;
	/** The answer to "May we email you about this?"; starts at no. */
	mayContact: boolean;
	saving: boolean;
	step: FeedbackStep;
	subjectName: string | null;
	text: string;
	whatsNewUnseen: boolean;
}

export interface FeedbackActions {
	back: () => void;
	openReport: (kind: "bug" | "idea") => void;
	openWhatsNew: () => void;
	send: () => void;
	setKind: (kind: "bug" | "idea") => void;
	setMayContact: (mayContact: boolean) => void;
	setText: (text: string) => void;
}

export interface FeedbackScreen {
	actions: FeedbackActions;
	state: FeedbackState;
}

const FeedbackContext = createContext<FeedbackScreen | null>(null);

export function FeedbackProvider({
	value,
	children,
}: {
	value: FeedbackScreen;
	children: ReactNode;
}) {
	return <FeedbackContext value={value}>{children}</FeedbackContext>;
}

export function useFeedbackScreen(): FeedbackScreen {
	const screen = use(FeedbackContext);
	if (!screen) {
		throw new Error("useFeedbackScreen must be used inside FeedbackData");
	}
	return screen;
}

export function FeedbackData({
	start,
	from,
	children,
}: {
	start: FeedbackStart;
	from: string | undefined;
	children: ReactNode;
}) {
	return (
		<FeedbackProvider value={useFeedback(start, from)}>
			{children}
		</FeedbackProvider>
	);
}
