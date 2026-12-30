// Metro resolves the native sheets on iOS. Keep the existing forms elsewhere.
type IOS = typeof import("./composers.ios");
export const MoodComposer: IOS["MoodComposer"] | null = null;
export const MoodSummary: IOS["MoodSummary"] | null = null;
export const ProofComposer: IOS["ProofComposer"] | null = null;
