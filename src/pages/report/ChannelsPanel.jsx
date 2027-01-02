import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { startGoogleConnect } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { PanelLoadError } from "../../components/AppStates.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { toast } from "../../lib/toast.js";

const ARRIVALS = {
  connected: ["good", "Connected."],
  denied: ["error", "The connection was cancelled on the other site."],
  expired: ["error", "That link expired or was opened in another browser. Connect again from here."],
  locked: ["error", "Connections come with a paid plan."],
  failed: ["error", "The connection didn’t finish. Try again in a minute."],
  unavailable: ["error", "This connection is switching on soon."]
};

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) {
    throw Object.assign(new Error(apiErrorMessage(payload, "That didn’t load. Try again.")), {
      code: payload?.code || ""
    });
  }
  return payload;
}

function arrival() {
  if (typeof window === "undefined") return null;
  const value = new URL(window.location.href).searchParams.get("channel") || "";
  const [provider, outcome] = value.split("-");
  return ARRIVALS[outcome] ? { provider, tone: ARRIVALS[outcome][0], text: ARRIVALS[outcome][1] } : null;
}

const number = (value) => new Intl.NumberFormat().format(value || 0);

function useLoader() {
  const [state, setState] = useState({ busy: false, data: null, error: "" });
  async function load(path) {
    setState({ busy: true, data: null, error: "" });
    try {
      setState({ busy: false, data: await call(path), error: "" });
    } catch (failure) {
      setState({ busy: false, data: null, error: failure.message });
    }
  }
  return { state, load };
}

async function connect(provider, body) {
  const result = await call(`/api/channels/${provider}/connect`, { method: "POST", body });
  window.location.assign(result.url);
}

function Findings({ findings }) {
  if (!findings.length) return <small>No problems found.</small>;
  return (
    <ul>
      {findings.map((finding) => (
        <li key={finding.title}>
          <strong>{finding.title}</strong> {finding.detail}
        </li>
      ))}
    </ul>
  );
}

function YouTubeSection({ reportId, youtube }) {
  const { state, load } = useLoader();
  const [error, setError] = useState("");
  const addYouTube = () =>
    startGoogleConnect(["youtube", "youtubeAnalytics"]).catch((failure) => setError(failure.message));
  const data = state.data;
  return (
    <div>
      <h3>YouTube channel</h3>
      <p>
        Matches your channel’s uploads to the pages that embed them, and shows what people search on YouTube to find
        each video.
      </p>
      {!youtube.googleConnected && <small>Connect Google under Sites first, then add YouTube here.</small>}
      {youtube.googleConnected && !youtube.channel && (
        <button className="app-button-secondary" onClick={addYouTube} type="button">
          Add YouTube to my Google connection
        </button>
      )}
      {youtube.channel && !data && (
        <BusyButton
          className="app-button-secondary"
          disabled={state.busy}
          onClick={() => load(`/api/reports/${encodeURIComponent(reportId)}/channels/youtube`)}
          type="button"
        >
          {state.busy ? "Reading your channel…" : "Compare my channel with this site"}
        </BusyButton>
      )}
      {(error || state.error) && <StatusMessage tone="error">{error || state.error}</StatusMessage>}
      {data && !data.channel && <p>This Google account has no YouTube channel.</p>}
      {data?.channel && (
        <>
          <p>
            <strong>{data.channel.title}</strong>: {number(data.uploads)} {forCount(data.uploads, "upload", "uploads")}{" "}
            checked. {number(data.notEmbedded.length)} {forCount(data.notEmbedded.length, "isn’t", "aren’t")} embedded
            on any page we crawled. {number(data.missingLinkBack.length)} embedded{" "}
            {forCount(data.missingLinkBack.length, "video doesn’t", "videos don’t")} link back to the site in{" "}
            {forCount(data.missingLinkBack.length, "its", "their")} description.
          </p>
          {data.missingLinkBack.length > 0 && (
            <details>
              <summary>Videos to link back from</summary>
              <ul>
                {data.missingLinkBack.map((video) => (
                  <li key={video.id}>
                    {video.title}: add a link to {video.pages[0]} in the description.
                  </li>
                ))}
              </ul>
            </details>
          )}
          {data.notEmbedded.length > 0 && (
            <details>
              <summary>Videos embedded nowhere</summary>
              <ul>
                {data.notEmbedded.slice(0, 50).map((video) => (
                  <li key={video.id}>{video.title}</li>
                ))}
              </ul>
            </details>
          )}
          {data.videos.some((video) => video.searchTerms.length) && (
            <details>
              <summary>Top YouTube searches per video, last 90 days</summary>
              <ul>
                {data.videos
                  .filter((video) => video.searchTerms.length)
                  .map((video) => (
                    <li key={video.id}>
                      <strong>{video.title}</strong>:{" "}
                      {video.searchTerms.map((row) => `${row.term} (${number(row.views)})`).join(", ")}
                    </li>
                  ))}
              </ul>
            </details>
          )}
          {!youtube.analytics && <small>Allow YouTube Analytics on Google’s screen to see search terms.</small>}
        </>
      )}
    </div>
  );
}

