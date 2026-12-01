/**
 * The Practice video area of an Academia activity: two clear choices.
 * - Add video: the existing upload flow (QuestionVideoEditor), which can cut
 *   the video into segments that follow the Floating Numbers lines.
 * - Add link: a YouTube / Vimeo / direct video-file link that simply plays
 *   beside the Smartboard (no segments). Practice only, never Play.
 * Used by the Session card and by the activity's own page.
 */
import { useCallback, useState } from "react";
import { Link2, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import QuestionVideoEditor from "@/components/coursebuilder/QuestionVideoEditor";
import type { VideoLine } from "@/lib/courses/questionVideo";
import {
  activityVideoLines,
  mediaUrl,
  saveActivityVideo,
  saveActivityYoutube,
  uploadAcademiaMedia,
  type AcademiaActivity,
} from "@/lib/academia/api";
import { practiceLinkEmbedUrl, savedPracticeYoutube } from "@/lib/academia/youtubeLink";

type VideoActivity = Pick<AcademiaActivity, "id" | "title" | "subsection_id" | "assessment_id" | "practice_video"> & {
  practice_youtube_url?: string | null;
};

const hasUpload = (a: VideoActivity) => !!(a.practice_video as { videoPath?: string | null } | null | undefined)?.videoPath;

/** Paste a link for this activity's Practice (never Play). */
export function PracticeLinkDialog({ activity, onClose, onSaved }: { activity: VideoActivity; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(savedPracticeYoutube(activity) ?? "");
  const [busy, setBusy] = useState(false);
  const embed = practiceLinkEmbedUrl(text);
  const save = async (value: string | null) => {
    setBusy(true);
    try {
      await saveActivityYoutube(activity.id, value);
      toast.success(value ? "Link saved. Students play it beside the Smartboard in Practice (full screen)." : "Link removed.");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message || "The link could not be saved.");
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md" data-testid="practice-link-dialog">
        <DialogHeader><DialogTitle>Add link — {activity.title}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          Paste a YouTube or Vimeo link, or a direct video file (.mp4). It just plays the link beside the Smartboard in Practice — no segments. It is not shown in Play.
        </p>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" aria-label="Video link"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
        {text.trim() && !embed && <p className="text-xs text-destructive" role="alert">That link can't be played here. Use a YouTube or Vimeo link, or a direct video file (.mp4).</p>}
        <div className="flex justify-between gap-2">
          {savedPracticeYoutube(activity) ? <Button type="button" variant="ghost" onClick={() => void save(null)} disabled={busy}>Remove link</Button> : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="button" onClick={() => void save(text)} disabled={busy || !embed}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save link</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The existing upload + segments editor for one activity's Practice or Play video. */
export function ActivityVideoUpload({ activity, mode, academiaId, lines, onClose, onSaved }: {
  activity: Pick<AcademiaActivity, "id" | "title" | "practice_video" | "play_video">;
  mode: "practice" | "play";
  academiaId: string;
  lines: VideoLine[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const resolve = useCallback((path: string | null) => mediaUrl(path), []);
  return (
    <QuestionVideoEditor
      open
      onOpenChange={(open) => !open && onClose()}
      courseId={academiaId}
      blockId={activity.id}
      questionId={activity.id}
      questionLabel={`${mode === "practice" ? "Practice" : "Play"} — ${activity.title}`}
      lines={lines}
      config={(mode === "practice" ? activity.practice_video : activity.play_video) ?? null}
      uploadMedia={(file) => uploadAcademiaMedia(academiaId, file, `${mode}-video`)}
      resolveMedia={resolve}
      onPersistSave={(config) => saveActivityVideo(activity.id, mode, config)}
      onPersistRemove={() => saveActivityVideo(activity.id, mode, null)}
      onSaved={onSaved}
    />
  );
}

/** Practice video area with the two choices: Add video / Add link. */
export default function ActivityVideoChoices({ activity, academiaId, onChanged, compact = false }: {
  activity: VideoActivity & Pick<AcademiaActivity, "play_video">;
  academiaId: string | null;
  onChanged: () => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState<null | "video" | "link">(null);
  const [lines, setLines] = useState<VideoLine[]>([]);
  const uploaded = hasUpload(activity);
  const linked = !!savedPracticeYoutube(activity);
  const openVideo = async () => {
    try { setLines(await activityVideoLines(activity.subsection_id)); } catch { setLines([]); }
    setOpen("video");
  };
  const btn = compact ? "h-8 text-xs" : "h-10";
  return (
    <div className={compact ? "" : "rounded-2xl border border-border bg-card p-4"} data-testid="activity-video-choices">
      {!compact && (
        <div className="mb-3">
          <p className="text-sm font-semibold">Practice video</p>
          <p className="text-xs text-muted-foreground">Upload a video (you can cut it into segments), or add a link that just plays.</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className={btn} data-testid="add-practice-video"
          onClick={() => void openVideo()} disabled={!academiaId || !activity.subsection_id}>
          <Upload className="mr-1.5 h-4 w-4" /> {uploaded ? "Video ✓ (edit)" : "Add video"}
        </Button>
        <Button type="button" variant="outline" className={btn} data-testid="add-practice-link"
          onClick={() => setOpen("link")} disabled={!activity.assessment_id}>
          <Link2 className="mr-1.5 h-4 w-4" /> {linked ? "Link ✓ (edit)" : "Add link"}
        </Button>
      </div>
      {open === "link" && <PracticeLinkDialog activity={activity} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); onChanged(); }} />}
      {open === "video" && academiaId && (
        <ActivityVideoUpload activity={activity} mode="practice" academiaId={academiaId} lines={lines}
          onClose={() => setOpen(null)} onSaved={onChanged} />
      )}
    </div>
  );
}
