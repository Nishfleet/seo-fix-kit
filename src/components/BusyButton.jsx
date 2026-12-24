/** @param {import("react").ComponentPropsWithRef<"button"> & { busy?: boolean }} props */
export function BusyButton({ busy = false, disabled = false, onClick, ref, type = "button", ...props }) {
  const inert = busy || disabled;
  return (
    <button
      {...props}
      aria-busy={busy || undefined}
      aria-disabled={inert || undefined}
      onClick={(event) => {
        if (inert) event.preventDefault();
        else onClick?.(event);
      }}
      ref={ref}
      type={type}
    />
  );
}
