// A fighter's highlight video from the UFC's YouTube channel (ufc_embedded/highlights.py), as a
// still with a play button: YouTube's player (its scripts and cookies) loads only once it's
// pressed, from youtube-nocookie.com, so the page stays fast and private until then. A video the
// UFC has since taken down (its still fails, or is YouTube's 120x90 grey stand-in) hides the whole
// section until the next data refresh finds it gone (highlights.py) and looks again.

import { useState } from "react";

export function Highlight({ video, name }: { video: { id: string; title: string }; name: string }) {
  const [playing, setPlaying] = useState(false);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <section className="seo-highlights">
      <h2>Highlights</h2>
      <figure className="seo-video">
        <div className="seo-video-frame">
          {playing ? (
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0&modestbranding=1`}
              title={video.title || `${name} highlights`}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
            />
          ) : (
            <button type="button" onClick={() => setPlaying(true)} aria-label={`Play: ${video.title || `${name} highlights`}`}>
              <img
                src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
                alt=""
                loading="lazy"
                onError={() => setGone(true)}
                onLoad={(e) => e.currentTarget.naturalWidth < 200 && setGone(true)}
              />
              <span className="seo-video-play" aria-hidden>
                <svg viewBox="0 0 24 24" width="26" height="26">
                  <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
                </svg>
              </span>
            </button>
          )}
        </div>
        <figcaption>
          {video.title}{" "}
          <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noopener noreferrer">
            UFC on YouTube ↗
          </a>
        </figcaption>
      </figure>
    </section>
  );
}
