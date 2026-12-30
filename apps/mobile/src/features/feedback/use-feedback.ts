import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { router, useNavigation } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useState } from "react";
import { goBack } from "@/components/shared/back-button";
import { toast } from "@/components/shared/toast";
import { onceInFront } from "@/lib/age-ask";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import {
	trackFeedbackSubmitted,
	trackWhatsNewOpened,
} from "@/lib/feedback-analytics";
import { dropWords, holdWords } from "@/lib/kept-words";
import { LATEST_RELEASE } from "@/lib/release-notes";
import { useKeepsWords, useWordsBack, useWordsKey } from "@/lib/use-kept-words";
import { useAppStore } from "@/store/store";
import { FEEDBACK_COPY } from "./copy";
import type { FeedbackScreen } from "./feedback-data";
import { dropSentDraft, type FeedbackDraft } from "./feedback-draft";
import {
	errorMessageOf,
	type FeedbackKind,
	type FeedbackStart,
	type FeedbackStep,
} from "./feedback-model";
import { useDiscardCheck } from "./use-discard-check";
import { useFeedbackContext } from "./use-feedback-context";

export function useFeedback(
	start: FeedbackStart,
	openedFrom: string | undefined
): FeedbackScreen {
	const posthog = usePostHog();
	const navigation = useNavigation();
	const whatsNewSeen = useAppStore(
		(s) => s.ratings.seen?.includes(LATEST_RELEASE.id) ?? false
	);
	const subject = start.step === "report" ? start.subject : undefined;
	// About whom, so one person's words never come back in another's.
	const sheet = `feedback|${subject?.profileId ?? ""}`;
	const key = useWordsKey(sheet);
	const draft = useWordsBack<FeedbackDraft>(sheet);
	const [cleared, setCleared] = useState(false);
	/** Where, and about which chat, their words were written. New words are about here. */
	const { conversationId, from } = (cleared ? undefined : draft) ?? {
		conversationId: subject?.conversationId,
		from: openedFrom,
	};
	const context = useFeedbackContext(from);
	const [step, setStep] = useState<FeedbackStep>(draft ? "report" : start.step);
	const [kind, setKind] = useState<FeedbackKind>(
		draft?.kind ?? (start.step === "report" ? start.kind : "bug")
	);
	const [text, setText] = useState(draft?.text ?? "");
	// "May we email you about this?" starts at no (#1067).
	const [mayContact, setMayContact] = useState(draft?.mayContact ?? false);
	const [saving, setSaving] = useState(false);
	const [sent, setSent] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const written = text.trim().length > 0 && !sent;
	const liftGuard = useDiscardCheck(written, {
		onDiscard: () => {
			if (key) {
				dropWords(key);
			}
		},
		onLost: () => {
			if (key) {
				holdWords(key, {
					conversationId,
					from,
					kind,
					mayContact,
					text,
				} satisfies FeedbackDraft);
			}
		},
	});
	useKeepsWords<FeedbackDraft>(
		sheet,
		() =>
			written ? { conversationId, from, kind, mayContact, text } : undefined,
		{ onKept: liftGuard, stays: saving }
	);
	// Closes once the discard check has let go of what was sent.
	// biome-ignore lint/plugin/no-unreasoned-effect: navigates back (expo-router) once the commit that lifts the discard guard has landed.
	useEffect(() => {
		if (sent) {
			onceInFront(navigation, goBack);
		}
	}, [navigation, sent]);

	const submit = useMutation(api.productFeedback.submit);
	const canSubmit = useStableQuery(
		api.productFeedback.canSubmit,
		step === "report" ? { kind } : "skip"
	);
	const limited = canSubmit === false;

	const send = async () => {
		if (saving || !text.trim() || limited) {
			return;
		}
		const sentText = text.trim();
		setSaving(true);
		setError(null);
		try {
			await submit({
				context,
				conversationId,
				kind,
				mayContact,
				subjectProfileId: subject?.profileId,
				text: sentText,
			});
			// A sheet swiped shut while sending held these words: they're sent.
			dropSentDraft(key, sentText);
			trackFeedbackSubmitted(posthog, kind, context.route);
			toast(FEEDBACK_COPY.report.thanks, {
				description: FEEDBACK_COPY.report[kind].sent,
			});
			setSent(true);
		} catch (e) {
			setError(errorMessageOf(e, kind));
		} finally {
			setSaving(false);
		}
	};

	return {
		actions: {
			back: () => {
				setStep("menu");
				setError(null);
			},
			openReport: (k) => {
				setKind(k);
				setStep("report");
			},
			openWhatsNew: () => {
				trackWhatsNewOpened(posthog);
				router.push("/ratings/whats-new");
			},
			send,
			setKind,
			// The choice that was sent stays put while it's sending.
			setMayContact: (v) => {
				if (!saving) {
					setMayContact(v);
				}
			},
			setText: (t) => {
				setText(t);
				if (!t.trim()) {
					setCleared(true);
				}
				setError(null);
			},
		},
		state: {
			canGoBack: start.step === "menu" && step !== "menu",
			error,
			kind,
			limited,
			mayContact,
			saving,
			step,
			subjectName: subject?.name ?? null,
			text,
			whatsNewUnseen: !whatsNewSeen,
		},
	};
}
