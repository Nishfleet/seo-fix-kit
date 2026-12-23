/** @description Requests the cron's synthetic probes built and passed straight to the Worker's fetch handler. Only
 * code in this isolate can add one, so membership can't be forged from the network the way a header could, and a
 * probe needs no ops token to skip the public rate limits. */
const probeRequests = new WeakSet();

/** @description Marks a request as an in-process synthetic probe.
 * @param {Request} request
 * @returns {Request}
 */
export function markInProcessProbe(request) {
  probeRequests.add(request);
  return request;
}

/** @description Whether this exact request object came from the cron's in-process synthetic probes.
 * @param {Request} request
 * @returns {boolean}
 */
export function isInProcessProbe(request) {
  return Boolean(request) && probeRequests.has(request);
}
