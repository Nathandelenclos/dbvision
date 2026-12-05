import { Component, type ReactNode } from "react";

/** Keeps a chart that fails to load or render from taking the whole page down. */
export class ChartErrorBoundary extends Component<
	{ children: ReactNode },
	{ failed: boolean }
> {
	state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	render() {
		return this.state.failed ? (
			<p role="alert" className="text-destructive">
				Could not display the charts. Try again.
			</p>
		) : (
			this.props.children
		);
	}
}
