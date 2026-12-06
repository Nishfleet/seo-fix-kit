async function dnsRecordCheck(name, type, matches) {
  const [lookup, record] = type === "TXT" ? ["DNS", "DNS TXT"] : ["CNAME", "CNAME"];
  const failed = () => ({ ok: false, error: `The ${lookup} lookup failed. Wait a minute and check again.` });
  try {
    // eslint-disable-next-line no-restricted-globals -- DNS-over-HTTPS lookup, fixed vendor host, not a customer URL
    const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: "application/dns-json" }
    });
    if (!response.ok) return failed();
    const payload = await response.json().catch(() => ({}));
    const answers = Array.isArray(payload.Answer) ? payload.Answer : [];
    return answers.some((answer) => matches(answer.data))
      ? { ok: true }
      : {
          ok: false,
          error: `The ${record} record is not visible yet. DNS changes can take a while to spread, so check again in a few minutes.`
        };
  } catch {
    return failed();
  }
}

export { dnsRecordCheck };
