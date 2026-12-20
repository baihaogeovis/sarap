import { useState } from "react";
import { ApiError, api } from "@sarap/api-client";
import {
  GEOPDF_BUSY_LABEL,
  GEOPDF_HINT,
  GEOPDF_LABEL,
  countPdfPages,
  geopdfFilename,
  geopdfSuccessMessage,
  readBlobBytes,
} from "./geopdf";

export function GeoPdfButton({
  path,
  filename = geopdfFilename(),
  className = "btn sm",
  disabled,
}: {
  path?: string | null;
  filename?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function onDownload() {
    if (!path) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api.downloadGeopdf(path, filename);
      const pages = countPdfPages(await readBlobBytes(result.blob));
      setNotice(geopdfSuccessMessage(pages));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "GeoPDF 专题图下载失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button className={className} type="button" disabled={disabled || busy || !path} onClick={onDownload}>
        {busy ? GEOPDF_BUSY_LABEL : GEOPDF_LABEL}
      </button>
      <p className="hint mt8">{GEOPDF_HINT}</p>
      {notice && <p className="hint">{notice}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
