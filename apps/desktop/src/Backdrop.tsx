import { useState, useRef, useEffect, useMemo } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { Look } from "./appearance";
import type { Asset } from "./model";
import type { Playback } from "./native";

type Props = {
  look: Look;
  art: string;
  asset?: Asset;
  pos: Playback;
  video: boolean;
  sample?: boolean;
  chosen?: string;
};
export function Backdrop({
  look: v,
  art,
  asset,
  pos,
  video,
  sample,
  chosen,
}: Props) {
  const [path, loaded] = useState(""),
    [broken, fail] = useState(false);
  const movie = useRef<HTMLVideoElement>(null);
  const mv = v.backdrop === "mv";
  const file =
    v.backdrop === "wallpaper"
      ? (v.wallpaper?.file ?? "")
      : v.backdrop === "custom"
        ? v.file
        : mv && video && asset?.video
          ? asset.path
          : "";
  const moving = /\.(mp4|m4v|webm)$/i.test(file);
  useEffect(() => {
    let fresh = true;
    fail(false);
    loaded("");
    if (file) {
      if (file === chosen) loaded(file);
      else
        invoke<string>("background_file", { path: file })
          .then((p) => {
            if (fresh) loaded(p);
          })
          .catch(() => {
            if (fresh) fail(true);
          });
    }
    return () => {
      fresh = false;
    };
  }, [file, chosen]);
  const source = path && path === file && !broken ? convertFileSrc(path) : "";
  function syncVideo(el: HTMLVideoElement) {
    const hold = mv && (pos.paused || pos.ended);
    // A remounted paused player will not emit another position change.
    // Seek once the background has a timeline, including on metadata load.
    if (
      mv &&
      el.readyState >= 1 &&
      Math.abs(el.currentTime - pos.time) > (hold ? 0.04 : 0.4)
    )
      el.currentTime = pos.time;
    if (hold) el.pause();
    else if (el.paused) void el.play().catch(() => {});
  }
  useEffect(() => {
    if (movie.current && source) syncVideo(movie.current);
  }, [source, pos.time, pos.paused, pos.ended, mv]);
  const [peaks, load] = useState<number[]>([]);
  const wave = v.wave !== "off" && !!asset?.audio && !!asset.duration;
  useEffect(() => {
    load([]);
    let fresh = true;
    if (wave && asset)
      invoke<number[]>("waveform", {
        path: asset.path,
        duration: asset.duration,
      })
        .then((a) => {
          if (fresh) load(a);
        })
        .catch(() => {});
    return () => {
      fresh = false;
    };
  }, [asset?.path, wave]);
  const t = pos.duration ? pos.time / pos.duration : 0;
  const start = Math.floor(t * peaks.length);
  const points = useMemo(
    () =>
      Array.from({ length: 100 }, (_, i) => {
        const peak = peaks[start + i - 50] || 0;
        return peak * (0.35 + 0.65 * Math.sin((Math.PI * i) / 100));
      }),
    [start, peaks],
  );
  return (
    <>
      <div aria-hidden className="sceneBase">
        {v.backdrop !== "solid" && (
          <div
            className="artLayer"
            style={{
              filter: "blur(" + (sample ? v.blur * 0.36 : v.blur) + "px)",
              opacity: v.strength / 100,
            }}
          >
            {source && moving ? (
              <video
                key={source}
                src={source}
                loop={!mv}
                muted
                playsInline
                ref={movie}
                onLoadedMetadata={(e) => syncVideo(e.currentTarget)}
                onError={() => fail(true)}
              />
            ) : (
              <img alt="" src={source || art} onError={() => fail(true)} />
            )}
          </div>
        )}
        {v.wave !== "off" && (
          <svg
            style={{ bottom: v.level + "%" }}
            className={"waveLayer " + (v.front ? "front" : "")}
            viewBox="0 0 1000 130"
            preserveAspectRatio="none"
          >
            {peaks.length ? (
              v.wave === "bars" ? (
                points.map((a, i) => (
                  <rect
                    key={i}
                    x={i * 10}
                    y={68 - a * 60}
                    width="6"
                    rx="3"
                    height={2 + a * 120}
                  />
                ))
              ) : (
                <path
                  d={points
                    .map(
                      (a, i) =>
                        (i ? "L" : "M") +
                        i * 10 +
                        " " +
                        (66 + a * (i % 2 ? 57 : -57)),
                    )
                    .join(" ")}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                />
              )
            ) : (
              <path
                d={"M0 67 H" + Math.max(1, t * 1000)}
                stroke="currentColor"
                strokeWidth="3"
              />
            )}
          </svg>
        )}
      </div>
      {broken && (
        <small className="sceneProblem">背景不可用，已回退到封面</small>
      )}
    </>
  );
}
