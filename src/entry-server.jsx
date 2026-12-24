import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "./lib/router.jsx";
import App from "./App.jsx";
import { SignIn } from "./pages/beta/SignIn.jsx";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

export function render(url) {
  return renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <StaticRouter location={url}>
        <App />
      </StaticRouter>
    </QueryClientProvider>
  );
}

/** @description The public home as the worker sends it. With the new look switched on, the new home is a lazy chunk in the app, so the first render starts loading it and the second, once it has loaded, draws it. */
export async function renderHome() {
  if (!NEW_LOOK_ON) return render("/");
  render("/");
  await import("./pages/home/NewHomePage.jsx");
  await new Promise((resolve) => setTimeout(resolve, 0));
  return render("/");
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
