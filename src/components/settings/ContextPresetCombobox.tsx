import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { formatPreset } from "./constants";

export type ContextPresetOption = {
  value: number;
  label: string;
  count: number;
  unknownCount: number;
};

type ContextPresetComboboxProps = {
  value: number;
  options: ContextPresetOption[];
  onChange: (value: number) => void;
  disabled?: boolean;
};

function ContextCountChip({ option }: { option?: ContextPresetOption }) {
  const count = option?.count ?? 0;
  const unknownCount = option?.unknownCount ?? 0;

  return (
    <span
      className="minimum-context-count-chip"
      title={
        unknownCount > 0
          ? `${count} modelos cumplen el criterio; ${unknownCount} sin contexto informado.`
          : `${count} modelos cumplen el criterio.`
      }
    >
      <span>{count}</span>
      {unknownCount > 0 ? <span className="minimum-context-count-chip-unknown">+ {unknownCount} s/c</span> : null}
    </span>
  );
}

export function ContextPresetCombobox({ value, options, onChange, disabled }: ContextPresetComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();
  const selected = options.find((option) => option.value === value) || options[0];

  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const choices = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') || [])];
    if (!choices.length) return;
    event.preventDefault();
    const current = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (current + 1) % choices.length : (current - 1 + choices.length) % choices.length;
    choices[next].focus();
  }

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div className="context-combobox" ref={rootRef}>
      <button
        ref={triggerRef}
        className="context-combobox-trigger"
        type="button"
        disabled={disabled}
        aria-label="Seleccionar contexto minimo"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setIsOpen(true);
            requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('[role="option"]')?.focus());
          }
          if (event.key === "Escape") setIsOpen(false);
        }}
        onClick={() => setIsOpen((current) => !current)}
      >
        <span>{selected?.label || formatPreset(value)}</span>
        <ContextCountChip option={selected} />
        <ChevronDown size={16} />
      </button>

      {isOpen ? (
        <div id={listboxId} className="context-combobox-popover" role="listbox" aria-label="Contextos minimos" onKeyDown={handleListKeyDown}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              tabIndex={option.value === value ? 0 : -1}
              onClick={() => {
                onChange(option.value);
                setIsOpen(false);
              }}
            >
              <span>{option.label}</span>
              <ContextCountChip option={option} />
              {option.value === value ? <Check size={14} /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
