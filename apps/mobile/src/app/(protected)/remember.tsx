import { RememberData } from "@/features/remember/remember-data";
import { RememberScreen } from "@/features/remember/remember-screen";

export default function RememberRoute() {
	return (
		<RememberData>
			<RememberScreen />
		</RememberData>
	);
}
