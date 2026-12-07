import assert from "node:assert/strict";
import test from "node:test";
import { withMedia } from "../shared/fix-kit-files.js";
import { normalizeVideoUrl, pageVideoSources, videoSourcesFromMarkup } from "../shared/video-sources.js";

const ELEMENTOR = `<div class="elementor-element elementor-widget elementor-widget-video" data-widget_type="video.default"
  data-settings="{&quot;youtube_url&quot;:&quot;https:\\/\\/www.youtube.com\\/watch?v=dQw4w9WgXcQ&quot;,&quot;video_type&quot;:&quot;youtube&quot;,&quot;image_overlay&quot;:{&quot;url&quot;:&quot;x.jpg&quot;}}">
  <div class="elementor-custom-embed-image-overlay"><img src="x.jpg"></div></div>`;

test("finds videos that page builders and lazy loaders add without an iframe src", () => {
  const html = [
    ELEMENTOR,
    `<div class="elementor-widget-video" data-settings='{"video_type":"vimeo","vimeo_url":"https://vimeo.com/76979871"}'></div>`,
    `<div class="elementor-widget-video" data-settings='{"video_type":"hosted","hosted_url":{"url":"/wp-content/uploads/tour.mp4"}}'></div>`,
    `<div class="rll-youtube-player" data-src="https://www.youtube.com/embed/aqz-KE-bpKQ" data-id="aqz-KE-bpKQ"></div>`,
    `<iframe data-src="https://player.vimeo.com/video/148751763?h=1" class="lazyload"></iframe>`,
    `<lite-youtube videoid="ScMzIvxBSi4"></lite-youtube>`,
    `<video controls><source src="/media/demo.webm" type="video/webm"></video>`,
    `<iframe src="https://www.googletagmanager.com/ns.html"></iframe>`
  ].join("\n");
  assert.deepEqual(videoSourcesFromMarkup(html, "https://shop.example/page/"), [
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://player.vimeo.com/video/76979871",
    "https://shop.example/wp-content/uploads/tour.mp4",
    "https://www.youtube.com/embed/aqz-KE-bpKQ",
    "https://player.vimeo.com/video/148751763",
    "https://www.youtube.com/embed/ScMzIvxBSi4",
    "https://shop.example/media/demo.webm"
  ]);
});

test("broken settings and non-video frames are ignored", () => {
  assert.deepEqual(videoSourcesFromMarkup(`<div class="elementor-widget-video" data-settings="{oops"></div>`), []);
  assert.equal(normalizeVideoUrl("javascript:alert(1)"), "");
  assert.equal(normalizeVideoUrl("https://maps.google.com/embed?x"), "");
  assert.equal(normalizeVideoUrl("https://youtu.be/dQw4w9WgXcQ?t=3"), "https://www.youtube.com/embed/dQw4w9WgXcQ");
});

test("page videos merge rendered frames with static sources, once each", () => {
  const page = {
    rendered: { videoEmbeds: ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0"] },
    static: { videoSources: ["https://www.youtube.com/embed/dQw4w9WgXcQ", "https://player.vimeo.com/video/1234567"] }
  };
  assert.deepEqual(pageVideoSources(page), [
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://player.vimeo.com/video/1234567"
  ]);
});

test("the Fix Pack sitemap only writes video entries it can give a real thumbnail", () => {
  const sitemap = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://a.example/</loc></url></urlset>`;
  const out = withMedia(sitemap, [
    {
      url: "https://a.example/",
      title: "Home",
      description: "Tour",
      videos: ["https://player.vimeo.com/video/1234567", "https://www.youtube.com/embed/dQw4w9WgXcQ"]
    }
  ]);
  assert.equal((out.match(/<video:video>/g) || []).length, 1);
  assert.match(out, /i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg/);
});
