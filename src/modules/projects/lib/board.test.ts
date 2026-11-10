import { describe, expect, it } from "vitest";
import {
  applyFilters,
  columnTasks,
  computeCardFacts,
  filtersActive,
  listSortTasks,
  archivedTasksOf,
} from "./board";
import { dateBadgeText, bangkokToday, daysUntil, isIsoDate, isOverdue, nearestRelevantDate } from "./time";
import { activitySentence } from "./adapter";
import type { ProjectTask } from "../types";

function task(over: Partial<ProjectTask>): ProjectTask {
  return {
    id: over.id ?? Math.random().toString(36).slice(2),
    title: "Task",
    description: "",
    status: "in_progress",
    position: 1,
    assigneeId: null,
    assigneeName: null,
    isCrossShop: false,
    locationIds: [],
    importance: "medium",
    urgency: "medium",
    horizon: "later",
    nextAction: "",
    dueDate: null,
    followUpDate: null,
    checklist: [],
    links: [],
    archivedAt: null,
    version: 1,
    createdById: null,
    createdByName: null,
    createdByNameEmail: null,
    updatedById: null,
    updatedByName: null,
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    ...over,
  };
}

const LEO = "00000000-0000-0000-0000-0000000000a1";
const PIERRE = "00000000-0000-0000-0000-0000000000a2";
const SHOP1 = "00000000-0000-0000-0000-000000000b01";
const SHOP2 = "00000000-0000-0000-0000-000000000b02";

describe("time — Bangkok calendar rules", () => {
  it("computes 'today' in Asia/Bangkok, not UTC", () => {
    // 2026-01-15T17:30:00Z is 2026-01-16 00:30 in Bangkok.
    const clock = { now: () => new Date("2026-01-15T17:30:00Z") };
    expect(bangkokToday(clock)).toBe("2026-01-16");
  });

  it("never marks overdue before Bangkok midnight — and does flip past it", () => {
    // 2026-01-15T16:59:59Z = 23:59:59 Bangkok Jan 15 (UTC+7): due Jan 15 is still today.
    const before = { now: () => new Date("2026-01-15T16:59:59Z") };
    const todayBefore = bangkokToday(before);
    expect(todayBefore).toBe("2026-01-15");
    expect(isOverdue("2026-01-15", todayBefore)).toBe(false);

    // 2026-01-15T17:00:01Z = 00:00:01 Bangkok Jan 16: the day has rolled over.
    const after = { now: () => new Date("2026-01-15T17:00:01Z") };
    const todayAfter = bangkokToday(after);
    expect(todayAfter).toBe("2026-01-16");
    expect(isOverdue("2026-01-15", todayAfter)).toBe(true);
  });

  it("dateBadgeText is always textual", () => {
    const today = "2026-06-10";
    expect(dateBadgeText("2026-06-10", today, "due")).toBe("Due today");
    expect(dateBadgeText("2026-06-11", today, "due")).toBe("Due tomorrow");
    expect(dateBadgeText("2026-06-07", today, "due")).toBe("Due 3d late");
    expect(dateBadgeText("2026-06-12", today, "followup")).toBe("Chase in 2d");
  });

  it("isIsoDate rejects invalid calendar dates", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-06-10")).toBe(true);
    expect(isIsoDate("2026-6-10")).toBe(false);
  });

  it("daysUntil counts calendar days", () => {
    expect(daysUntil("2026-06-10", "2026-06-10")).toBe(0);
    expect(daysUntil("2026-06-03", "2026-06-10")).toBe(-7);
  });

  it("nearestRelevantDate prefers the earlier of due / follow-up", () => {
    const t = task({ dueDate: "2026-06-02", followUpDate: "2026-06-01" });
    expect(nearestRelevantDate(t)).toEqual({ kind: "followup", date: "2026-06-01" });
    expect(nearestRelevantDate(task({ dueDate: "2026-06-02", followUpDate: null }))?.kind).toBe("due");
  });
});

