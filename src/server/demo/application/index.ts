// What other slices and the composition root may use from the demo slice (ADR-0011).
export {
	type DemoSeed,
	demoAuthPaths,
	demoFeatures,
	demoLimits,
	demoModeFrom,
	demoStartupProblem,
	everyFeature,
	isDemoRoute,
	type RequireFeature,
	type RestrictedFeature,
	UnavailableInDemoError,
} from "../domain/demo-policy.ts";
