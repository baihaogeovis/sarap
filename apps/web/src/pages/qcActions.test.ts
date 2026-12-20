import { describe, expect, it } from "vitest";
import { QC_KIND_LABEL, inQcQueue, qcKindPermission, qcKinds } from "./qcActions";

describe("qc actions", () => {
  it("offers 创建下一版本 only after withdraw, and only to product.draft", () => {
    expect(qcKinds("withdrawn")).toEqual(["new-version"]);
    expect(QC_KIND_LABEL["new-version"]).toBe("创建下一版本");
    expect(qcKindPermission("new-version")).toBe("product.draft");
    expect(inQcQueue("withdrawn")).toBe(true);
  });

  it("keeps the mandatory QC path and does not publish a draft", () => {
    expect(qcKinds("draft")).toEqual(["submit"]);
    expect(qcKinds("pending_qc")).toEqual(["publish", "reject"]);
    expect(QC_KIND_LABEL.publish).toBe("通过并发布");
    expect(qcKinds("published")).toEqual(["withdraw"]);
    expect(qcKinds("draft")).not.toContain("publish");
    expect(qcKinds("draft")).not.toContain("new-version");
    expect(qcKinds("published")).not.toContain("new-version");
    expect(qcKindPermission("withdraw")).toBe("product.withdraw");
    expect(inQcQueue("failed")).toBe(false);
  });
});
