// PROTOTYPE (#1192): what Explore shows of the shelf, per shelf variant. Throwaway.
import { ExploreKitsSectionA } from "./shelf-a";
import { ExploreKitsSectionC } from "./shelf-c";
import { useShelf } from "./shelf-store";

export function ExploreKits() {
	const { shelf } = useShelf();
	if (shelf === "A") {
		return <ExploreKitsSectionA />;
	}
	if (shelf === "C") {
		return <ExploreKitsSectionC />;
	}
	return null;
}
