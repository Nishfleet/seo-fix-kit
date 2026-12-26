export const WIDGET_HEIGHT_MESSAGE = "seofixkit:widget-height";

/** @type {[number, number][]} */
export const WIDGET_FORM_HEIGHTS = [
  [300, 430],
  [375, 407],
  [480, 380],
  [520, 400],
  [Infinity, 377]
];

/** @param {number} width @returns {number} */
export function widgetFormHeight(width) {
  const row =
    /** @type {[number, number]} @description the last row is below Infinity, so every finite width matches one */ (
      WIDGET_FORM_HEIGHTS.find(([below]) => width < below)
    );
  return row[1];
}

/** @param {string} origin @param {string} id */
export function widgetEmbedCode(origin, id) {
  const frame = `seofixkit-widget-${id}`;
  const first = WIDGET_FORM_HEIGHTS.slice(0, -1)
    .map(([below, height]) => `w<${below}?${height}:`)
    .join("");
  return `<iframe id="${frame}" src="${origin}/embed/${id}" title="Free SEO check" width="100%" height="${widgetFormHeight(640)}" loading="lazy" style="border:0;max-width:640px;width:100%;color-scheme:light"></iframe>
<script>(function(){var f=document.getElementById("${frame}");if(f){var w=f.offsetWidth;f.style.height=(${first}${widgetFormHeight(640)})+"px"}})();addEventListener("message",function(e){var f=document.getElementById("${frame}");if(f&&e.origin==="${origin}"&&e.source===f.contentWindow&&e.data&&e.data.type==="${WIDGET_HEIGHT_MESSAGE}")f.style.height=Math.min(2000,Math.max(200,e.data.height|0))+"px"})</script>`;
}
