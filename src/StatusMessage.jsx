/** @param {{ tone?: string, children?: import("react").ReactNode, ref?: import("react").Ref<HTMLParagraphElement> }} props */
export default function StatusMessage({ tone = "", children, ref }) {
  if (!children) return null;
  return (
    <p
      className={`form-message ${tone}`}
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      tabIndex={ref ? -1 : undefined}
    >
      {children}
    </p>
  );
}
