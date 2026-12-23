import { Badge } from "@xolace/ui/components/badge";
import { reviewTags } from "./review-model";

export const ReviewTags = (review: Parameters<typeof reviewTags>[0]) =>
	reviewTags(review).map(({ label, variant }) => (
		<Badge key={label} variant={variant}>
			{label}
		</Badge>
	));
