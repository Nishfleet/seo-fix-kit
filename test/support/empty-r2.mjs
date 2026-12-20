globalThis.fetch = async (input, init = {}) => {
  const method = String(init?.method || input?.method || "GET").toUpperCase();
  return method === "GET" ? new Response(null, { status: 404 }) : new Response(null, { status: 200 });
};
