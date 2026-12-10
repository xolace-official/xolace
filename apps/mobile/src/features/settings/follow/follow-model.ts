import {
	FOLLOW_COPY as C,
	FOLLOW_LINKS as L,
} from "@/features/settings/follow/copy";
import { storeOf } from "@/lib/store-review";

export const feedbackMailto = () =>
	`mailto:${C.email}?subject=${encodeURIComponent(L.mailSubject)}&body=${encodeURIComponent(L.mailBody)}`;

export function reviewRow(os: string | undefined) {
	const sub = C.reviewSub[storeOf(os)];
	const spoken = `${sub.charAt(0).toLowerCase()}${sub.slice(1)}`;
	return { a11y: `${C.review}, ${spoken}`, sub };
}

export const outside = (label: string) => `${label}, opens outside Xolace`;
