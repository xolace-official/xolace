import { appLinkRedirect, siteLink } from "../appLinks";

export const EMAIL_LINK_PATH_PREFIX = "/email/open/";

const TARGETS = {
	explore: "explore?from=email",
	support: "crisis-resources?from=email",
	talk: "talk?from=email",
	vent: "voice-vent?from=email",
} as const;

export type EmailLinkTarget = keyof typeof TARGETS;

export function emailLink(target: EmailLinkTarget): string {
	return siteLink(EMAIL_LINK_PATH_PREFIX, target);
}

export const openAppFromEmail = appLinkRedirect(
	EMAIL_LINK_PATH_PREFIX,
	TARGETS
);