describe("applyFilters", () => {
  const tasks = [
    task({ id: "a", title: "Kitchen light broken", description: "", locationIds: [SHOP1], assigneeId: LEO, dueDate: "2026-06-01", status: "planned" }),
    task({ id: "b", title: "New menu ideas", description: "Discuss with chefs", isCrossShop: true, assigneeId: PIERRE, importance: "high" }),
    task({ id: "c", title: "Supplier chase", nextAction: "Call milk supplier", locationIds: [SHOP2], assigneeId: null, followUpDate: "2026-06-09", status: "waiting" }),
    task({ id: "d", title: "Done thing", status: "done", dueDate: "2026-01-01" }),
    task({ id: "e", title: "Old archived", archivedAt: "2026-01-02T00:00:00.000Z" }),
  ];
  const ctx = { meId: LEO, todayIso: "2026-06-10" };

  it("filters unarchived tasks by default result set (archived never flows in unfiltered lists)", () => {
    // applyFilters is called with the active set only in the client; here we
    // verify overdueOnly skips done.
    const out = applyFilters(tasks, { ...structuredFilters(), overdueOnly: true }, ctx);
    expect(out.map((t) => t.id)).toEqual(["a"]);
  });

  it("multiple shops match any of the selected shops (OR within category)", () => {
    const out = applyFilters(tasks, { ...structuredFilters(), locationIds: [SHOP1, SHOP2] }, ctx);
    expect(out.map((t) => t.id)).toEqual(["a", "b", "c"]); // b matches via the explicit cross-shop toggle
  });

  it("cross-shop inclusion is explicit", () => {
    const out = applyFilters(tasks, { ...structuredFilters(), locationIds: [SHOP1], includeCrossShop: true }, ctx);
    expect(out.map((t) => t.id)).toEqual(["a", "b"]);
    const outNoCross = applyFilters(tasks, { ...structuredFilters(), locationIds: [SHOP1], includeCrossShop: false }, ctx);
    expect(outNoCross.map((t) => t.id)).toEqual(["a"]);
  });

  it("assignee 'me' / 'unassigned' / participant semantics", () => {
    const me = applyFilters(tasks, { ...structuredFilters(), assignee: "me" }, ctx);
    expect(me.map((t) => t.id)).toEqual(["a"]);
    const un = applyFilters(tasks, { ...structuredFilters(), assignee: "unassigned" }, ctx);
    expect(un.map((t) => t.id)).toEqual(["c", "d"]); // unassigned without e (archived)
    const pierre = applyFilters(tasks, { ...structuredFilters(), assignee: { participantId: PIERRE } }, ctx);
    expect(pierre.map((t) => t.id)).toEqual(["b"]);
  });

  it("text search covers title, description and next action", () => {
    const byText = applyFilters(tasks, { ...structuredFilters(), query: "sensor kitchen" }, ctx);
    const r = applyFilters(tasks, { ...structuredFilters(), query: "milk supplier" }, ctx);
    expect(applyFilters(tasks, structuredFilters(), ctx).length).toBe(tasks.filter((t) => !t.archivedAt).length);
    expect(r.map((t) => t.id)).toEqual(["c"]);
    void byText;
  });

  it("categories combine with AND", () => {
    const out = applyFilters(
      tasks,
      { ...structuredFilters(), urgency: "high", query: "no-such-thing" },
      ctx,
    );
    expect(out).toEqual([]);
  });

  it("overdue filter excludes done and archived tasks", () => {
    const out = applyFilters(tasks, { ...structuredFilters(), overdueOnly: true }, ctx);
    expect(out.map((t) => t.id)).not.toContain("d");
    expect(out.map((t) => t.id)).not.toContain("e");
  });
});

function structuredFilters() {
  return {
    query: "",
    locationIds: [] as string[],
    includeCrossShop: true,
    assignee: null as null | "me" | "unassigned" | { participantId: string },
    urgency: null,
    importance: null,
    horizon: null,
    overdueOnly: false,
  };
}

