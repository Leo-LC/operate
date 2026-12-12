import { describe, expect, it } from "vitest";
import type { ProjectCard } from "../types";
import {
  columnCards,
  compareCards,
  needsRenormalize,
  positionAfter,
  positionTop,
} from "./board";

function card(overrides: Partial<ProjectCard> & { id: string }): ProjectCard {
  return {
    title: overrides.id,
    status: "todo",
    position: 0,
    carrierId: null,
    carrierName: null,
    doneAt: null,
    version: 1,
    createdById: null,
    createdByName: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("columnCards", () => {
  it("groups cards by status and sorts each column by position", () => {
    const cards = [
      card({ id: "c", status: "doing", position: 1 }),
      card({ id: "a", status: "todo", position: 20 }),
      card({ id: "b", status: "todo", position: 10 }),
      card({ id: "d", status: "done", position: 5 }),
      card({ id: "e", status: "idea", position: 2 }),
    ];
    const columns = columnCards(cards);
    expect(columns.idea.map((c) => c.id)).toEqual(["e"]);
    expect(columns.todo.map((c) => c.id)).toEqual(["b", "a"]);
    expect(columns.doing.map((c) => c.id)).toEqual(["c"]);
    expect(columns.paused).toEqual([]);
    expect(columns.done.map((c) => c.id)).toEqual(["d"]);
  });

  it("returns every fixed column even when empty", () => {
    const columns = columnCards([]);
    expect(Object.keys(columns)).toEqual(["idea", "todo", "doing", "paused", "done"]);
  });
});

describe("compareCards", () => {
  it("breaks position ties by creation then id (stable order)", () => {
    const older = card({ id: "x", position: 5, createdAt: "2026-01-01T00:00:00Z" });
    const newer = card({ id: "y", position: 5, createdAt: "2026-02-01T00:00:00Z" });
    expect(compareCards(older, newer)).toBe(-1);
    const twinA = card({ id: "x", position: 5, createdAt: "2026-01-01T00:00:00Z" });
    const twinB = card({ id: "y", position: 5, createdAt: "2026-01-01T00:00:00Z" });
    expect(compareCards(twinA, twinB)).toBe(-1);
  });
});

describe("positionTop", () => {
  it("lands above the current minimum", () => {
    expect(positionTop([{ position: 10 }, { position: 30 }])).toBe(-1014);
  });
  it("returns a sane seed on an empty column", () => {
    expect(positionTop([])).toBe(1024);
  });
});

describe("positionAfter", () => {
  const column = [
    card({ id: "a", position: 10 }),
    card({ id: "b", position: 20 }),
    card({ id: "c", position: 30 }),
  ];

  it("midpoints after a target card", () => {
    expect(positionAfter(column, "a")).toBe(15);
    expect(positionAfter(column, "b")).toBe(25);
  });

  it("appends beyond the end when afterId is null", () => {
    expect(positionAfter(column, null)).toBe(30 + 1024);
  });

  it("falls back to append when the target is unknown", () => {
    expect(positionAfter(column, "zzz")).toBe(30 + 1024);
  });

  it("midpoints after the last card", () => {
    expect(positionAfter(column, "c")).toBe(30 + 512);
  });
});

describe("needsRenormalize", () => {
  it("flags collapsed gaps", () => {
    expect(needsRenormalize([10, 15, 15.0000001, 16])).toBe(true);
    expect(needsRenormalize([1, 2, 3])).toBe(false);
  });
});
