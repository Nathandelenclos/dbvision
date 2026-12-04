import { QueryClient } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { retryTransient } from "./features/auth/index.ts";
import { App, createAppRouter } from "./router.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

const queryClient = new QueryClient({
	defaultOptions: { queries: { retry: retryTransient } },
});
const router = createAppRouter(queryClient);

createRoot(root).render(
	<StrictMode>
		<App queryClient={queryClient} router={router} />
	</StrictMode>,
);
