import { useEffect, useState } from "react";
import { api, type MapPayload } from "@sarap/api-client";

export function usePublishedMap(areaId: string, projectId?: string, sceneCode?: string) {
  const [payload, setPayload] = useState<MapPayload | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!projectId || !areaId) {
      setPayload(null);
      setPhase(areaId ? "loading" : "ready");
      return;
    }
    let cancelled = false;
    setPhase("loading");
    setError("");
    api
      .mapLayers(areaId, projectId, sceneCode || undefined)
      .then((next) => {
        if (cancelled) return;
        setPayload(next);
        setPhase("ready");
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setPayload(null);
        setError(err.message || "地图产品加载失败");
        setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [areaId, projectId, sceneCode]);

  return { payload, phase, error };
}
