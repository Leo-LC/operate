"use client";

import * as React from "react";
import { ChevronDownIcon, SearchIcon, XIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import type {
  ProjectHorizon,
  ProjectLevel,
  ProjectLocation,
  ProjectParticipant,
  ProjectsFilters,
} from "../types";
import { LEVEL_LABELS, HORIZON_LABELS } from "../types";
import styles from "../projects.module.css";

export interface FiltersBarProps {
  filters: ProjectsFilters;
  participants: ProjectParticipant[];
  locations: ProjectLocation[];
  meId: string;
  onFilters: (next: ProjectsFilters) => void;
  onClear: () => void;
}

const LEVEL_OPTIONS: ProjectLevel[] = ["low", "medium", "high"];
const HORIZON_OPTIONS: ProjectHorizon[] = ["this_month", "this_quarter", "later"];

export function FiltersBar({ filters, participants, locations, meId, onFilters, onClear }: FiltersBarProps) {
  const selectedAssigneeId =
    filters.assignee && typeof filters.assignee === "object"
      ? filters.assignee.participantId
      : null;
  const assigneeLabel =
    filters.assignee === "me"
      ? "Mine"
      : filters.assignee === "unassigned"
        ? "Unassigned"
        : selectedAssigneeId
          ? (participants.find((p) => p.id === selectedAssigneeId)?.name ?? "Assignee")
          : "Assignee";

  const active =
    filters.query.trim() ||
    filters.locationIds.length > 0 ||
    !filters.includeCrossShop ||
    filters.assignee ||
    filters.urgency ||
    filters.importance ||
    filters.horizon ||
    filters.overdueOnly;

  return (
    <div className={styles["proj-filters"]}>
      <div className={styles["proj-search"]}>
        <SearchIcon size={13} aria-hidden />
        <input
          className={styles["proj-search-input"]}
          type="search"
          placeholder="Search title, description, next action…"
          aria-label="Search tasks"
          value={filters.query}
          onChange={(e) => onFilters({ ...filters, query: e.target.value })}
        />
        {filters.query && (
          <button
            type="button"
            aria-label="Clear search"
            className={styles["proj-iconbtn"]}
            onClick={() => onFilters({ ...filters, query: "" })}
          >
            <XIcon size={12} />
          </button>
        )}
      </div>

      {/* Shops — multi-select pill row (explicit cross-shop toggle beside it). */}
      <div className={styles["proj-filtergroup"]}>
        <span>Shops:</span>
        {locations.slice(0, 8).map((location) => (
          <button
            key={location.id}
            type="button"
            className={styles["proj-pill"]}
            aria-pressed={filters.locationIds.includes(location.id)}
            data-active={filters.locationIds.includes(location.id) ? "true" : undefined}
            onClick={() =>
              onFilters({
                ...filters,
                locationIds: filters.locationIds.includes(location.id)
                  ? filters.locationIds.filter((id) => id !== location.id)
                  : [...filters.locationIds, location.id],
              })
            }
          >
            {location.name}
          </button>
        ))}
        <button
          type="button"
          className={styles["proj-pill"]}
          aria-pressed={!filters.includeCrossShop}
          data-active={!filters.includeCrossShop ? "true" : undefined}
          onClick={() => onFilters({ ...filters, includeCrossShop: !filters.includeCrossShop })}
        >
          {!filters.includeCrossShop ? "No cross-shop" : "Cross-shop"}
        </button>
      </div>

      {/* Assignee */}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button type="button" className={styles["proj-pill"]} aria-label={`Filter by assignee: ${assigneeLabel}`}>
              {assigneeLabel} <ChevronDownIcon size={11} />
            </button>
          }
        />
        <DropdownMenuContent align="start" sideOffset={4}>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Assignee</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={filters.assignee === "me"}
              onClick={() => onFilters({ ...filters, assignee: filters.assignee === "me" ? null : "me" })}
            >
              Me
            </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={filters.assignee === "unassigned"}
            onClick={() =>
              onFilters({ ...filters, assignee: filters.assignee === "unassigned" ? null : "unassigned" })
            }
          >
            Unassigned
          </DropdownMenuCheckboxItem>
          {participants
            .filter((p) => p.id !== meId)
            .map((p) => {
              const checked = selectedAssigneeId === p.id;
              return (
                <DropdownMenuCheckboxItem
                  key={p.id}
                  checked={checked}
                  onClick={() => onFilters({ ...filters, assignee: checked ? null : { participantId: p.id } })}
                >
                  {p.name ?? p.email}
                </DropdownMenuCheckboxItem>
              );
            })}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Urgency / Importance / Horizon */}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={styles["proj-pill"]}
              aria-label={`Filter by urgency: ${filters.urgency ? LEVEL_LABELS[filters.urgency] : "any"}`}
            >
              Urgency: {filters.urgency ? LEVEL_LABELS[filters.urgency] : "any"} <ChevronDownIcon size={11} />
            </button>
          }
        />
        <DropdownMenuContent align="start" sideOffset={4}>
          {LEVEL_OPTIONS.map((level) => (
            <DropdownMenuCheckboxItem
              key={level}
              checked={filters.urgency === level}
              onClick={() => onFilters({ ...filters, urgency: filters.urgency === level ? null : level })}
            >
              {LEVEL_LABELS[level]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={styles["proj-pill"]}
              aria-label={`Filter by importance: ${filters.importance ? LEVEL_LABELS[filters.importance] : "any"}`}
            >
              Importance: {filters.importance ? LEVEL_LABELS[filters.importance] : "any"} <ChevronDownIcon size={11} />
            </button>
          }
        />
        <DropdownMenuContent align="start" sideOffset={4}>
          {LEVEL_OPTIONS.map((level) => (
            <DropdownMenuCheckboxItem
              key={level}
              checked={filters.importance === level}
              onClick={() => onFilters({ ...filters, importance: filters.importance === level ? null : level })}
            >
              {LEVEL_LABELS[level]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={styles["proj-pill"]}
              aria-label={`Filter by horizon: ${filters.horizon ? HORIZON_LABELS[filters.horizon] : "any"}`}
            >
              Horizon: {filters.horizon ? HORIZON_LABELS[filters.horizon] : "any"} <ChevronDownIcon size={11} />
            </button>
          }
        />
        <DropdownMenuContent align="start" sideOffset={4}>
          {HORIZON_OPTIONS.map((h) => (
            <DropdownMenuCheckboxItem
              key={h}
              checked={filters.horizon === h}
              onClick={() => onFilters({ ...filters, horizon: filters.horizon === h ? null : h })}
            >
              {HORIZON_LABELS[h]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <button
        type="button"
        className={styles["proj-pill"]}
        aria-pressed={filters.overdueOnly}
        data-active={filters.overdueOnly ? "true" : undefined}
        onClick={() => onFilters({ ...filters, overdueOnly: !filters.overdueOnly })}
      >
        Overdue
      </button>

      {active ? (
        <button type="button" className={styles["proj-clear"]} onClick={onClear}>
          Clear all filters
        </button>
      ) : null}
    </div>
  );
}
