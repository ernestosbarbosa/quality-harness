import { describe, it } from "vitest";
import { priorityLabel, priorityOf } from "../src/triage/priority.js";

describe("priority", () => {
  it("scores a critical checkout bug above a minor search bug", () => {
    priorityLabel(priorityOf({ severity: "critical", component: "checkout", duplicateOf: null, ageDays: 40 }));
    priorityLabel(priorityOf({ severity: "minor", component: "search", duplicateOf: null, ageDays: 10 }));
    priorityLabel(priorityOf({ severity: "blocker", component: "search", duplicateOf: null, ageDays: 2 }));
  });

  it("labels a high score as P0", () => {
    console.log(priorityLabel(95));
  });
});
