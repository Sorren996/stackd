import { useCallback, useRef, useState } from 'react';

export default function useChartViewport() {
  const scrollRef = useRef(null);
  const observer = useRef(null);
  const [measurement, setMeasurement] = useState(null);
  const attachViewport = useCallback((node) => {
    observer.current?.disconnect();
    scrollRef.current = node;
    if (!node) return;
    const measure = () => {
      if (scrollRef.current !== node || !node.clientWidth || !node.clientHeight) return;
      const width = node.clientWidth;
      setMeasurement((previous) => previous?.node === node && previous.width === width ? previous : { node, width });
    };
    observer.current = new ResizeObserver(measure);
    observer.current.observe(node);
    measure();
  }, []);
  return { scrollRef, attachViewport, measurement };
}