/**
 * NB-9 path (b): Add game → Add to MCQ. The teacher picks class → subject →
 * MCQ paper → question with the same picker used from lesson notes; the
 * question's Solution menu then opens this activity's Practice / Play.
 */
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import McqAssignPicker from "@/components/lessonnotes/McqAssignPicker";
import { orgOfActivity, type McqLinkSide } from "@/lib/academia/mcq/links";

export default function AddToMcqDialog({ activityId, sides, onClose }: {
  activityId: string;
  sides?: McqLinkSide[];
  onClose: () => void;
}) {
  const [orgId, setOrgId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void orgOfActivity(activityId).then((org) => { if (live) setOrgId(org); }).catch(() => { if (live) setOrgId(null); });
    return () => { live = false; };
  }, [activityId]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-4 sm:items-center">
      <div role="dialog" aria-labelledby="add-to-mcq-title" data-testid="add-to-mcq-dialog"
        className="relative grid max-h-[85vh] w-full max-w-lg gap-4 overflow-y-auto rounded-lg border border-border bg-background p-6 text-foreground shadow-lg">
        <h2 id="add-to-mcq-title" className="text-lg font-semibold leading-none tracking-tight">Add to MCQ</h2>
        <p className="text-sm text-muted-foreground">
          Choose the class, subject, MCQ paper and question. Students then see this activity in that question's Solution menu.
        </p>
        <Button type="button" variant="ghost" className="absolute right-4 top-4 h-8 px-2" onClick={onClose} aria-label="Close">Close</Button>
        {orgId === undefined ? (
          <div className="py-6 text-center text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Opening Academia…</div>
        ) : (
          <McqAssignPicker notebookId="" subsectionId={null} orgId={orgId} activityId={activityId} activitySides={sides} onDone={onClose} />
        )}
      </div>
    </div>
  );
}
