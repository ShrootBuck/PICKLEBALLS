import type { FeelingExpansions } from "../../../lib/feelings";
import type { Attachment } from "./composer-media";
import { releasePickerCopy } from "./library";

type MediaDraft = { items: Attachment[] };
type MoodDraft = MediaDraft & {
  value: number;
  step: number;
  feelings: string[];
  selected: string[];
  expanded: FeelingExpansions;
  query: string;
  journal: string;
  promptIndex: number;
};
type ProofDraft = MediaDraft & { details: boolean; note: string };

// Owned by the current signed-in session. Closing a sheet keeps the picker
// copies alive. Submitting or leaving the session releases them.
export class ComposerDrafts {
  readonly moods = new Map<string, MoodDraft>();
  readonly proofs = new Map<string, ProofDraft>();
  clear() {
    for (const drafts of [this.moods, this.proofs]) {
      for (const draft of drafts.values())
        for (const item of draft.items)
          if (!item.timelapse) releasePickerCopy(item.uri);
      drafts.clear();
    }
  }
}
