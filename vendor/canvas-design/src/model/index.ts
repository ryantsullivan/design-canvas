// @canvas/design/model: the types of a model file, `shop.model`, as a page gets it from its engine and sends changes
// back. engine/crates/canvas-model reads and writes the file. docs/MODEL.md has the format and the rules.

import type { MetricDay, MetricField, MetricParts, MetricProblem } from '../metrics';

/** What a page shows of a model. */
export interface ModelView {
  /** Every line but the comments, in the order of the file. */
  lines: ModelLine[];
  suggestions: ModelSuggestion[];
  /** What a bar opens into, from broad to fine. For a field that is in several, the first counts. */
  levels: MetricField[][];
  /**
   * Which fields mean the same in two tables, from the many rows to the one. On the first side, a part of the calendar
   * can stand among them, such as `Calendar[Weekday]`. With `both`, a row of either table can belong to many of the
   * other, and the two sides do not mean the same.
   */
  links: { from: MetricField[]; to: MetricField[]; both?: boolean }[];
  /** The dates that lines of the file name. `PageMetrics.dates` has those of all tables. */
  dates: MetricField[];
  problems: MetricProblem[];
  /** For `PageMetrics.model`. */
  metrics?: string;
  /** Why there are no numbers at all, when there are none. */
  stopped?: MetricProblem;
}

export type ModelSort =
  | 'metric'
  | 'input'
  | 'scenario'
  | 'table'
  | 'column'
  | 'link'
  | 'calendar'
  | 'season'
  | 'stages'
  | 'field'
  | 'currency'
  | 'check'
  | 'level'
  | 'event'
  | 'events'
  | 'query'
  | 'command';

export interface ModelLine {
  /** What an edit calls it by, such as `metric revenue`. */
  key: string;
  sort: ModelSort;
  /** From 1. */
  line: number;
  text: string;
  /** For menus. They go back into an edit, changed or not. A line that cannot be read has none. */
  parts?: MetricParts;
  verified?: { by: string; on: MetricDay };
}

export interface ModelAuthor {
  kind: 'claude' | 'person';
  name: string;
}

export interface ModelSuggestion {
  id: string;
  author: ModelAuthor;
  createdAt: string;
  /** Shared by the suggestions of one request. */
  batch?: string;
  reason?: string;
  changes: ModelChange[];
  /** The metrics whose numbers it can move. */
  moves: string[];
}

/** A line as it was and as it would be. A new one has no `before`, and one that goes has no `after`. */
export interface ModelChange {
  before?: string;
  after?: string;
  /** `done`: the model has it already. `stale`: the line was changed since, so it can only be rejected. */
  standing: 'open' | 'done' | 'stale';
}

/** A line as text, or its parts from a menu. */
export type ModelWritten = string | MetricParts;

/** One step of a change. All steps that are sent together are made, or none. */
export type ModelEdit =
  | { op: 'add'; line: ModelWritten }
  | { op: 'set'; key: string; line: ModelWritten }
  | { op: 'remove'; key: string }
  /** Wherever the model has the name. An input goes by `metric`, as a formula names both alike. A field is `Sales[Revenue]`, to `Net revenue`. */
  | { op: 'rename'; what: 'metric' | 'table' | 'field'; name: string; to: string }
  /** Only for a person who looked at it. */
  | { op: 'verify'; metric: string; by: string; on: MetricDay }
  | { op: 'unverify'; metric: string }
  | {
      op: 'suggest';
      id: string;
      author: ModelAuthor;
      createdAt: string;
      batch?: string;
      reason?: string;
      edits: ModelEdit[];
    }
  /** `changes` by their places from 0, or all of them. */
  | { op: 'settle'; suggestion: string; accept: boolean; changes?: number[] };

/** What to tell about a change that was made. */
export interface ModelChanged {
  /** Metrics whose numbers can be different now. */
  moved: string[];
  /** What is wrong now and was not before. */
  problems: MetricProblem[];
  /** Suggested changes that stay, and why. */
  refused: { change: number; why: string }[];
}
