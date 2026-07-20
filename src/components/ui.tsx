import { useRef, type ButtonHTMLAttributes, type KeyboardEvent, type LabelHTMLAttributes, type ReactNode } from "react";

type ButtonVariant = "primary" | "secondary" | "subtle" | "danger";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  compact?: boolean;
};

export function Button({ variant = "secondary", compact, className = "", ...props }: ButtonProps) {
  const variantClass =
    variant === "primary"
      ? "primary-button"
      : variant === "subtle"
        ? "primary-button subtle-primary-button"
        : variant === "danger"
          ? "secondary-button danger-button"
          : "secondary-button";
  return <button className={`${variantClass}${compact ? " compact-button" : ""}${className ? ` ${className}` : ""}`} {...props} />;
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function IconButton({ className = "", ...props }: IconButtonProps) {
  return <button className={`icon-button${className ? ` ${className}` : ""}`} {...props} />;
}

type ChipProps = {
  children: ReactNode;
  className?: string;
  title?: string;
};

export function Chip({ children, className = "", title }: ChipProps) {
  return (
    <span className={`group-chip${className ? ` ${className}` : ""}`} title={title}>
      {children}
    </span>
  );
}

type FieldProps = LabelHTMLAttributes<HTMLLabelElement> & {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
};

export function Field({ label, children, hint, className = "", ...props }: FieldProps) {
  return (
    <label className={`field${className ? ` ${className}` : ""}`} {...props}>
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

type TabItem<T extends string> = {
  id: T;
  label: string;
  icon?: ReactNode;
};

type TabsProps<T extends string> = {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
};

export function Tabs<T extends string>({ items, value, onChange }: TabsProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % items.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + items.length) % items.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = items.length - 1;
    if (nextIndex === undefined) return;
    event.preventDefault();
    onChange(items[nextIndex].id);
    refs.current[nextIndex]?.focus();
  }

  return (
    <div className="tabs-row" role="tablist" aria-label="Secciones de configuracion">
      {items.map((item, index) => (
        <button
          key={item.id}
          id={`${item.id}-tab`}
          ref={(element) => { refs.current[index] = element; }}
          type="button"
          role="tab"
          aria-selected={item.id === value}
          aria-controls={`${item.id}-panel`}
          tabIndex={item.id === value ? 0 : -1}
          onKeyDown={(event) => handleKeyDown(event, index)}
          onClick={() => onChange(item.id)}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`empty-state${className ? ` ${className}` : ""}`}>{children}</div>;
}

export function StatusBadge({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`count-badge${className ? ` ${className}` : ""}`}>{children}</span>;
}
