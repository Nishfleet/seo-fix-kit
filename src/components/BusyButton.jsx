/** @param {import("react").ComponentPropsWithRef<"button"> & { busy?: boolean }} props
 *   busy or disabled marks the button aria-disabled and swallows the press, so a button that goes busy or can't be
 *   used after its own press keeps focus */
export function BusyButton({ busy = false, disabled = false, onClick, ref, type = "button", ...props }) {
  const inert = busy || disabled;
  return (
    <button
      {...props}
      aria-busy={busy || undefined}
      aria-disabled={inert || undefined}
      onClick={(event) => {
        if (!inert) return onClick?.(event);
        event.preventDefault();
        event.stopPropagation();
      }}
      ref={ref}
      type={type}
    />
  );
}
