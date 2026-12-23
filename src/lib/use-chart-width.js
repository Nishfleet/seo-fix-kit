import { useCallback, useEffect, useState } from "react";

export function useChartWidth(fallback = 640, minimum = 240) {
  const [node, setNode] = useState(null);
  const [width, setWidth] = useState(fallback);
  const ref = useCallback((element) => setNode(element), []);
  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setWidth(Math.max(minimum, next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, minimum]);
  return { ref, width };
}
