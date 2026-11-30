import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Academia is public (anyone signed in views and uses everything); editing is
// for the creator and the school editors: owner, admin and manager.
const rpc = vi.hoisted(() => ({ results: {} as Record<string, { data: unknown; error: unknown }>, calls: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => {
      rpc.calls.push(name);
      return rpc.results[name] ?? { data: null, error: { message: "missing" } };
    },
    from: () => ({}),
    auth: { getUser: async () => ({ data: { user: null } }) },
  },
}));

import { isAcademiaOrgOwner, isAcademiaSchoolEditor } from "@/lib/academia/api";

describe("Academia school editors (client)", () => {
  beforeEach(() => { rpc.results = {}; rpc.calls = []; });

  it("the school owner edits everything", async () => {
    rpc.results.is_org_owner = { data: true, error: null };
    expect(await isAcademiaSchoolEditor("org")).toBe(true);
  });

  it("the school admin or manager edits everything", async () => {
    rpc.results.is_org_owner = { data: false, error: null };
    rpc.results.staff_is_manager = { data: true, error: null };
    expect(await isAcademiaSchoolEditor("org")).toBe(true);
    expect(await isAcademiaOrgOwner("org")).toBe(true);
  });

  it("another teacher does not (views only, edits what they created)", async () => {
    rpc.results.is_org_owner = { data: false, error: null };
    rpc.results.staff_is_manager = { data: false, error: null };
    expect(await isAcademiaSchoolEditor("org")).toBe(false);
  });

  it("a failed check never grants editing", async () => {
    expect(await isAcademiaSchoolEditor("org")).toBe(false);
  });
});

describe("migration: public view, school editors", () => {
  const sql = readFileSync("supabase/migrations/20261130120000_academia_public_view_school_editors.sql", "utf8");
  const body = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");

  it("opens viewing to everyone signed in", () => {
    expect(body).toMatch(/FUNCTION public\.academia_can_view_org\(_org uuid\)[\s\S]*?auth\.uid\(\) IS NOT NULL/);
  });

  it("school editors are the owner, admin and manager", () => {
    expect(body).toMatch(/FUNCTION public\.academia_is_school_editor\(_org uuid\)[\s\S]*?is_org_owner\(_org\)[\s\S]*?staff_is_manager\(_org\)/);
  });

  it("every edit rule uses the school editors, not the owner alone", () => {
    const policies = body.split(/CREATE POLICY/).slice(1);
    expect(policies.length).toBeGreaterThanOrEqual(12);
    for (const policy of policies) expect(policy).not.toMatch(/is_org_owner/);
    for (const name of ["academia_can_manage_session", "academia_can_manage_activity", "academia_can_duplicate_item"]) {
      const fn = body.split(`FUNCTION public.${name}(`)[1]!.split("$$;")[0]!;
      expect(fn, name).toMatch(/academia_is_school_editor/);
      expect(fn, name).not.toMatch(/is_org_owner/);
    }
  });

  it("creators keep editing their own items and MCQ items follow the activity", () => {
    expect(body).toMatch(/update topics[\s\S]*?created_by = auth\.uid\(\)/);
    expect(body).toMatch(/"build mcq items"[\s\S]*?academia_can_manage_activity\(a\.id\)/);
  });

  it("is idempotent and says it is not applied by the app", () => {
    for (const m of body.matchAll(/CREATE POLICY "([^"]+)" ON (public\.\w+)/g)) {
      expect(body).toContain(`DROP POLICY IF EXISTS "${m[1]}" ON ${m[2]};`);
    }
    expect(sql).toMatch(/NOT APPLIED BY THE APP/);
  });
});
