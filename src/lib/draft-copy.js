/** @typedef {{ title: string, body: string }} Draft */
/** @typedef {{ ok: boolean, status: number, payload: any }} Reply */

/** @description One opened copy of a saved draft: the stamp the next save builds on, the text last sent, and the turn
 * each save waits for. Open a new one for each draft, so a late answer can only change the copy it was sent from.
 * @param {{ updatedAt?: string | null } | null} stored the draft as the server holds it
 * @param {Draft | null} [text] what it holds, when there is something not to send back */
export const draftCopy = (stored, text = null) => ({
  at: stored?.updatedAt ?? null,
  sent: text ? JSON.stringify(text) : "",
  keepPrevious: false,
  stopped: false,
  turn: Promise.resolve()
});

/** @description Saves a draft after every save of this copy before it has answered, so each one builds on the last.
 * @param {ReturnType<typeof draftCopy>} copy
 * @param {Draft} draft
 * @param {(body: Draft & { baseUpdatedAt: string | null, keepPrevious?: boolean }) => Promise<Reply>} put
 * @param {(reply: Reply, latest: boolean) => void} answered latest is false while a newer save waits its turn */
export function saveInTurn(copy, draft, put, answered) {
  const text = JSON.stringify(draft);
  copy.sent = text;
  const send = async () => {
    if (copy.stopped) return;
    const { keepPrevious } = copy;
    const reply = await put({ ...draft, baseUpdatedAt: copy.at, ...(keepPrevious ? { keepPrevious: true } : {}) });
    const latest = copy.sent === text;
    if (reply.status === 409 && reply.payload.draft) copy.stopped = true;
    else if (reply.ok && reply.payload.ok) {
      copy.at = reply.payload.updatedAt || copy.at;
      if (keepPrevious) copy.keepPrevious = false;
    } else if (latest) copy.sent = "";
    answered(reply, latest);
  };
  copy.turn = copy.turn.then(send, send);
}
