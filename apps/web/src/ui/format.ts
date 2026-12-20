import type { Product, Task } from "@sarap/api-client";

const SHANGHAI = "Asia/Shanghai";

export function formatShanghai(value?: string | null, options?: Intl.DateTimeFormatOptions): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: SHANGHAI,
    hourCycle: "h23",
    ...options,
  }).format(date);
}

function shanghaiParts(value: Date, kinds: Intl.DateTimeFormatOptions): Record<string, string> {
  const parts = new Intl.DateTimeFormat("zh-CN", { timeZone: SHANGHAI, hourCycle: "h23", ...kinds }).formatToParts(value);
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
}

export function formatToday(now = new Date()): string {
  const part = shanghaiParts(now, { year: "numeric", month: "long", day: "numeric", weekday: "long" });
  return `${part.year}年${part.month}${part.day}日 ${part.weekday}`;
}

export function formatMonthDay(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const part = shanghaiParts(date, { month: "2-digit", day: "2-digit" });
  return `${part.month}-${part.day}`;
}

export function formatWindow(start?: string | null, end?: string | null): string {
  if (!start) return "";
  const date = new Date(start);
  if (Number.isNaN(date.getTime())) return "";
  const part = shanghaiParts(date, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const day = `${part.month}-${part.day}`;
  const startClock = `${part.hour}:${part.minute}`;
  if (!end) return `成像 ${day} ${startClock}`;
  const endDate = new Date(end);
  if (Number.isNaN(endDate.getTime())) return `成像 ${day} ${startClock}`;
  const endPart = shanghaiParts(endDate, { hour: "2-digit", minute: "2-digit" });
  return `时窗 ${day} ${startClock}–${endPart.hour}:${endPart.minute}`;
}

/** Hectares with 2 decimals, plus integer square meters. */
export function formatArea(ha?: number | null): string {
  if (ha == null || Number.isNaN(Number(ha))) return "—";
  const value = Number(ha);
  const hectares = value.toFixed(2);
  const meters = Math.round(value * 10000).toLocaleString("zh-CN");
  return `${hectares} ha（${meters} m²）`;
}

export function suggestedHours(minutes?: number | null): string {
  const value = minutes && minutes > 0 ? minutes : 240;
  const hours = value / 60;
  const text = Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
  return `${text} 小时`;
}

export type AreaReadout = {
  primaryLabel: string;
  primary: string;
  rows: { label: string; value: string }[];
  hasBaseline: boolean;
};

/** Area copy follows baseline presence. Never labels extracted water as 本次淹没. */
export function areaReadout(product: {
  flood_event_status?: string | null;
  extracted_water_ha?: number | null;
  water_current_ha?: number | null;
  flood_event_ha?: number | null;
}): AreaReadout {
  const hasBaseline = product.flood_event_status === "computed";
  if (hasBaseline) {
    return {
      hasBaseline: true,
      primaryLabel: "本次淹没面积",
      primary: formatArea(product.flood_event_ha),
      rows: [
        { label: "当期水体面积", value: formatArea(product.water_current_ha) },
        { label: "本次淹没面积", value: formatArea(product.flood_event_ha) },
      ],
    };
  }
  const extracted = product.extracted_water_ha ?? product.water_current_ha;
  return {
    hasBaseline: false,
    primaryLabel: "提取水体面积（未扣本底）",
    primary: formatArea(extracted),
    rows: [{ label: "提取水体面积（未扣本底）", value: formatArea(extracted) }],
  };
}

export const ROLE_LABEL: Record<string, string> = {
  admin: "管理员",
  duty_officer: "值班员",
  readonly: "只读",
};

export const SCENE_LABEL: Record<string, string> = {
  flood: "洪水应急",
};

export function sceneLabel(code?: string | null): string {
  if (!code) return "场景";
  return SCENE_LABEL[code] ?? code;
}

export type PhaseIndex = 0 | 1 | 2 | 3;

export type PhaseInfo = {
  index: PhaseIndex;
  failed: boolean;
  complete: boolean;
  chip: string;
  chipClass: "run" | "fail" | "qc" | "pub" | "reject" | "draft";
};

export function taskPhase(task: Task, products: Product[]): PhaseInfo {
  const linked = products.filter((product) => product.task_id === task.id);
  const newest = linked[0];
  if (task.status === "failed" || task.status === "cancelled") {
    return {
      index: 1,
      failed: true,
      complete: false,
      chip: task.status === "cancelled" ? "已取消" : "处理失败",
      chipClass: "fail",
    };
  }
  if (newest?.status === "published") {
    return { index: 3, failed: false, complete: true, chip: "已发布", chipClass: "pub" };
  }
  if (newest?.status === "withdrawn") {
    return { index: 3, failed: false, complete: false, chip: "已撤回", chipClass: "reject" };
  }
  if (newest?.status === "pending_qc") {
    return { index: 2, failed: false, complete: false, chip: "待质检", chipClass: "qc" };
  }
  if (task.status === "queued" || (task.status === "running" && task.progress < 30)) {
    return { index: 0, failed: false, complete: false, chip: "找数中", chipClass: "run" };
  }
  if (task.status === "running") {
    return { index: 1, failed: false, complete: false, chip: "处理中", chipClass: "run" };
  }
  if (newest?.status === "draft") {
    return { index: 1, failed: false, complete: false, chip: "草稿", chipClass: "draft" };
  }
  if (task.status === "succeeded") {
    return { index: 1, failed: false, complete: false, chip: "处理完成", chipClass: "run" };
  }
  return { index: 0, failed: false, complete: false, chip: "找数中", chipClass: "run" };
}

export function isInProgress(task: Task, products: Product[]): boolean {
  const phase = taskPhase(task, products);
  return !phase.complete && phase.chip !== "已撤回";
}

export const PIPELINE = ["找数", "处理", "质检", "发布"] as const;

export function crsText(code?: string | null): string {
  if (!code) return "（待配置）";
  if (code.includes("4490")) return `${code}（CGCS2000）`;
  if (/^EPSG:45(4[5-9]|5\d)$/.test(code)) return `${code}（高斯克吕格）`;
  return code;
}

export function depthKey(key: string): boolean {
  return /depth|水深|water_depth|flood_depth/i.test(key);
}
