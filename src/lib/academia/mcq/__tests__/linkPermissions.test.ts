import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canAddActivityToMcq, canEditMcqLink, canLinkIntoPaper, linkablePapers, linkDeniedReason } from "../linkPermissions";

const teacher = { userId: "t1", isSchoolAdmin: false };
const other = { userId: "t2", isSchoolAdmin: false };
const admin = { userId: "a1", isSchoolAdmin: true };
const guest = { userId: null, isSchoolAdmin: false };
const mine = { created_by: "t1" }, theirs = { created_by: "t2" }, legacy = { created_by: null };

describe("Add to MCQ shows on", () => {
  it("activities the teacher created", () => expect(canAddActivityToMcq(teacher, mine)).toBe(true));
  it("not another teacher's activity", () => expect(canAddActivityToMcq(teacher, theirs)).toBe(false));
  it("not an activity without a creator (school admin only)", () => {
    expect(canAddActivityToMcq(teacher, legacy)).toBe(false);
    expect(canAddActivityToMcq(admin, legacy)).toBe(true);
  });
  it("every activity for the school admin", () => expect(canAddActivityToMcq(admin, theirs)).toBe(true));
  it("nothing for a signed-out visitor", () => expect(canAddActivityToMcq(guest, mine)).toBe(false));
});

describe("The picker lists", () => {
  const papers = [{ id: "p-mine", created_by: "t1" }, { id: "p-theirs", created_by: "t2" }, { id: "p-old", created_by: null }];
  it("only the teacher's own MCQ sets", () => expect(linkablePapers(teacher, papers).map((p) => p.id)).toEqual(["p-mine"]));
  it("every set for the school admin", () => expect(linkablePapers(admin, papers)).toHaveLength(3));
  it("per paper", () => {
    expect(canLinkIntoPaper(other, papers[0]!)).toBe(false);
    expect(canLinkIntoPaper(other, papers[1]!)).toBe(true);
  });
});

describe("Saving and changing a link", () => {
  it("a teacher needs to have created BOTH the activity and the MCQ set", () => {
    expect(linkDeniedReason(teacher, mine, mine)).toBeNull();
    expect(linkDeniedReason(teacher, mine, theirs)).toMatch(/MCQ sets you created/);
    expect(linkDeniedReason(teacher, theirs, mine)).toMatch(/activities you created/);
  });
  it("only the link's creator or a school admin changes or removes it", () => {
    expect(canEditMcqLink(teacher, { created_by: "t1" })).toBe(true);
    expect(canEditMcqLink(teacher, { created_by: "t2" })).toBe(false);
    expect(canEditMcqLink(admin, { created_by: "t2" })).toBe(true);
    expect(linkDeniedReason(teacher, mine, mine, { created_by: "t2" })).toMatch(/Only they or a school admin/);
  });
  it("the school admin may link anything in the school", () => {
    expect(linkDeniedReason(admin, theirs, theirs, { created_by: "t2" })).toBeNull();
  });
  it("no message ever tells users to ask the school admin", () => {
    for (const f of ["src/lib/academia/mcq/links.ts", "src/lib/academia/mcq/linkPermissions.ts", "src/lib/academia/api.ts", "src/components/lessonnotes/McqAssignPicker.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/ask the school admin/i);
    }
  });
});

describe("the same rules in RLS", () => {
  const sql = readFileSync("supabase/migrations/20261201090000_academia_mcq_links_and_practice_youtube.sql", "utf8");
  it("insert needs admin, or creator of both the paper and the activity", () => {
    expect(sql).toMatch(/CREATE POLICY "add mcq links"[\s\S]*academia_mcq_link_allowed\(paper_id, activity_id\)/);
    expect(sql).toMatch(/p\.created_by = auth\.uid\(\)[\s\S]*a\.created_by = auth\.uid\(\)/);
    expect(sql).toMatch(/staff_is_manager/);
    expect(sql).toMatch(/is_org_owner/);
  });
  it("update / delete only by the link's creator or a school admin", () => {
    expect(sql).toMatch(/"change own mcq links"[\s\S]*USING \(created_by = auth\.uid\(\) OR public\.academia_mcq_link_is_school_admin\(paper_id\)\)/);
    expect(sql).toMatch(/"remove own mcq links"[\s\S]*USING \(created_by = auth\.uid\(\) OR public\.academia_mcq_link_is_school_admin\(paper_id\)\)/);
  });
  it("activity and paper must be in the same school", () => {
    expect(sql).toMatch(/academia_org_of_session[\s\S]*= \(SELECT public\.academia_org_of_subject/);
  });
});
