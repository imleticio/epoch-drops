// The screen switcher: pill tabs with one white indicator that slides under
// the selected tab (instant under reduced motion). The selection follows the
// click at once; there is always exactly one indicator.
import { useLayoutEffect, useRef, useState } from "react";

interface Props<T extends string> {
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: Props<T>) {
  const nav = useRef<HTMLElement>(null);
  const [box, setBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  // No slide on the first placement (it would grow in from the left).
  const [placed, setPlaced] = useState(false);

  // Before paint: the indicator moves in the same frame as the selection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure the newly pressed tab
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    const measure = () => {
      const button = el.querySelector<HTMLElement>("[aria-pressed=true]");
      if (button) {
        setBox({
          x: button.offsetLeft,
          y: button.offsetTop,
          w: button.offsetWidth,
          h: button.offsetHeight,
        });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);

  useLayoutEffect(() => {
    if (box && !placed) {
      const frame = requestAnimationFrame(() => setPlaced(true));
      return () => cancelAnimationFrame(frame);
    }
  }, [box, placed]);

  return (
    <nav
      ref={nav}
      className="relative flex gap-1 rounded-full bg-surface p-1 sm:inline-flex"
      aria-label={label}
    >
      {box && (
        <span
          data-tab-indicator=""
          aria-hidden="true"
          className={`absolute top-0 left-0 rounded-full bg-fg ${placed ? "transition-[translate,width,height] duration-200 ease-out motion-reduce:transition-none" : ""}`}
          style={{
            translate: `${box.x}px ${box.y}px`,
            width: box.w,
            height: box.h,
          }}
        />
      )}
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={t.id === value}
          className={`relative flex-auto bg-transparent px-3 py-2 whitespace-nowrap sm:flex-none sm:px-4 ${t.id === value ? "text-bg" : "text-muted enabled:hover:text-fg"}`}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}
