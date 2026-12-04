import { createFileRoute, redirect } from "@tanstack/react-router";
import { sessionQuery } from "../features/auth/index.ts";

/** Every route under this layout needs a signed-in user. */
export const Route = createFileRoute("/_authenticated")({
	beforeLoad: async ({ context, location }) => {
		const session = await context.queryClient.ensureQueryData(sessionQuery);
		if (!session) {
			throw redirect({ to: "/login", search: { redirect: location.href } });
		}
		return { session };
	},
});
