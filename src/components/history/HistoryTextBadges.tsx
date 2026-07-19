import { useEffect, useRef, useState } from "react";

export function TruncatedPromptName({ value }: { value: string }) {
  const textRef = useRef<HTMLElement | null>(null);
  const [isTruncated, setIsTruncated] = useState(false);

  useEffect(() => {
    const element = textRef.current;
    if (!element) return;
    const measuredElement = element;

    function updateTruncation() {
      setIsTruncated(measuredElement.scrollWidth > measuredElement.clientWidth + 1);
    }

    updateTruncation();
    const observer = new ResizeObserver(updateTruncation);
    observer.observe(measuredElement);
    window.addEventListener("resize", updateTruncation);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateTruncation);
    };
  }, [value]);

  return (
    <span className="history-prompt-name" data-tooltip={isTruncated ? value : undefined}>
      <strong ref={textRef}>{value}</strong>
    </span>
  );
}

export function HistoryModelBadge({ value }: { value: string }) {
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [isTruncated, setIsTruncated] = useState(false);

  useEffect(() => {
    const element = textRef.current;
    if (!element) return;
    const measuredElement = element;

    function updateTruncation() {
      setIsTruncated(measuredElement.scrollWidth > measuredElement.clientWidth + 1);
    }

    updateTruncation();
    const observer = new ResizeObserver(updateTruncation);
    observer.observe(measuredElement);
    window.addEventListener("resize", updateTruncation);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateTruncation);
    };
  }, [value]);

  return (
    <span className="history-doc-chip history-doc-chip-model" data-tooltip={isTruncated ? value : undefined}>
      <span ref={textRef}>{value}</span>
    </span>
  );
}
