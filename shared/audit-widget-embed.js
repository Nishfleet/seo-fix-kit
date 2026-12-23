export const WIDGET_HEIGHT_MESSAGE = "seofixkit:widget-height";

export function widgetEmbedCode(origin, id) {
  const frame = `seofixkit-widget-${id}`;
  return `<iframe id="${frame}" src="${origin}/embed/${id}" title="Free SEO check" width="100%" height="480" loading="lazy" style="border:0;max-width:640px;width:100%;color-scheme:light"></iframe>
<script>addEventListener("message",function(e){var f=document.getElementById("${frame}");if(f&&e.origin==="${origin}"&&e.source===f.contentWindow&&e.data&&e.data.type==="${WIDGET_HEIGHT_MESSAGE}")f.style.height=Math.min(2000,Math.max(200,e.data.height|0))+"px"})</script>`;
}
