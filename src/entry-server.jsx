import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "./lib/router.jsx";
import App from "./App.jsx";
import { SignIn } from "./pages/beta/SignIn.jsx";

export function render(url) {
  return renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <StaticRouter location={url}>
        <App />
      </StaticRouter>
    </QueryClientProvider>
  );
}

const noop = () => {};

/** @description The signed-out /beta sign-in form as the app first draws it, for the worker to send before the app's code arrives. */
export function renderSignIn() {
  return renderToString(
    <SignIn
      connectingApp={null}
      email=""
      inviteCode=""
      message=""
      onCodeSubmit={noop}
      onEmailChange={noop}
      onInviteCodeChange={noop}
      onLinkRequest={noop}
      status="idle"
    />
  );
}
