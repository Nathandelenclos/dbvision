export const aiDataModes = ["schema", "samples", "results"] as const;
export type AiDataMode = (typeof aiDataModes)[number];
export const defaultAiDataMode: AiDataMode = "schema";
