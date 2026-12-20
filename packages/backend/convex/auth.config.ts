import type { AuthConfig } from "convex/server";

const clerkIssuerDomain = process.env.CLERK_JWT_ISSUER_DOMAIN;

// Client ID of the Clerk OAuth application. Its ID tokens carry `aud=<client
// id>` instead of `aud=convex`.
const clerkOAuthClientId = process.env.CLERK_OAUTH_CLIENT_ID;

if (!clerkIssuerDomain) {
	throw new Error(
		"CLERK_JWT_ISSUER_DOMAIN is not set on this Convex deployment. " +
			"Set it with `bunx convex env set CLERK_JWT_ISSUER_DOMAIN <Clerk Frontend API URL>`."
	);
}

export default {
	providers: [
		// Session JWTs from mobile, web and admin (the Clerk `convex` JWT template).
		{
			applicationID: "convex",
			domain: clerkIssuerDomain,
		},
		// Same issuer, so the same person gets the same `tokenIdentifier`
		// (`iss|sub`) and the same `users` row. They carry no `role` claim:
		// admin functions reject them.
		...(clerkOAuthClientId
			? [{ applicationID: clerkOAuthClientId, domain: clerkIssuerDomain }]
			: []),
	],
} satisfies AuthConfig;
