import { useEffect, useRef, useState } from "react";

const TOOLTIP_DELAY_MS = 650;

function useDelayedTruncatedTooltip<T extends HTMLElement>(value: string) {
  const textRef = useRef<T | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isTruncated, setIsTruncated] = useState(false);
  const [isTooltipVisible, setIsTooltipVisible] = useState(false);

  function clearTooltipTimer() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function measureTruncation() {
    const element = textRef.current;
    const nextIsTruncated = element ? element.scrollWidth > element.clientWidth + 1 : false;
    setIsTruncated(nextIsTruncated);
    return nextIsTruncated;
  }

  function showTooltipWithDelay() {
    clearTooltipTimer();
    if (!measureTruncation()) return;
    timerRef.current = setTimeout(() => setIsTooltipVisible(true), TOOLTIP_DELAY_MS);
  }

  function hideTooltip() {
    clearTooltipTimer();
    setIsTooltipVisible(false);
  }

  useEffect(() => {
    const element = textRef.current;
    if (!element) return;
    const measuredElement = element;

    function updateTruncation() {
      const nextIsTruncated = measuredElement.scrollWidth > measuredElement.clientWidth + 1;
      setIsTruncated(nextIsTruncated);
      if (!nextIsTruncated) hideTooltip();
    }

    updateTruncation();
    const observer = new ResizeObserver(updateTruncation);
    observer.observe(measuredElement);
    window.addEventListener("resize", updateTruncation);

    return () => {
      clearTooltipTimer();
      observer.disconnect();
      window.removeEventListener("resize", updateTruncation);
    };
  }, [value]);

  return { hideTooltip, isTooltipVisible, isTruncated, showTooltipWithDelay, textRef };
}

export function TruncatedPromptName({ value }: { value: string }) {
  const { hideTooltip, isTooltipVisible, isTruncated, showTooltipWithDelay, textRef } = useDelayedTruncatedTooltip<HTMLElement>(value);

  return (
    <span
      className="history-prompt-name"
      aria-label={value}
      onMouseEnter={showTooltipWithDelay}
      onMouseLeave={hideTooltip}
    >
      <strong ref={textRef}>{value}</strong>
      {isTruncated && isTooltipVisible ? (
        <span className="history-floating-tooltip" role="tooltip">
          {value}
        </span>
      ) : null}
    </span>
  );
}

export function TruncatedVideoTitle({ value }: { value: string }) {
  const { hideTooltip, isTooltipVisible, isTruncated, showTooltipWithDelay, textRef } = useDelayedTruncatedTooltip<HTMLElement>(value);

  return (
    <span
      className="history-video-title"
      aria-label={value}
      onMouseEnter={showTooltipWithDelay}
      onMouseLeave={hideTooltip}
    >
      <strong ref={textRef}>{value}</strong>
      {isTruncated && isTooltipVisible ? (
        <span className="history-floating-tooltip" role="tooltip">
          {value}
        </span>
      ) : null}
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
