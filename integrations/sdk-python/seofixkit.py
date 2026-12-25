"""SEO Fix Kit API client 0.9.0. Generated from https://seofixkit.com/openapi.json by server/generate-sdk.js; do not edit by hand."""

import json
import urllib.error
import urllib.parse
import urllib.request

__all__ = ["SeoFixKit", "SeoFixKitError"]


class SeoFixKitError(Exception):
    def __init__(self, status, body):
        message = (body or {}).get("error") or (body or {}).get("message") or f"SEO Fix Kit API request failed with status {status}"
        super().__init__(message)
        self.status = status
        self.code = (body or {}).get("code")
        self.body = body


def _need(params, name):
    value = params.get(name)
    if value is None or value == "":
        raise TypeError(f"{name} is required")
    return urllib.parse.quote(str(value), safe="")


def _pick(params, names):
    return {name: params[name] for name in names if params.get(name) is not None}


class SeoFixKit:
    def __init__(self, api_key, base_url="https://seofixkit.com", timeout=60):
        if not api_key:
            raise TypeError("api_key is required: create one under Alerts & API in SEO Fix Kit")
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def request(self, method, path, body=None, query=None, text=False):
        url = self.base_url + path
        if query:
            url += "?" + urllib.parse.urlencode({key: str(value) for key, value in query.items()})
        headers = {"Authorization": f"Bearer {self.api_key}", "Accept": "text/markdown" if text else "application/json"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode()
        except urllib.error.HTTPError as error:
            raw = error.read().decode()
            try:
                parsed = json.loads(raw)
            except ValueError:
                parsed = {"error": raw}
            raise SeoFixKitError(error.code, parsed) from None
        if text:
            return raw
        return json.loads(raw) if raw else None

    def list_agency_clients(self, params=None):
        """List agency clients. GET /v1/agency/clients"""
        params = params or {}
        return self.request("GET", f"/v1/agency/clients", body=None, query=_pick(params, ['hosts','archived']))

    def update_agency_client(self, params=None, body=None):
        """Rename, archive or restore a client. PATCH /v1/agency/clients/{host}"""
        params = params or {}
        return self.request("PATCH", f"/v1/agency/clients/{_need(params, 'host')}", body=body, query=None)

    def get_agency_work_log(self, params=None):
        """Read a client's work log. GET /v1/agency/clients/{host}/log"""
        params = params or {}
        return self.request("GET", f"/v1/agency/clients/{_need(params, 'host')}/log", body=None, query=None)

    def add_agency_work_note(self, params=None, body=None):
        """Add a note to a client's work log. POST /v1/agency/clients/{host}/log"""
        params = params or {}
        return self.request("POST", f"/v1/agency/clients/{_need(params, 'host')}/log", body=body, query=None)

    def set_client_report(self, params=None, body=None):
        """Set who gets a client's scheduled report. PUT /v1/agency/clients/{host}/report"""
        params = params or {}
        return self.request("PUT", f"/v1/agency/clients/{_need(params, 'host')}/report", body=body, query=None)

    def list_portal_users(self, params=None):
        """List a client's portal logins. GET /v1/agency/clients/{host}/portal-users"""
        params = params or {}
        return self.request("GET", f"/v1/agency/clients/{_need(params, 'host')}/portal-users", body=None, query=None)

    def add_portal_user(self, params=None, body=None):
        """Give a client a portal login. POST /v1/agency/clients/{host}/portal-users"""
        params = params or {}
        return self.request("POST", f"/v1/agency/clients/{_need(params, 'host')}/portal-users", body=body, query=None)

    def remove_portal_user(self, params=None):
        """Remove a client's portal login. DELETE /v1/agency/clients/{host}/portal-users"""
        params = params or {}
        return self.request("DELETE", f"/v1/agency/clients/{_need(params, 'host')}/portal-users", body=None, query=_pick(params, ['email']))

    def create_intake_link(self, body=None):
        """Get a client intake link. POST /v1/agency/intake-links"""
        return self.request("POST", f"/v1/agency/intake-links", body=body, query=None)

    def revoke_intake_link(self, params=None):
        """Turn off an intake link. DELETE /v1/agency/intake-links/{intake_link_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/agency/intake-links/{_need(params, 'intake_link_id')}", body=None, query=None)

    def revoke_proposal(self, params=None):
        """Withdraw a proposal. DELETE /v1/agency/proposals/{proposal_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/agency/proposals/{_need(params, 'proposal_id')}", body=None, query=None)

    def revoke_client_link(self, params=None):
        """Revoke a client link. DELETE /v1/audits/{audit_id}/shares/{share_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/audits/{_need(params, 'audit_id')}/shares/{_need(params, 'share_id')}", body=None, query=None)

    def list_prospects(self):
        """List the latest prospect batch. GET /v1/agency/prospects"""
        return self.request("GET", f"/v1/agency/prospects", body=None, query=None)

    def start_prospects(self, body=None):
        """Check a list of prospect sites. POST /v1/agency/prospects"""
        return self.request("POST", f"/v1/agency/prospects", body=body, query=None)

    def find_leads(self, body=None):
        """Find local businesses to pitch. POST /v1/agency/leads"""
        return self.request("POST", f"/v1/agency/leads", body=body, query=None)

    def list_proposals(self):
        """List proposals. GET /v1/agency/proposals"""
        return self.request("GET", f"/v1/agency/proposals", body=None, query=None)

    def create_proposal(self, params=None, body=None):
        """Make a priced proposal from an audit. POST /v1/audits/{audit_id}/proposals"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/proposals", body=body, query=None)

    def list_client_links(self, params=None):
        """List an audit's client links. GET /v1/audits/{audit_id}/shares"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/shares", body=None, query=None)

    def create_client_link(self, params=None, body=None):
        """Create a white-label client link. POST /v1/audits/{audit_id}/share"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/share", body=body, query=None)

    def get_client_summary(self, params=None):
        """Read an audit's client summary. GET /v1/audits/{audit_id}/client-summary"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/client-summary", body=None, query=_pick(params, ['language']))

    def draft_client_summary(self, params=None, body=None):
        """Write a client summary draft. POST /v1/audits/{audit_id}/client-summary"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/client-summary", body=body, query=None)

    def edit_client_summary(self, params=None, body=None):
        """Edit or publish a client summary. PUT /v1/audits/{audit_id}/client-summary"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/client-summary", body=body, query=None)

    def send_report_to_clients(self, params=None):
        """Email an audit's report to the client now. POST /v1/audits/{audit_id}/send-to-clients"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/send-to-clients", body=None, query=None)

    def list_ai_visibility_sites(self):
        """List AI visibility sites. GET /v1/ai-visibility/sites"""
        return self.request("GET", f"/v1/ai-visibility/sites", body=None, query=None)

    def create_ai_visibility_site(self, body=None):
        """Start tracking a site in AI answers. POST /v1/ai-visibility/sites"""
        return self.request("POST", f"/v1/ai-visibility/sites", body=body, query=None)

    def get_ai_visibility_site(self, params=None):
        """Get one AI visibility site. GET /v1/ai-visibility/sites/{id}"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}", body=None, query=None)

    def update_ai_visibility_site(self, params=None, body=None):
        """Change a tracked site's AI visibility settings. PATCH /v1/ai-visibility/sites/{id}"""
        params = params or {}
        return self.request("PATCH", f"/v1/ai-visibility/sites/{_need(params, 'id')}", body=body, query=None)

    def delete_ai_visibility_site(self, params=None):
        """Stop tracking a site in AI answers. DELETE /v1/ai-visibility/sites/{id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/ai-visibility/sites/{_need(params, 'id')}", body=None, query=None)

    def get_ai_visibility_ideas(self, params=None):
        """Question ideas to track. GET /v1/ai-visibility/sites/{id}/ideas"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/ideas", body=None, query=None)

    def get_ai_follow_ups(self, params=None):
        """Questions AI suggests next. GET /v1/ai-visibility/sites/{id}/follow-ups"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/follow-ups", body=None, query=None)

    def track_ai_follow_up(self, params=None, body=None):
        """Track a question AI suggested. POST /v1/ai-visibility/sites/{id}/follow-ups/track"""
        params = params or {}
        return self.request("POST", f"/v1/ai-visibility/sites/{_need(params, 'id')}/follow-ups/track", body=body, query=None)

    def get_ai_visibility_topics(self, params=None):
        """AI answers against Google rankings by topic. GET /v1/ai-visibility/sites/{id}/topics"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/topics", body=None, query=None)

    def get_ai_visibility_answers_csv(self, params=None):
        """Download every AI answer from the last 90 days. GET /v1/ai-visibility/sites/{id}/answers.csv"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/answers.csv", body=None, query=None, text=True)

    def get_ai_visibility_cited_sources(self, params=None):
        """Sites AI answers cite, ranked by value for money. GET /v1/ai-visibility/sites/{id}/cited-sources"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/cited-sources", body=None, query=None)

    def get_ai_visibility_consensus(self, params=None):
        """Which of the site's claims outside sources back up. GET /v1/ai-visibility/sites/{id}/consensus"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/consensus", body=None, query=None)

    def get_ai_visibility_sentiment(self, params=None):
        """AI answer sentiment by engine, aspect and competitor. GET /v1/ai-visibility/sites/{id}/sentiment"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/sentiment", body=None, query=None)

    def get_ai_visibility_trend(self, params=None):
        """AI visibility trend. GET /v1/ai-visibility/sites/{id}/trend"""
        params = params or {}
        return self.request("GET", f"/v1/ai-visibility/sites/{_need(params, 'id')}/trend", body=None, query=None)

    def run_ai_visibility_check(self, params=None):
        """Queue a full AI visibility check. POST /v1/ai-visibility/sites/{id}/run"""
        params = params or {}
        return self.request("POST", f"/v1/ai-visibility/sites/{_need(params, 'id')}/run", body=None, query=None)

    def explore_ai_visibility(self, body=None):
        """Ask AI engines one question. POST /v1/ai-visibility/explore"""
        return self.request("POST", f"/v1/ai-visibility/explore", body=body, query=None)

    def get_ai_prompt_volumes(self, params=None, body=None):
        """AI search volume for a site's questions. POST /v1/ai-visibility/sites/{id}/prompt-volumes"""
        params = params or {}
        return self.request("POST", f"/v1/ai-visibility/sites/{_need(params, 'id')}/prompt-volumes", body=body, query=None)

    def lookup_ai_mentions(self, body=None):
        """How AI answers mention any brand or domain. POST /v1/ai-visibility/mentions"""
        return self.request("POST", f"/v1/ai-visibility/mentions", body=body, query=None)

    def list_looker_audit_rows(self, params=None):
        """Audit history for Looker Studio. GET /v1/looker/audits"""
        params = params or {}
        return self.request("GET", f"/v1/looker/audits", body=None, query=_pick(params, ['site','from','to','cursor']))

    def list_looker_ai_visibility_rows(self, params=None):
        """AI visibility history for Looker Studio. GET /v1/looker/ai-visibility"""
        params = params or {}
        return self.request("GET", f"/v1/looker/ai-visibility", body=None, query=_pick(params, ['site','from','to']))

    def list_looker_ai_traffic_rows(self, params=None):
        """AI traffic by day for Looker Studio. GET /v1/looker/ai-traffic"""
        params = params or {}
        return self.request("GET", f"/v1/looker/ai-traffic", body=None, query=_pick(params, ['site','from','to']))

    def list_looker_local_rows(self, params=None):
        """Local Maps results for Looker Studio. GET /v1/looker/local"""
        params = params or {}
        return self.request("GET", f"/v1/looker/local", body=None, query=_pick(params, ['site','from','to']))

    def list_looker_business_profile_rows(self, params=None):
        """Business Profile results for Looker Studio. GET /v1/looker/business-profile"""
        params = params or {}
        return self.request("GET", f"/v1/looker/business-profile", body=None, query=_pick(params, ['site','from','to']))

    def list_looker_review_theme_rows(self, params=None):
        """Review topics for Looker Studio. GET /v1/looker/review-themes"""
        params = params or {}
        return self.request("GET", f"/v1/looker/review-themes", body=None, query=_pick(params, ['site','from','to']))

    def list_looker_ranking_rows(self, params=None):
        """Keyword rankings for Looker Studio. GET /v1/looker/rankings"""
        params = params or {}
        return self.request("GET", f"/v1/looker/rankings", body=None, query=_pick(params, ['site','from','to','cursor']))

    def list_audits(self):
        """List audits. GET /v1/audits"""
        return self.request("GET", f"/v1/audits", body=None, query=None)

    def create_audit(self, body=None):
        """Start an audit. POST /v1/audits"""
        return self.request("POST", f"/v1/audits", body=body, query=None)

    def get_audit(self, params=None):
        """Get an audit. GET /v1/audits/{audit_id}"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}", body=None, query=None)

    def delete_audit(self, params=None):
        """Delete an audit. DELETE /v1/audits/{audit_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/audits/{_need(params, 'audit_id')}", body=None, query=None)

    def get_audit_issues(self, params=None):
        """List an audit's issues. GET /v1/audits/{audit_id}/issues"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/issues", body=None, query=_pick(params, ['severity','page_url','limit','offset']))

    def get_audit_report(self, params=None):
        """Get an audit's full report. GET /v1/audits/{audit_id}/report"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/report", body=None, query=None)

    def compare_audits(self, params=None):
        """Compare two kept reports of a site. GET /v1/audits/{audit_id}/compare"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/compare", body=None, query=_pick(params, ['with']))

    def get_paid_ads(self, params=None):
        """Get an audit's paid ads checks. GET /v1/audits/{audit_id}/paid-ads"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/paid-ads", body=None, query=None)

    def write_ad_copy(self, params=None, body=None):
        """Write ad copy. POST /v1/audits/{audit_id}/ad-copy"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/ad-copy", body=body, query=None)

    def apply_ads_changes(self, params=None, body=None):
        """Apply proposed ad account changes. POST /v1/audits/{audit_id}/ads-changes"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/ads-changes", body=body, query=None)

    def publish_ad_draft(self, params=None, body=None):
        """Publish a paused ad. POST /v1/audits/{audit_id}/ad-drafts"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/ad-drafts", body=body, query=None)

    def get_repair_queue(self, params=None):
        """Get the repair queue. GET /v1/audits/{audit_id}/repair-queue"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/repair-queue", body=None, query=None)

    def update_repair_queue(self, params=None, body=None):
        """Update a repair item. PATCH /v1/audits/{audit_id}/repair-queue"""
        params = params or {}
        return self.request("PATCH", f"/v1/audits/{_need(params, 'audit_id')}/repair-queue", body=body, query=None)

    def create_repair_action(self, params=None, body=None):
        """Draft a repair action. POST /v1/audits/{audit_id}/repair-actions"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/repair-actions", body=body, query=None)

    def update_repair_action(self, params=None, body=None):
        """Update a repair action. PATCH /v1/audits/{audit_id}/repair-actions/{action_id}"""
        params = params or {}
        return self.request("PATCH", f"/v1/audits/{_need(params, 'audit_id')}/repair-actions/{_need(params, 'action_id')}", body=body, query=None)

    def get_cms_fixes(self, params=None):
        """List CMS fixes and connections. GET /v1/audits/{audit_id}/cms-fixes"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/cms-fixes", body=None, query=None)

    def preview_cms_fixes(self, params=None, body=None):
        """Preview CMS fixes. POST /v1/audits/{audit_id}/cms-fixes/preview"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/cms-fixes/preview", body=body, query=None)

    def get_power_links(self, params=None):
        """Suggest internal links from power pages to almost-ranking pages. GET /v1/audits/{audit_id}/power-links"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/power-links", body=None, query=None)

    def trace_redirect(self, params=None):
        """Trace one URL's redirects. GET /v1/redirects/trace"""
        params = params or {}
        return self.request("GET", f"/v1/redirects/trace", body=None, query=_pick(params, ['url']))

    def list_redirects(self, params=None):
        """List the redirects an audit found. GET /v1/audits/{audit_id}/redirects"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/redirects", body=None, query=_pick(params, ['compare']))

    def set_redirect(self, params=None, body=None):
        """Create or change a redirect in the CMS. POST /v1/audits/{audit_id}/redirects"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/redirects", body=body, query=None)

    def preview_redirect(self, params=None, body=None):
        """Preview a redirect in the CMS. POST /v1/audits/{audit_id}/redirects/preview"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/redirects/preview", body=body, query=None)

    def apply_cms_fixes(self, params=None, body=None):
        """Apply CMS fixes. POST /v1/audits/{audit_id}/cms-fixes/apply"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/cms-fixes/apply", body=body, query=None)

    def rollback_cms_fix(self, params=None):
        """Roll back an applied CMS change. POST /v1/audits/{audit_id}/cms-fixes/{application_id}/rollback"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/cms-fixes/{_need(params, 'application_id')}/rollback", body=None, query=None)

    def verify_cms_fix(self, params=None):
        """Verify an applied CMS change. POST /v1/audits/{audit_id}/cms-fixes/{application_id}/verify"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/cms-fixes/{_need(params, 'application_id')}/verify", body=None, query=None)

    def get_local_grid(self, params=None):
        """Read the Google Maps rank grid. GET /v1/audits/{audit_id}/local-grid"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/local-grid", body=None, query=None)

    def get_gbp_performance(self, params=None):
        """Read Business Profile performance. GET /v1/audits/{audit_id}/gbp-performance"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/gbp-performance", body=None, query=None)

    def list_reviews(self, params=None):
        """List unanswered Google reviews. GET /v1/audits/{audit_id}/reviews"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/reviews", body=None, query=None)

    def get_review_themes(self, params=None):
        """Get review themes. GET /v1/audits/{audit_id}/review-themes"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/review-themes", body=None, query=None)

    def run_review_themes(self, params=None, body=None):
        """Read reviews and sort them into themes. POST /v1/audits/{audit_id}/review-themes"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/review-themes", body=body, query=None)

    def draft_review_replies(self, params=None, body=None):
        """Draft review replies. POST /v1/audits/{audit_id}/review-drafts"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/review-drafts", body=body, query=None)

    def post_review_reply(self, params=None, body=None):
        """Post a review reply. PUT /v1/audits/{audit_id}/reviews/{review_id}/reply"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/reviews/{_need(params, 'review_id')}/reply", body=body, query=None)

    def get_review_watch(self, params=None):
        """Read the review alert setting. GET /v1/audits/{audit_id}/review-watch"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/review-watch", body=None, query=None)

    def set_review_watch(self, params=None, body=None):
        """Set the review alert mode. PUT /v1/audits/{audit_id}/review-watch"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/review-watch", body=body, query=None)

    def undo_auto_reply(self, params=None):
        """Undo an auto reply. DELETE /v1/audits/{audit_id}/review-watch/replies/{review_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/audits/{_need(params, 'audit_id')}/review-watch/replies/{_need(params, 'review_id')}", body=None, query=None)

    def list_gbp_posts(self, params=None):
        """List Business Profile posts. GET /v1/audits/{audit_id}/gbp-posts"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/gbp-posts", body=None, query=None)

    def create_gbp_post(self, params=None, body=None):
        """Publish or schedule a Business Profile post. POST /v1/audits/{audit_id}/gbp-posts"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/gbp-posts", body=body, query=None)

    def cancel_gbp_post(self, params=None):
        """Cancel a scheduled post. DELETE /v1/audits/{audit_id}/gbp-posts/{post_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/audits/{_need(params, 'audit_id')}/gbp-posts/{_need(params, 'post_id')}", body=None, query=None)

    def get_review_requests(self, params=None):
        """Review request status. GET /v1/audits/{audit_id}/review-requests"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/review-requests", body=None, query=None)

    def send_review_requests(self, params=None, body=None):
        """Send review requests. POST /v1/audits/{audit_id}/review-requests"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/review-requests", body=body, query=None)

    def get_amazon_search(self, params=None):
        """Amazon search positions. GET /v1/audits/{audit_id}/amazon-search"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/amazon-search", body=None, query=None)

    def set_amazon_search(self, params=None, body=None):
        """Set tracked Amazon keywords. PUT /v1/audits/{audit_id}/amazon-search"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/amazon-search", body=body, query=None)

    def check_amazon_search(self, params=None, body=None):
        """Check Amazon search now. POST /v1/audits/{audit_id}/amazon-search/check"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/amazon-search/check", body=body, query=None)

    def get_local_baseline(self, params=None):
        """Local baseline and week-12 comparison. GET /v1/audits/{audit_id}/local-baseline"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/local-baseline", body=None, query=None)

    def save_local_baseline(self, params=None):
        """Save a local baseline. POST /v1/audits/{audit_id}/local-baseline"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/local-baseline", body=None, query=None)

    def cancel_review_requests(self, params=None):
        """Cancel queued review requests. POST /v1/audits/{audit_id}/review-requests/cancel"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/review-requests/cancel", body=None, query=None)

    def get_review_sources(self, params=None):
        """Reviews on Facebook, Tripadvisor and Trustpilot. GET /v1/audits/{audit_id}/review-sources"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/review-sources", body=None, query=None)

    def set_review_source(self, params=None, body=None):
        """Add a review source. PUT /v1/audits/{audit_id}/review-sources"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/review-sources", body=body, query=None)

    def reply_to_source_review(self, params=None, body=None):
        """Reply to a Facebook or Trustpilot review. POST /v1/audits/{audit_id}/review-sources/reply"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/review-sources/reply", body=body, query=None)

    def remove_review_source(self, params=None):
        """Remove a review source. DELETE /v1/audits/{audit_id}/review-sources/{source}"""
        params = params or {}
        return self.request("DELETE", f"/v1/audits/{_need(params, 'audit_id')}/review-sources/{_need(params, 'source')}", body=None, query=None)

    def get_gbp_edits(self, params=None):
        """List Business Profile locations and edits. GET /v1/audits/{audit_id}/gbp-edits"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/gbp-edits", body=None, query=None)

    def preview_gbp_edit(self, params=None, body=None):
        """Preview a Business Profile edit. POST /v1/audits/{audit_id}/gbp-edits/preview"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/gbp-edits/preview", body=body, query=None)

    def apply_gbp_edit(self, params=None, body=None):
        """Apply a Business Profile edit. POST /v1/audits/{audit_id}/gbp-edits/apply"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/gbp-edits/apply", body=body, query=None)

    def undo_gbp_edit(self, params=None):
        """Undo a Business Profile edit. POST /v1/audits/{audit_id}/gbp-edits/{edit_id}/undo"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/gbp-edits/{_need(params, 'edit_id')}/undo", body=None, query=None)

    def get_repair_action_implementation_pack(self, params=None):
        """Download an action's implementation pack. GET /v1/audits/{audit_id}/repair-actions/{action_id}/implementation.md"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/repair-actions/{_need(params, 'action_id')}/implementation.md", body=None, query=None, text=True)

    def get_repair_action_proof_receipt(self, params=None):
        """Download an action's proof receipt. GET /v1/audits/{audit_id}/repair-actions/{action_id}/proof.md"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/repair-actions/{_need(params, 'action_id')}/proof.md", body=None, query=None, text=True)

    def get_link_opportunities(self, params=None):
        """Get link opportunities. GET /v1/audits/{audit_id}/link-opportunities"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/link-opportunities", body=None, query=None)

    def get_data_asset_ideas(self, params=None):
        """Get linkable data asset ideas. GET /v1/audits/{audit_id}/data-assets"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/data-assets", body=None, query=None)

    def get_rank_depth(self, params=None):
        """Get rank positions with daily history. GET /v1/audits/{audit_id}/rank-depth"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/rank-depth", body=None, query=None)

    def set_daily_rank_checks(self, params=None, body=None):
        """Turn daily rank checks on or off. PUT /v1/audits/{audit_id}/rank-depth"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/rank-depth", body=body, query=None)

    def keyword_research(self, params=None, body=None):
        """Keyword research. POST /v1/audits/{audit_id}/keyword-research"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/keyword-research", body=body, query=None)

    def keyword_gap(self, params=None, body=None):
        """Keyword gap against competitors. POST /v1/audits/{audit_id}/keyword-gap"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/keyword-gap", body=body, query=None)

    def find_competitors(self, params=None, body=None):
        """Find the site's search competitors. POST /v1/audits/{audit_id}/competitors"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/competitors", body=body, query=None)

    def keyword_metrics(self, params=None, body=None):
        """Keyword metrics. POST /v1/audits/{audit_id}/keyword-metrics"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/keyword-metrics", body=body, query=None)

    def serp_results(self, params=None, body=None):
        """Check Google page one. POST /v1/audits/{audit_id}/serp-results"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/serp-results", body=body, query=None)

    def competitor_ads(self, params=None, body=None):
        """See competitors' ads. POST /v1/audits/{audit_id}/competitor-ads"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/competitor-ads", body=body, query=None)

    def get_competitor_playbook(self, params=None):
        """Get the competitor playbook. GET /v1/audits/{audit_id}/competitor-playbook"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/competitor-playbook", body=None, query=None)

    def upload_competitor_playbook(self, params=None, body=None):
        """Build a competitor playbook. POST /v1/audits/{audit_id}/competitor-playbook"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/competitor-playbook", body=body, query=None)

    def backlink_history(self, params=None, body=None):
        """Backlink summary and history. POST /v1/audits/{audit_id}/backlink-depth"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/backlink-depth", body=body, query=None)

    def list_post_stacks(self, params=None):
        """List post stacks. GET /v1/audits/{audit_id}/post-stacks"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/post-stacks", body=None, query=None)

    def create_post_stack(self, params=None, body=None):
        """Draft a post stack for a keyword. POST /v1/audits/{audit_id}/post-stacks"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/post-stacks", body=body, query=None)

    def check_post_stack_links(self, params=None):
        """Check posted links are live. POST /v1/audits/{audit_id}/post-stacks/check"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/post-stacks/check", body=None, query=None)

    def record_post(self, params=None, body=None):
        """Record where a post went live. PUT /v1/audits/{audit_id}/post-stacks/{stack_id}"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/post-stacks/{_need(params, 'stack_id')}", body=body, query=None)

    def publish_post(self, params=None, body=None):
        """Publish a draft from your own account. POST /v1/audits/{audit_id}/post-stacks/{stack_id}/publish"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/post-stacks/{_need(params, 'stack_id')}/publish", body=body, query=None)

    def nudge_post_stack_indexing(self, params=None):
        """Ask search engines to recrawl the target page. POST /v1/audits/{audit_id}/post-stacks/{stack_id}/index"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/post-stacks/{_need(params, 'stack_id')}/index", body=None, query=None)

    def import_rank_history(self, params=None, body=None):
        """Import rank history from another tool. POST /v1/audits/{audit_id}/rank-history"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/rank-history", body=body, query=None)

    def get_serp_insights(self, params=None):
        """Get Google results insights. GET /v1/audits/{audit_id}/serp-insights"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/serp-insights", body=None, query=None)

    def update_serp_settings(self, params=None, body=None):
        """Group keywords or set rank alerts. PUT /v1/audits/{audit_id}/serp-insights"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/serp-insights", body=body, query=None)

    def get_tag_rules(self, params=None):
        """List automatic keyword group rules. GET /v1/audits/{audit_id}/tag-rules"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/tag-rules", body=None, query=None)

    def get_rank_devices(self, params=None):
        """Get the rank check device. GET /v1/audits/{audit_id}/rank-devices"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/rank-devices", body=None, query=None)

    def set_rank_devices(self, params=None, body=None):
        """Choose rank check devices and engines. PUT /v1/audits/{audit_id}/rank-devices"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/rank-devices", body=body, query=None)

    def get_tracked_keywords(self, params=None):
        """List the site's tracked keywords. GET /v1/audits/{audit_id}/rank-keywords"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/rank-keywords", body=None, query=None)

    def update_tracked_keywords(self, params=None, body=None):
        """Add or remove tracked keywords. PUT /v1/audits/{audit_id}/rank-keywords"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/rank-keywords", body=body, query=None)

    def get_content_inventory(self, params=None):
        """Get the monthly content inventory. GET /v1/audits/{audit_id}/content-inventory"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/content-inventory", body=None, query=_pick(params, ['month']))

    def get_keyword_trends(self, params=None):
        """Get long-run keyword trends. GET /v1/audits/{audit_id}/keyword-trends"""
        params = params or {}
        return self.request("GET", f"/v1/audits/{_need(params, 'audit_id')}/keyword-trends", body=None, query=_pick(params, ['keywords','years']))

    def save_outreach(self, params=None, body=None):
        """Record outreach to a site. PUT /v1/audits/{audit_id}/outreach"""
        params = params or {}
        return self.request("PUT", f"/v1/audits/{_need(params, 'audit_id')}/outreach", body=body, query=None)

    def list_do_not_contact(self):
        """Your do-not-contact list. GET /v1/outreach/do-not-contact"""
        return self.request("GET", f"/v1/outreach/do-not-contact", body=None, query=None)

    def add_to_do_not_contact(self, body=None):
        """Add addresses or domains to the do-not-contact list. POST /v1/outreach/do-not-contact"""
        return self.request("POST", f"/v1/outreach/do-not-contact", body=body, query=None)

    def check_do_not_contact(self, params=None):
        """Check an address before writing to it. GET /v1/outreach/do-not-contact/check"""
        params = params or {}
        return self.request("GET", f"/v1/outreach/do-not-contact/check", body=None, query=_pick(params, ['to','domain','site']))

    def remove_from_do_not_contact(self, params=None):
        """Take an address or domain off the do-not-contact list. DELETE /v1/outreach/do-not-contact/{entry}"""
        params = params or {}
        return self.request("DELETE", f"/v1/outreach/do-not-contact/{_need(params, 'entry')}", body=None, query=None)

    def get_content_ai_visibility(self, params=None):
        """AI visibility for a search term and page. GET /v1/content-ai-visibility"""
        params = params or {}
        return self.request("GET", f"/v1/content-ai-visibility", body=None, query=_pick(params, ['site','keyword','url']))

    def list_content_briefs(self, params=None):
        """List content briefs. GET /v1/content-briefs"""
        params = params or {}
        return self.request("GET", f"/v1/content-briefs", body=None, query=_pick(params, ['site']))

    def create_content_brief(self, body=None):
        """Build a content brief. POST /v1/content-briefs"""
        return self.request("POST", f"/v1/content-briefs", body=body, query=None)

    def get_content_brief(self, params=None):
        """Get a content brief. GET /v1/content-briefs/{brief_id}"""
        params = params or {}
        return self.request("GET", f"/v1/content-briefs/{_need(params, 'brief_id')}", body=None, query=None)

    def customise_content_brief(self, params=None, body=None):
        """Customise a content brief. PATCH /v1/content-briefs/{brief_id}"""
        params = params or {}
        return self.request("PATCH", f"/v1/content-briefs/{_need(params, 'brief_id')}", body=body, query=None)

    def save_content_draft(self, params=None, body=None):
        """Save a draft or status on a brief. POST /v1/content-briefs/{brief_id}/draft"""
        params = params or {}
        return self.request("POST", f"/v1/content-briefs/{_need(params, 'brief_id')}/draft", body=body, query=None)

    def list_content_draft_versions(self, params=None):
        """List or open earlier versions of a brief's draft. GET /v1/content-briefs/{brief_id}/drafts"""
        params = params or {}
        return self.request("GET", f"/v1/content-briefs/{_need(params, 'brief_id')}/drafts", body=None, query=_pick(params, ['at']))

    def score_content_draft(self, params=None, body=None):
        """Score a draft against a brief. POST /v1/content-briefs/{brief_id}/score"""
        params = params or {}
        return self.request("POST", f"/v1/content-briefs/{_need(params, 'brief_id')}/score", body=body, query=None)

    def page_check(self, body=None):
        """Check one page. POST /v1/page-check"""
        return self.request("POST", f"/v1/page-check", body=body, query=None)

    def ask_audit(self, params=None, body=None):
        """Ask a question about an audit. POST /v1/audits/{audit_id}/ask"""
        params = params or {}
        return self.request("POST", f"/v1/audits/{_need(params, 'audit_id')}/ask", body=body, query=None)

    def draft_check(self, body=None):
        """Check a draft before it is published. POST /v1/draft-check"""
        return self.request("POST", f"/v1/draft-check", body=body, query=None)

    def get_link_alerts(self):
        """Your lost and new link alert settings. GET /v1/link-alerts"""
        return self.request("GET", f"/v1/link-alerts", body=None, query=None)

    def update_link_alerts(self, body=None):
        """Change your lost and new link alerts. PATCH /v1/link-alerts"""
        return self.request("PATCH", f"/v1/link-alerts", body=body, query=None)

    def get_usage(self):
        """This key's usage and your data allowance, split by feature. GET /v1/usage"""
        return self.request("GET", f"/v1/usage", body=None, query=None)

    def list_projects(self):
        """List sites. GET /v1/projects"""
        return self.request("GET", f"/v1/projects", body=None, query=None)

    def create_project(self, body=None):
        """Add a site. POST /v1/projects"""
        return self.request("POST", f"/v1/projects", body=body, query=None)

    def delete_project(self, params=None):
        """Remove a site. DELETE /v1/projects/{project_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/projects/{_need(params, 'project_id')}", body=None, query=_pick(params, ['confirm_host']))

    def verify_project(self, params=None):
        """Check a site's verification. POST /v1/projects/{project_id}/verify"""
        params = params or {}
        return self.request("POST", f"/v1/projects/{_need(params, 'project_id')}/verify", body=None, query=None)

    def create_projects_bulk(self, body=None):
        """Add many sites. POST /v1/projects/bulk"""
        return self.request("POST", f"/v1/projects/bulk", body=body, query=None)

    def get_ai_crawlers(self, params=None):
        """AI crawler visits and crawls per visit. GET /v1/sites/{host}/ai-crawlers"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/ai-crawlers", body=None, query=None)

    def get_agent_desk(self, params=None):
        """Questions AI agents asked the site's agent desk. GET /v1/sites/{host}/agent-desk"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/agent-desk", body=None, query=None)

    def get_ai_referrals(self, params=None):
        """AI referral visits from GA4. GET /v1/sites/{host}/ai-referrals"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/ai-referrals", body=None, query=_pick(params, ['period']))

    def get_clarity_insights(self, params=None):
        """Microsoft Clarity visits and UX problems. GET /v1/sites/{host}/clarity"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/clarity", body=None, query=_pick(params, ['days']))

    def get_ai_fix_verdicts(self, params=None):
        """Did a fix move AI visibility. GET /v1/sites/{host}/ai-fix-verdicts"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/ai-fix-verdicts", body=None, query=_pick(params, ['day','window']))

    def get_ai_search_performance(self, params=None):
        """Stored AI search impressions and citations. GET /v1/sites/{host}/ai-search-performance"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/ai-search-performance", body=None, query=None)

    def import_ai_search_performance(self, params=None, body=None):
        """Import an AI search report export. POST /v1/sites/{host}/ai-search-performance"""
        params = params or {}
        return self.request("POST", f"/v1/sites/{_need(params, 'host')}/ai-search-performance", body=body, query=_pick(params, ['source']))

    def clear_ai_search_performance(self, params=None):
        """Clear imported AI search data. DELETE /v1/sites/{host}/ai-search-performance"""
        params = params or {}
        return self.request("DELETE", f"/v1/sites/{_need(params, 'host')}/ai-search-performance", body=None, query=_pick(params, ['source','from','to']))

    def list_site_notes(self, params=None):
        """List a site's chart notes. GET /v1/sites/{host}/notes"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/notes", body=None, query=_pick(params, ['from','to']))

    def create_site_note(self, params=None, body=None):
        """Add a chart note. POST /v1/sites/{host}/notes"""
        params = params or {}
        return self.request("POST", f"/v1/sites/{_need(params, 'host')}/notes", body=body, query=None)

    def delete_site_note(self, params=None):
        """Delete a chart note. DELETE /v1/sites/{host}/notes/{note_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/sites/{_need(params, 'host')}/notes/{_need(params, 'note_id')}", body=None, query=None)

    def get_site_settings(self, params=None):
        """Get a site's settings. GET /v1/sites/{host}/settings"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/settings", body=None, query=None)

    def update_site_settings(self, params=None, body=None):
        """Change a site's settings. PATCH /v1/sites/{host}/settings"""
        params = params or {}
        return self.request("PATCH", f"/v1/sites/{_need(params, 'host')}/settings", body=body, query=None)

    def get_site_profile(self, params=None):
        """Get a site's business profile. GET /v1/sites/{host}/profile"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/profile", body=None, query=None)

    def update_site_profile(self, params=None, body=None):
        """Set a site's business size. PUT /v1/sites/{host}/profile"""
        params = params or {}
        return self.request("PUT", f"/v1/sites/{_need(params, 'host')}/profile", body=body, query=None)

    def get_site_segments(self, params=None):
        """Get a site's page segments. GET /v1/sites/{host}/segments"""
        params = params or {}
        return self.request("GET", f"/v1/sites/{_need(params, 'host')}/segments", body=None, query=None)

    def update_site_segments(self, params=None, body=None):
        """Replace a site's page segments. PUT /v1/sites/{host}/segments"""
        params = params or {}
        return self.request("PUT", f"/v1/sites/{_need(params, 'host')}/segments", body=body, query=None)

    def get_link_profile(self, params=None):
        """Get a domain's link profile. GET /v1/links"""
        params = params or {}
        return self.request("GET", f"/v1/links", body=None, query=_pick(params, ['domain','competitors']))

    def create_webhook(self, body=None):
        """Add a webhook. POST /v1/webhooks"""
        return self.request("POST", f"/v1/webhooks", body=body, query=None)

    def update_webhook(self, params=None, body=None):
        """Change a webhook's events or sites. PATCH /v1/webhooks/{webhook_id}"""
        params = params or {}
        return self.request("PATCH", f"/v1/webhooks/{_need(params, 'webhook_id')}", body=body, query=None)

    def delete_webhook(self, params=None):
        """Revoke a webhook. DELETE /v1/webhooks/{webhook_id}"""
        params = params or {}
        return self.request("DELETE", f"/v1/webhooks/{_need(params, 'webhook_id')}", body=None, query=None)

    def list_webhook_deliveries(self, params=None):
        """List a webhook's deliveries. GET /v1/webhooks/{webhook_id}/deliveries"""
        params = params or {}
        return self.request("GET", f"/v1/webhooks/{_need(params, 'webhook_id')}/deliveries", body=None, query=_pick(params, ['limit','before','status']))

    def redeliver_webhook_event(self, params=None):
        """Send a delivery again. POST /v1/webhooks/{webhook_id}/deliveries/{delivery_id}/redeliver"""
        params = params or {}
        return self.request("POST", f"/v1/webhooks/{_need(params, 'webhook_id')}/deliveries/{_need(params, 'delivery_id')}/redeliver", body=None, query=None)

    def send_webhook_test_event(self, params=None):
        """Send a test event. POST /v1/webhooks/{webhook_id}/test"""
        params = params or {}
        return self.request("POST", f"/v1/webhooks/{_need(params, 'webhook_id')}/test", body=None, query=None)

    def list_large_crawls(self):
        """List large crawls. GET /v1/large-crawls"""
        return self.request("GET", f"/v1/large-crawls", body=None, query=None)

    def create_large_crawl(self, body=None):
        """Start a large crawl. POST /v1/large-crawls"""
        return self.request("POST", f"/v1/large-crawls", body=body, query=None)

    def get_large_crawl(self, params=None):
        """Get a large crawl. GET /v1/large-crawls/{large_crawl_id}"""
        params = params or {}
        return self.request("GET", f"/v1/large-crawls/{_need(params, 'large_crawl_id')}", body=None, query=None)

    def retry_large_crawl(self, params=None):
        """Retry failed batches. POST /v1/large-crawls/{large_crawl_id}/retry"""
        params = params or {}
        return self.request("POST", f"/v1/large-crawls/{_need(params, 'large_crawl_id')}/retry", body=None, query=None)

    def complete_large_crawl(self, params=None):
        """Finish a large crawl. POST /v1/large-crawls/{large_crawl_id}/merge"""
        params = params or {}
        return self.request("POST", f"/v1/large-crawls/{_need(params, 'large_crawl_id')}/merge", body=None, query=None)

    def get_large_crawl_issue_csv(self, params=None):
        """Download the pages with one issue. GET /v1/large-crawls/{large_crawl_id}/issues/{issue_file}"""
        params = params or {}
        return self.request("GET", f"/v1/large-crawls/{_need(params, 'large_crawl_id')}/issues/{_need(params, 'issue_file')}", body=None, query=None, text=True)

    def list_search_console_properties(self):
        """List Search Console properties. GET /v1/search-console/properties"""
        return self.request("GET", f"/v1/search-console/properties", body=None, query=None)

    def list_search_console_sitemaps(self, params=None):
        """List submitted sitemaps. GET /v1/search-console/sitemaps"""
        params = params or {}
        return self.request("GET", f"/v1/search-console/sitemaps", body=None, query=_pick(params, ['site']))

    def submit_search_console_sitemap(self, body=None):
        """Submit a sitemap to Google. POST /v1/search-console/sitemaps"""
        return self.request("POST", f"/v1/search-console/sitemaps", body=body, query=None)

    def list_bing_sites(self):
        """List Bing Webmaster sites. GET /v1/bing/sites"""
        return self.request("GET", f"/v1/bing/sites", body=None, query=None)

    def get_bing_queries(self, params=None):
        """Bing search queries. GET /v1/bing/queries"""
        params = params or {}
        return self.request("GET", f"/v1/bing/queries", body=None, query=_pick(params, ['site','period','limit']))

    def get_bing_pages(self, params=None):
        """Bing top pages. GET /v1/bing/pages"""
        params = params or {}
        return self.request("GET", f"/v1/bing/pages", body=None, query=_pick(params, ['site','period','limit']))

    def get_bing_traffic(self, params=None):
        """Bing clicks and impressions by day. GET /v1/bing/traffic"""
        params = params or {}
        return self.request("GET", f"/v1/bing/traffic", body=None, query=_pick(params, ['site','period']))

    def get_bing_crawl_issues(self, params=None):
        """Bing crawl problems. GET /v1/bing/crawl-issues"""
        params = params or {}
        return self.request("GET", f"/v1/bing/crawl-issues", body=None, query=_pick(params, ['site','limit']))

    def get_bing_url_info(self, body=None):
        """Inspect a URL in Bing. POST /v1/bing/url-info"""
        return self.request("POST", f"/v1/bing/url-info", body=body, query=None)

    def submit_bing_urls(self, body=None):
        """Submit URLs to Bing. POST /v1/bing/submit-urls"""
        return self.request("POST", f"/v1/bing/submit-urls", body=body, query=None)

    def list_bing_sitemaps(self, params=None):
        """List Bing sitemaps. GET /v1/bing/sitemaps"""
        params = params or {}
        return self.request("GET", f"/v1/bing/sitemaps", body=None, query=_pick(params, ['site']))

    def submit_bing_sitemap(self, body=None):
        """Submit a sitemap to Bing. POST /v1/bing/sitemaps"""
        return self.request("POST", f"/v1/bing/sitemaps", body=body, query=None)

    def analyze_bing_ai_citations(self, body=None):
        """Read a Bing AI Performance export. POST /v1/bing/ai-citations"""
        return self.request("POST", f"/v1/bing/ai-citations", body=body, query=None)

    def get_search_console_opportunities(self, params=None):
        """Find search opportunities. GET /v1/search-console/opportunities"""
        params = params or {}
        return self.request("GET", f"/v1/search-console/opportunities", body=None, query=_pick(params, ['site']))

    def get_search_console_intent(self, params=None):
        """Find comparison or question queries. GET /v1/search-console/intent"""
        params = params or {}
        return self.request("GET", f"/v1/search-console/intent", body=None, query=_pick(params, ['kind','period','site']))

    def query_search_console(self, body=None):
        """Query search performance. POST /v1/search-console/query"""
        return self.request("POST", f"/v1/search-console/query", body=body, query=None)

    def inspect_urls(self, body=None):
        """Inspect URLs in Google's index. POST /v1/search-console/inspect"""
        return self.request("POST", f"/v1/search-console/inspect", body=body, query=None)
