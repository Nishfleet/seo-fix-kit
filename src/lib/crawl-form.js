export const EMPTY_CRAWL_FORM = {
  include: "",
  exclude: "",
  stripParams: "none",
  paramNames: "",
  userAgent: "seofixkit",
  urlList: "",
  followLinks: false,
  username: "",
  password: ""
};

export function crawlSettingsPayload(form = EMPTY_CRAWL_FORM) {
  const auth = form.username || form.password ? { username: form.username, password: form.password } : undefined;
  return {
    include: form.include,
    exclude: form.exclude,
    stripParams: form.stripParams,
    paramNames: form.paramNames,
    userAgent: form.userAgent,
    urlList: form.urlList,
    followLinks: form.followLinks,
    ...(auth ? { auth } : {})
  };
}

export function crawlFormChanged(form = EMPTY_CRAWL_FORM) {
  return Object.keys(EMPTY_CRAWL_FORM).some((key) => form[key] !== EMPTY_CRAWL_FORM[key]);
}
