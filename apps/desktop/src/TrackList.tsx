import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Track } from "./model";

// Keep playback ticks independent of library size. Queue and selection still
// operate on all matching IDs, including the rows beyond the viewport.
export function TrackList({
  rows,
  className,
  height,
  children,
  empty,
}: {
  rows: Track[];
  className: string;
  height: number;
  children: (item: Track, index: number) => ReactNode;
  empty: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [viewport, resize] = useState(720);
  const [top, scroll] = useState(0);
  useLayoutEffect(() => {
    const node = root.current!;
    const update = () => resize(node.clientHeight);
    const observer = new ResizeObserver(update);
    observer.observe(node);
    update();
    return () => observer.disconnect();
  }, []);
  const count = Math.ceil(viewport / height) + 16;
  const first = Math.min(
    Math.max(0, rows.length - count),
    Math.max(0, top - 8),
  );
  const last = Math.min(first + count, rows.length);
  return (
    <div
      ref={root}
      className={className}
      onScroll={(e) => scroll(Math.floor(e.currentTarget.scrollTop / height))}
    >
      {!rows.length ? (
        empty
      ) : (
        <>
          <div aria-hidden style={{ height: first * height }} />
          {rows.slice(first, last).map((t, i) => children(t, first + i))}
          <div aria-hidden style={{ height: (rows.length - last) * height }} />
        </>
      )}
    </div>
  );
}
