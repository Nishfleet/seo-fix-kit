const { API } = require("../nodes/shared.js");

class SeoFixKitApi {
  name = "seoFixKitApi";
  displayName = "SEO Fix Kit API";
  icon = "file:seofixkit.svg";
  documentationUrl = `${API}/docs#api`;
  properties = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
      description: "In SEO Fix Kit, open Account, API and create a key."
    }
  ];
  authenticate = {
    type: "generic",
    properties: { headers: { Authorization: "=Bearer {{$credentials.apiKey}}" } }
  };
  test = { request: { baseURL: API, url: "/v1/projects" } };
}

module.exports = { SeoFixKitApi };