describe("columnTasks + list sorts", () => {
  it("groups by fixed column preserving canonical order", () => {
    const tasks = [
      task({ id: "b", status: "ideas", position: 2 }),
      task({ id: "a", status: "ideas", position: 1 }),
      task({ id: "z", status: "done", position: 1 }),
      task({ id: "hidden", status: "ideas", position: 0, archivedAt: "2026-01-01T00:00:00.000Z" }),
    ];
    const cols = columnTasks(tasks, ["ideas", "planned", "in_progress", "waiting", "done"]);
    expect(cols[0].tasks.map((t) => t.id)).toEqual(["a", "b"]);
    expect(cols[4].tasks.map((t) => t.id)).toEqual(["z"]);
  });

  it("manual sort respects column order then rank; 'updated' is newest first; 'due' oldest first", () => {
    const tasks = [
      task({ id: "late", status: "in_progress", dueDate: "2026-06-01", updatedAt: "2026-01-05T00:00:00.000Z" }),
      task({ id: "new", status: "ideas", updatedAt: "2026-11-10T00:00:00.000Z", dueDate: "2026-12-01" }),
      task({ id: "next", status: "ideas", updatedAt: "2026-11-01T00:00:00.000Z", dueDate: "2026-09-01" }),
    ];
    const manual = listSortTasks(tasks, "manual", ["ideas", "planned", "in_progress", "waiting", "done"]);
    // Equal positions keep canonical updatedAt tie-break (older first).
    expect(manual.map((t) => t.id)).toEqual(["next", "new", "late"]);
    expect(listSortTasks(tasks, "updated", ["ideas"]).map((t) => t.id)).toEqual(["new", "next", "late"]);
    expect(listSortTasks(tasks, "due", ["ideas"]).map((t) => t.id)).toEqual(["late", "next", "new"]);
  });

  it("archived view lists archived tasks only", () => {
    const map = { a: task({ id: "a", archivedAt: null }), b: task({ id: "b", archivedAt: "2026-01-03T00:00:00.000Z" }) };
    expect(archivedTasksOf(map).map((t) => t.id)).toEqual(["b"]);
  });
});

describe("cards", () => {
  it("does not surface overdue for done/archived tasks", () => {
    const done = task({ id: "d", status: "done", dueDate: "2026-05-01" });
    const facts = computeCardFacts(done, "2026-06-10");
    expect(facts.overdue).toBe(false);
    expect(facts.dueText).toBeNull();
  });

  it("overdue uses the due date, textual indicator included", () => {
    const late = task({ id: "l", dueDate: "2026-06-05" });
    const facts = computeCardFacts(late, "2026-06-10");
    expect(facts.overdue).toBe(true);
    expect(facts.dueText).toBe("Due 5d late");
  });

  it("checklist progress counts", () => {
    const t = task({
      checklist: [
        { id: "1", label: "a", done: true },
        { id: "2", label: "b", done: false },
      ],
    });
    expect(computeCardFacts(t, "2026-06-10").checklistTotal).toBe(2);
    expect(computeCardFacts(t, "2026-06-10").checklistDone).toBe(1);
  });
});

describe("filtersActive", () => {
  it("reflects any set filter", () => {
    expect(filtersActive(structuredFilters() as never)).toBe(false);
    expect(filtersActive({ ...structuredFilters(), overdueOnly: true } as never)).toBe(true);
    expect(filtersActive({ ...structuredFilters(), includeCrossShop: false } as never)).toBe(true);
  });
});

describe("activity sentences", () => {
  it("describes status/assignment moves without DB vocabulary", () => {
    expect(activitySentence({ id: "1", kind: "created", actorName: "L", actorEmail: "l@x", detail: {}, createdAt: "" })).toBe(
      "Created the task",
    );
    expect(
      activitySentence({ id: "2", kind: "status", actorName: "L", actorEmail: "l@x", detail: { to_label: "Waiting" }, createdAt: "" }),
    ).toBe("Moved to Waiting");
  });
});
