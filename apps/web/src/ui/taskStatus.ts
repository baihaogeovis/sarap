import type { Task } from "@sarap/api-client";
import { formatShanghai } from "./format";

const ACTIVE = new Set(["queued", "running"]);

export function isActiveTask(status: string): boolean {
  return ACTIVE.has(status);
}

export function formatElapsed(started?: string | null, finished?: string | null, now = Date.now()): string {
  if (!started) return "";
  const start = new Date(started).getTime();
  if (Number.isNaN(start)) return "";
  const end = finished ? new Date(finished).getTime() : now;
  if (Number.isNaN(end) || end < start) return "";
  const total = Math.max(0, Math.floor((end - start) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours} 小时 ${minutes} 分 ${String(seconds).padStart(2, "0")} 秒`;
  if (minutes > 0) return `${minutes} 分 ${String(seconds).padStart(2, "0")} 秒`;
  return `${seconds} 秒`;
}

export function taskClock(task: Pick<Task, "created_at" | "started_at" | "finished_at" | "status">, now = Date.now()): {
  startedLabel: string;
  elapsedLabel: string;
} {
  const started = task.started_at || (task.status === "queued" ? task.created_at : task.started_at);
  const startedLabel = started ? formatShanghai(started, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
  const active = isActiveTask(task.status);
  const finished = active ? null : task.finished_at;
  const elapsedLabel = active || finished ? formatElapsed(started, finished, now) : "";
  return { startedLabel, elapsedLabel };
}

const ERROR_COPY: Record<string, string> = {
  GPT_NOT_FOUND: "未找到 SNAP gpt。真实处理链已失败，没有改走 mock。请在处理环境安装 gpt 后重跑。",
  PROCESSING_FAILED: "引擎处理失败。",
  GRID_MISALIGNED: "栅格与区域分析网格未对齐。",
  COVERAGE_TOO_LOW: "有效覆盖不足，任务未通过硬质控。",
  ENGINE_UNAVAILABLE: "处理引擎不可用。编目、质检和发布仍可继续。",
};

export function taskFailureDiagnostic(task: Pick<Task, "status" | "error_code" | "error_message" | "step" | "engine_job_id">): {
  title: string;
  detail: string;
  code: string;
} | null {
  if (task.status !== "failed" && task.status !== "cancelled") return null;
  const code = (task.error_code || "").trim();
  const known = code ? ERROR_COPY[code] : "";
  const message = (task.error_message || "").trim();
  const parts = [
    known,
    message && message !== known ? message : "",
    task.step ? `失败步骤：${task.step}` : "",
    task.engine_job_id ? `引擎作业 ${task.engine_job_id}` : "",
  ].filter(Boolean).map((part) => (/[。.!？]$/.test(part) ? part : `${part}。`));
  return {
    title: task.status === "cancelled" ? "任务已取消" : "处理失败",
    detail: parts.join(" ") || "可按原参数重跑。已发布成果不会被重跑覆盖。",
    code,
  };
}

export function productQcWarnings(metadata: Record<string, unknown> | undefined): string[] {
  const raw = metadata?.qc_warnings ?? metadata?.warnings;
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => String(item)).filter(Boolean);
}
