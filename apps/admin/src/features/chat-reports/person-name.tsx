import { type Person, ROLE_LABEL } from "./report-model";

/**
 * Someone as the chat named them, and which side they were on. A name is what they typed, so it is
 * kept from turning the words around it when it is written right to left.
 */
export function PersonName({ person }: { person: Person }) {
	const { isDeleted, name, role } = person;
	if (!name && isDeleted) {
		return <span>Deleted account</span>;
	}
	return (
		<span className="wrap-anywhere whitespace-normal">
			{name ? <bdi>{name}</bdi> : null}
			{name && role ? " · " : null}
			{role ? ROLE_LABEL[role] : null}
		</span>
	);
}
