export function openChat() {
  const toggle = document.querySelector("#sfk-chat .sfk-chat-toggle");
  if (toggle instanceof HTMLElement) {
    toggle.click();
    return;
  }
  window.location.href = "mailto:support@seofixkit.com";
}
