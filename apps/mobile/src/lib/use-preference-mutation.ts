import { api } from "@xolace/backend/convex/_generated/api";
import type { Doc } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";

type NotificationPrefs = Doc<"preferences">["notifications"];
type DailyQuote = NonNullable<NotificationPrefs["dailyQuote"]>;

function dailyQuotePatch(
	choice: Pick<DailyQuote, "enabled" | "slot">
): Partial<NotificationPrefs> {
	return { dailyQuote: { enabled: choice.enabled, slot: choice.slot } };
}

/** Older callers send only `reducedMotion`; the preference stands in for both. */
function motionPatchOf({
	motionPreference,
	reducedMotion,
}: FunctionArgs<typeof api.preferences.update>) {
	if (motionPreference !== undefined) {
		return {
			motionPreference,
			reducedMotion: motionPreference === "reduced",
		};
	}
	if (reducedMotion !== undefined) {
		return {
			motionPreference: reducedMotion
				? ("reduced" as const)
				: ("system" as const),
			reducedMotion,
		};
	}
}

/**
 * What they chose shows at once. Not `notificationChatPreviews`, which is what others can read on
 * their lock screen: that must not look chosen before the server, which pushes by it, has it.
 */
export const usePreferenceMutation = () =>
	useMutation(api.preferences.update).withOptimisticUpdate(
		(localStore, args) => {
			const current = localStore.getQuery(api.preferences.get, {});
			if (current === undefined) {
				return;
			}

			const hasNotificationsChange =
				args.notifications !== undefined ||
				args.notificationDailyQuote !== undefined ||
				args.notificationReach !== undefined ||
				args.notificationQuietWindow !== undefined ||
				args.notificationTimezone !== undefined;

			const mergedNotifications = hasNotificationsChange
				? {
						...current.notifications,
						...args.notifications,
						...(args.notificationReach !== undefined && {
							reach: args.notificationReach,
						}),
						...(args.notificationQuietWindow !== undefined && {
							quietWindow: args.notificationQuietWindow ?? undefined,
						}),
						...(args.notificationTimezone !== undefined && {
							timezone: args.notificationTimezone,
						}),
						...(args.notificationDailyQuote !== undefined &&
							dailyQuotePatch(args.notificationDailyQuote)),
					}
				: undefined;

			localStore.setQuery(
				api.preferences.get,
				{},
				{
					...current,
					...(args.theme !== undefined && { theme: args.theme }),
					...motionPatchOf(args),
					...(args.mirrorTone !== undefined && { mirrorTone: args.mirrorTone }),
					...(args.contributeByDefault !== undefined && {
						contributeByDefault: args.contributeByDefault,
					}),
					...(args.suggestFromKits !== undefined && {
						suggestFromKits: args.suggestFromKits,
					}),
					...(args.dataRetentionPreference !== undefined && {
						dataRetentionPreference: args.dataRetentionPreference,
					}),
					...(args.preferredInputType !== undefined && {
						preferredInputType: args.preferredInputType,
					}),
					...(args.colorTheme !== undefined && { colorTheme: args.colorTheme }),
					...(args.spaceName !== undefined && {
						spaceName: args.spaceName ?? undefined,
					}),
					...(args.voice !== undefined && { voice: args.voice ?? undefined }),
					...(args.talkVoice !== undefined && {
						talkVoice: args.talkVoice ?? undefined,
					}),
					...(args.talkPace !== undefined && { talkPace: args.talkPace }),
					...(args.talkLook !== undefined && { talkLook: args.talkLook }),
					...(args.talkView !== undefined && { talkView: args.talkView }),
					...(args.talkDirectness !== undefined && {
						talkDirectness: args.talkDirectness ?? undefined,
					}),
					...(args.spaceNamePromptDismissed !== undefined && {
						spaceNamePromptDismissed: args.spaceNamePromptDismissed,
					}),
					...((args.registerComplaint ||
						(args.mirrorTone !== undefined &&
							args.mirrorTone !== current.mirrorTone)) && {
						registerComplaint: true,
					}),
					...(mergedNotifications !== undefined && {
						notifications: mergedNotifications,
					}),
				}
			);
		}
	);
