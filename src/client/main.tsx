import { QueryClient } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { retryTransient } from "./features/auth/index.ts";
import { capabilitiesQuery } from "./features/demo/index.ts";
import { App, createAppRouter } from "./router.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

const queryClient = new QueryClient({
	defaultOptions: { queries: { retry: retryTransient } },
});
const router = createAppRouter(queryClient);

// Read once, before the first screen, so every screen knows at once whether this is the public demo.
await queryClient.prefetchQuery({ ...capabilitiesQuery, retryDelay: 500 });

createRoot(root).render(
	<StrictMode>
		<App queryClient={queryClient} router={router} />
	</StrictMode>,
);
