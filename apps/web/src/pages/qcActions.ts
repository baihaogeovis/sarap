export type QcKind = "submit" | "reject" | "publish" | "withdraw" | "new-version";

const KINDS: Record<string, QcKind[]> = {
  draft: ["submit"],
  pending_qc: ["publish", "reject"],
  published: ["withdraw"],
  withdrawn: ["new-version"],
};

export const QC_KIND_LABEL: Record<QcKind, string> = {
  submit: "提交质检",
  reject: "打回",
  publish: "通过并发布",
  withdraw: "撤回",
  "new-version": "创建下一版本",
};

export const QC_KIND_CLASS: Record<QcKind, string> = {
  submit: "btn",
  reject: "btn ghost",
  publish: "btn accent",
  withdraw: "btn danger",
  "new-version": "btn",
};

export function qcKinds(status: string): QcKind[] {
  return KINDS[status] ?? [];
}

export function qcKindPermission(kind: QcKind): string {
  switch (kind) {
    case "submit":
      return "product.submit";
    case "reject":
      return "product.qc";
    case "publish":
      return "product.publish";
    case "withdraw":
      return "product.withdraw";
    case "new-version":
      return "product.draft";
  }
}

export function inQcQueue(status: string): boolean {
  return status in KINDS;
}
