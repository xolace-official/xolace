import { router, usePathname } from "expo-router";
import { Linking } from "react-native";
import { SOCIAL } from "@/features/settings/follow/copy";
import type { Follow } from "@/features/settings/follow/follow-data";
import { feedbackMailto } from "@/features/settings/follow/follow-model";
import { reviewUrl } from "@/lib/store-review";

const openLink = (url: string) => {
	Linking.openURL(url).catch(() => undefined);
};

export function useFollow(): Follow {
	const from = usePathname();
	return {
		actions: {
			emailUs: () => openLink(feedbackMailto()),
			getHelp: () => router.push("/crisis-resources?from=settings"),
			// Product feedback (ADR 0010): the shared sheet, at "How can we help?".
			openFeedback: () =>
				router.push({ params: { from }, pathname: "/feedback" }),
			openSocial: (id) => {
				const social = SOCIAL.find((s) => s.id === id);
				if (social) {
					openLink(social.url);
				}
			},
			review: () => openLink(reviewUrl(process.env.EXPO_OS)),
		},
	};
}
