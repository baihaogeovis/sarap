import { describe, expect, it } from "vitest";
import { formatElapsed, productQcWarnings, taskClock, taskFailureDiagnostic } from "./taskStatus";

describe("async task diagnostics", () => {
  it("explains GPT_NOT_FOUND without implying a mock fallback", () => {
    const diagnostic = taskFailureDiagnostic({
      status: "failed",
      error_code: "GPT_NOT_FOUND",
      error_message: "gpt executable not found",
      step: "snap_terrain",
      engine_job_id: "job-9",
    });
    expect(diagnostic?.code).toBe("GPT_NOT_FOUND");
    expect(diagnostic?.detail).toContain("未找到 SNAP gpt");
    expect(diagnostic?.detail).toContain("没有改走 mock");
    expect(diagnostic?.detail).toContain("snap_terrain");
    expect(diagnostic?.detail).toContain("job-9");
    expect(diagnostic?.detail).toContain("引擎作业 job-9。");
  });

  it("does not keep counting elapsed time after a task has failed", () => {
    const clock = taskClock(
      {
        status: "failed",
        created_at: "2026-12-20T01:00:00Z",
        started_at: "2026-12-20T01:00:00Z",
        finished_at: null,
      },
      Date.parse("2026-12-20T16:00:00Z"),
    );
    expect(clock.elapsedLabel).toBe("");
  });

  it("formats elapsed processing time and Shanghai clocks", () => {
    expect(formatElapsed("2026-12-20T01:00:00Z", "2026-12-20T01:02:03Z")).toBe("2 分 03 秒");
    const clock = taskClock(
      {
        status: "running",
        created_at: "2026-12-20T01:00:00Z",
        started_at: "2026-12-20T01:00:00Z",
        finished_at: null,
      },
      Date.parse("2026-12-20T01:00:45Z"),
    );
    expect(clock.elapsedLabel).toBe("45 秒");
    expect(clock.startedLabel).toContain("09:00:00");
  });

  it("reads qc warnings from product metadata", () => {
    expect(productQcWarnings({ qc_warnings: ["coverage low", ""] })).toEqual(["coverage low"]);
    expect(productQcWarnings({})).toEqual([]);
  });
});
