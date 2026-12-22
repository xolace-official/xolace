import { ClerkProvider } from "@clerk/nextjs";

import Header from "@/components/header";
import Providers from "@/components/providers";
import PwaRegistration from "@/components/pwa-registration";

/**
 * The signed-in app. Clerk, Convex and the service worker live here, not in the
 * root layout, so a kit's public page (`../kit`) loads none of them.
 */
export default function AppLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<>
			<PwaRegistration />
			<ClerkProvider>
				<Providers>
					<div className="grid h-svh grid-rows-[auto_1fr]">
						<Header />
						{children}
					</div>
				</Providers>
			</ClerkProvider>
		</>
	);
}