function PinterestSection({ reportId, connected, available }) {
  const { state, load } = useLoader();
  const [error, setError] = useState("");
  const data = state.data;
  return (
    <div>
      <h3>Pinterest</h3>
      <p>Your top 50 Pins from the last 90 days, matched to the pages they link to, with saves and outbound clicks.</p>
      {!available && <small>This connection is switching on soon.</small>}
      {available && !connected && (
        <button
          className="app-button-secondary"
          onClick={() => connect("pinterest", { reportId }).catch((failure) => setError(failure.message))}
          type="button"
        >
          Connect Pinterest
        </button>
      )}
      {available && connected && !data && (
        <BusyButton
          className="app-button-secondary"
          disabled={state.busy}
          onClick={() => load(`/api/reports/${encodeURIComponent(reportId)}/channels/pinterest`)}
          type="button"
        >
          {state.busy ? "Reading your Pins…" : "Show my top pages on Pinterest"}
        </BusyButton>
      )}
      {(error || state.error) && <StatusMessage tone="error">{error || state.error}</StatusMessage>}
      {data && (
        <>
          <p>
            {number(data.pages.length)} {forCount(data.pages.length, "page", "pages")} earned your top Pins.{" "}
            {number(data.offSite)} of {number(data.pinsChecked)} {forCount(data.pinsChecked, "Pin links", "Pins link")}{" "}
            somewhere else.
          </p>
          {data.pages.length > 0 && (
            <div className="search-performance-scroll">
              <table className="search-performance-table">
                <thead>
                  <tr>
                    <th scope="col">Page</th>
                    <th scope="col">Pins</th>
                    <th scope="col">Saves</th>
                    <th scope="col">Outbound clicks</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pages.map((page) => (
                    <tr key={page.url}>
                      <td>{page.url}</td>
                      <td>{number(page.pins)}</td>
                      <td>{number(page.saves)}</td>
                      <td>{number(page.outboundClicks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ListingRows({ listings, label }) {
  return (
    <details>
      <summary>{label}</summary>
      <ul>
        {listings.map((listing) => (
          <li key={listing.id || listing.sku}>
            <strong>{listing.title || listing.sku}</strong>
            {listing.score !== undefined && <> · {listing.score}/100</>}
            <Findings findings={listing.findings} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function EtsySection({ reportId, connected, available }) {
  const { state, load } = useLoader();
  const [error, setError] = useState("");
  const data = state.data;
  return (
    <div>
      <h3>Etsy shop</h3>
      <p>
        Scores up to 100 active listings on title, all 13 tags, attributes, photos and video, following Etsy’s Seller
        Handbook.
      </p>
      {!available && <small>This connection is switching on soon.</small>}
      {available && !connected && (
        <button
          className="app-button-secondary"
          onClick={() => connect("etsy", { reportId }).catch((failure) => setError(failure.message))}
          type="button"
        >
          Connect Etsy
        </button>
      )}
      {available && connected && !data && (
        <BusyButton
          className="app-button-secondary"
          disabled={state.busy}
          onClick={() => load("/api/channels/etsy/audit")}
          type="button"
        >
          {state.busy ? "Checking listings…" : "Check my listings"}
        </BusyButton>
      )}
      {(error || state.error) && <StatusMessage tone="error">{error || state.error}</StatusMessage>}
      {data && (
        <>
          <p>
            {number(data.summary.listings)} {forCount(data.summary.listings, "listing", "listings")}, average score{" "}
            {data.summary.averageScore}/100. {number(data.summary.missingTags)} don’t use all 13 tags,{" "}
            {number(data.summary.fewPhotos)} have fewer than 5 photos and {number(data.summary.noVideo)} have no video.
          </p>
          {data.listings.length > 0 && <ListingRows label="Listings, weakest first" listings={data.listings} />}
        </>
      )}
    </div>
  );
}

function AmazonSection({ reportId, connected, available, marketplaces }) {
  const { state, load } = useLoader();
  const [marketplace, setMarketplace] = useState("US");
  const [error, setError] = useState("");
  const data = state.data;
  return (
    <div>
      <h3>Amazon listings</h3>
      <p>
        Checks your own listings against Amazon’s title rules (length, banned characters, words used more than twice)
        and shows the issues Amazon reports, including suppressed listings.
      </p>
      {!available && <small>This connection is switching on soon.</small>}
      {available && !connected && (
        <div className="content-score-form">
          <label>
            Marketplace
            <select onChange={(event) => setMarketplace(event.target.value)} value={marketplace}>
              {marketplaces.map((market) => (
                <option key={market.code} value={market.code}>
                  {market.label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="app-button-secondary"
            onClick={() => connect("amazon", { reportId, marketplace }).catch((failure) => setError(failure.message))}
            type="button"
          >
            Connect Amazon Seller Central
          </button>
        </div>
      )}
      {available && connected && !data && (
        <BusyButton
          className="app-button-secondary"
          disabled={state.busy}
          onClick={() => load("/api/channels/amazon/audit")}
          type="button"
        >
          {state.busy ? "Checking listings…" : "Check my listings"}
        </BusyButton>
      )}
      {(error || state.error) && <StatusMessage tone="error">{error || state.error}</StatusMessage>}
      {data && (
        <>
          <p>
            {number(data.summary.listings)} {forCount(data.summary.listings, "listing", "listings")} checked.{" "}
            {number(data.summary.suppressed)} suppressed, {number(data.summary.titleProblems)} with title problems,{" "}
            {number(data.summary.clean)} clean.
          </p>
          {data.listings.length > 0 && <ListingRows label="Listings, most urgent first" listings={data.listings} />}
        </>
      )}
    </div>
  );
}

export default function ChannelsPanel({ reportId }) {
  const queryClient = useQueryClient();
  const channels = useQuery({ queryKey: ["channels"], queryFn: () => call("/api/channels") });
  const [arrived] = useState(arrival);
  const data = channels.data;
  if (channels.isError) return <PanelLoadError query={channels} title="YouTube, Pinterest and marketplaces" />;
  if (!data) return null;
  async function disconnect(provider) {
    await call(`/api/channels/${provider}`, { method: "DELETE" }).catch((error) =>
      toast(error.message, { tone: "error" })
    );
    await queryClient.invalidateQueries({ queryKey: ["channels"] });
  }
  const connected = data.connections || {};
  return (
    <section className="log-analysis-panel" aria-labelledby="channels-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Beyond your site</p>
        <h2 id="channels-heading">YouTube, Pinterest and marketplace listings</h2>
        <p>
          Read-only checks on the channels and shops you own. Your sign-ins are encrypted and you can disconnect any
          time.
        </p>
      </div>
      {arrived && <StatusMessage tone={arrived.tone}>{arrived.text}</StatusMessage>}
      {!data.eligible && <StatusMessage>{data.lockedMessage}</StatusMessage>}
      {data.eligible && (
        <>
          <YouTubeSection reportId={reportId} youtube={data.youtube} />
          {data.available.pinterest && (
            <PinterestSection available connected={Boolean(connected.pinterest)} reportId={reportId} />
          )}
          {data.available.etsy && <EtsySection available connected={Boolean(connected.etsy)} reportId={reportId} />}
          {data.available.amazon && (
            <AmazonSection
              available
              connected={Boolean(connected.amazon)}
              marketplaces={data.marketplaces}
              reportId={reportId}
            />
          )}
          {Object.keys(connected).length > 0 && (
            <p className="cms-edge-actions">
              {Object.entries(connected).map(([provider, info]) => (
                <button
                  ref={handOnFocus}
                  className="action-link"
                  key={provider}
                  onClick={() => disconnect(provider)}
                  type="button"
                >
                  Disconnect{" "}
                  {provider === "amazon" ? <>Amazon ({info.label})</> : provider === "etsy" ? "Etsy" : "Pinterest"}
                </button>
              ))}
            </p>
          )}
        </>
      )}
    </section>
  );
}
