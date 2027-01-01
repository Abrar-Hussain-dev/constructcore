import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

// Loads a path from the API and keeps the result, the error and a reload function together.
export function useLoad<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(path !== null);
  const reload = useCallback(() => {
    if (path === null) { setData(null); setLoading(false); return Promise.resolve(); }
    setLoading(true);
    return api<T>(path).then((d) => { setData(d); setError(""); }).catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
  }, [path]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload, ...deps]);
  return { data, error, loading, reload, setData };
}
