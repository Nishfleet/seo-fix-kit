export function loadImages(root) {
  for (const holder of root.querySelectorAll(".og-image[data-src]")) {
    const image = new Image();
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("load", () => {
      holder.replaceChildren(image);
      holder.classList.add("has-image");
    });
    image.addEventListener("error", () => holder.classList.add("og-image-missing"));
    image.src = holder.dataset.src;
  }
}

export function saveFile(text, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function revealResult(output, newLook) {
  const status = output.querySelector(".tool-status");
  if (!status) return;
  const target = (newLook && output.closest(".tool-output-panel")) || status;
  const { top } = target.getBoundingClientRect();
  const floor = Math.max(0, document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0);
  if (top >= floor && top <= window.innerHeight / 3) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
}
