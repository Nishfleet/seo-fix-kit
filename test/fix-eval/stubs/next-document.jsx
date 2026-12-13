export function Html({ children, ...props }) {
  return <html {...props}>{children}</html>;
}

export function Head({ children }) {
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width" />
      {children}
      {globalThis.__sfkHead}
    </head>
  );
}

export function Main() {
  return <div id="__next" dangerouslySetInnerHTML={{ __html: globalThis.__sfkBody }} />;
}

export function NextScript() {
  return null;
}
