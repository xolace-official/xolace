import { useAuth } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import { useAppStore } from "@/store/store";

export type FollowUpTier = "acute" | "elevated" | "standard";

const NOT_ENABLED = "Is DEV_TOOLS_ENABLED set?";
const why = (e: unknown) => (e instanceof Error ? e.message : NOT_ENABLED);
const failed = (message: string) => (e: unknown) =>
	toast(message, { description: why(e), variant: "danger" });

export function useDevTools() {
	const { userId } = useAuth();
	const setStreak = useMutation(api.devTools.setStreak);
	const seedFollowUpCard = useMutation(api.devTools.seedFollowUpCard);
	const seedHelpingTools = useMutation(api.devTools.seedHelpingTools);
	const seedToolCheckIn = useMutation(api.devTools.seedToolCheckIn);
	const seedKitOffer = useMutation(api.devTools.seedKitOffer);
	const bringBackKitOffer = useMutation(api.devTools.bringBackKitOffer);
	const seedEventCheckIn = useMutation(api.devTools.seedEventCheckIn);
	const seedMomentCheckIn = useMutation(api.devTools.seedMomentCheckIn);
	const seedAnsweredToolCheckIn = useMutation(
		api.devTools.seedAnsweredToolCheckIn
	);
	const resetIntake = useMutation(api.devTools.resetIntake);
	const clearDeferredAnswers = useMutation(api.devTools.clearDeferredAnswers);
	const clearAgeDeclarations = useMutation(api.devTools.clearAgeDeclarations);
	const seedBadgeUnlock = useMutation(api.devTools.seedBadgeUnlock);
	const seedMemoryItems = useMutation(api.devTools.seedMemoryItems);
	const [busy, setBusy] = useState(false);

	const once = (run: () => Promise<unknown>) => {
		if (busy) {
			return;
		}
		setBusy(true);
		run().finally(() => setBusy(false));
	};

	return {
		bringBackKitOffer: () =>
			once(() =>
				bringBackKitOffer()
					.then(() =>
						toast("Kit item's check-in is back", {
							description: "Today's greeting asks whether it helped.",
						})
					)
					.catch(failed("Couldn't bring it back"))
			),
		clearAgeGate: () =>
			clearAgeDeclarations()
				.then(() =>
					toast("Date of birth cleared", {
						description: "The next Ask to talk asks for a date of birth again.",
					})
				)
				.catch(failed("Clearing the date of birth failed")),
		openDevStates: () => router.push("/dev"),
		replayBadge: () =>
			seedBadgeUnlock().catch(failed("Badge unlock replay failed")),
		replayDeferred: () =>
			clearDeferredAnswers()
				.then(() => {
					useAppStore.setState({ shakeHintSeen: false });
					if (userId) {
						useAppStore
							.getState()
							.clearAccountFlags(userId, ["findingCardDismissed"]);
					}
					toast("Deferred questions cleared", {
						description:
							"The how-you-found-us card waits for day 3. Coping, frequency and the reminder aren't asked anywhere since the session end's redesign.",
					});
				})
				.catch(failed("Deferred questions replay failed")),
		replayIntake: () =>
			once(() => resetIntake().catch(failed("Intake reset failed"))),
		resetAwareness: () => {
			useAppStore.setState({ seenEventIds: [] });
			useAppStore.getState().setPendingEventPrompt(null);
			toast("Awareness events reset", {
				description: "Reopen Today to see this month's prompt.",
			});
		},
		runStreak: (mode: "bump" | "reset") =>
			once(() =>
				setStreak({ mode })
					.then((streak) => toast(`Streak set to day ${streak}`))
					.catch(() =>
						toast("Streak update failed", {
							description: "Is DEV_TOOLS_ENABLED set on this deployment?",
							variant: "danger",
						})
					)
			),
		// Opens the link Telegram's reply carries after a not-good answer
		// (#1112), as a tap on it would: through the app's own scheme.
		seedAnsweredCheckIn: () =>
			once(() =>
				seedAnsweredToolCheckIn()
					.then((cardId) =>
						Linking.openURL(
							`xolace://check-in?cardId=${cardId}&answered=1&from=telegram`
						)
					)
					.catch(failed("Seed failed"))
			),
		seedEventCheckIn: () =>
			once(() =>
				seedEventCheckIn()
					.then(() =>
						toast("Event check-in seeded", {
							description:
								"Asks how the interview went; It went well offers two tools.",
						})
					)
					.catch(failed("Seed failed"))
			),
		seedFollowUp: (tier: FollowUpTier) =>
			once(() =>
				seedFollowUpCard({ tier })
					.then(() =>
						toast(`Follow-up card seeded · ${tier}`, {
							description: "Reopen Today for the greeting, or find it in You.",
						})
					)
					.catch(failed("Seed failed"))
			),
		seedHelpingTools: () =>
			once(() =>
				seedHelpingTools()
					.then(() =>
						toast("Helping tools seeded", {
							description: "Your kits offers to make them a kit.",
						})
					)
					.catch(failed("Seed failed"))
			),
		seedKitOffer: () =>
			once(() =>
				seedKitOffer()
					.then(() =>
						toast("Kit offer seeded", {
							description: "Still sitting with it offers an item to try.",
						})
					)
					.catch(failed("Seed failed"))
			),
		seedMemory: () =>
			once(() =>
				seedMemoryItems()
					.then(() =>
						toast("Memory items seeded", {
							description: "One told, one guess. Open What Xolace remembers.",
						})
					)
					.catch(failed("Seed failed"))
			),
		seedMomentCheckIn: () =>
			once(() =>
				seedMomentCheckIn({})
					.then(() =>
						toast("Moment check-in seeded", {
							description:
								"Asks how tonight is sitting; Don't check in about this declines it.",
						})
					)
					.catch(failed("Seed failed"))
			),
		seedMomentKitOffer: () =>
			once(() =>
				seedMomentCheckIn({ offersKitItem: true })
					.then(() =>
						toast("Moment's kit offer seeded", {
							description: "Nervous offers an item to try.",
						})
					)
					.catch(failed("Seed failed"))
			),
		seedToolCheckIn: () =>
			once(() =>
				seedToolCheckIn()
					.then(() =>
						toast("Tool check-in seeded", {
							description:
								"Asks about a walk; Not this time offers box breathing.",
						})
					)
					.catch(failed("Seed failed"))
			),
		sentryTest: () => captureException(new Error("Sentry test error")),
	};
}
